/**
 * Integration check: does a real supabase-js client persist and RESTORE an
 * anonymous session through our chunked storage adapter?
 *
 * The unit tests prove the adapter round-trips strings. They do NOT prove
 * supabase-js is satisfied by it -- that depends on supabase-js's own key naming
 * and its willingness to rehydrate. This simulates an app restart by building a
 * SECOND client over the same backing store and asking it who the user is.
 *
 * Run: node scripts/verify_session_persistence.js
 */

const { createClient } = require('@supabase/supabase-js');

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!URL || !KEY) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY in env');
  process.exit(2);
}

// Mirror of src/storage/sessionStore.ts chunking over a plain Map, standing in
// for SecureStore. Same chunk size, same manifest shape.
const CHUNK_SIZE = 1600;
const MAX_CHUNKS = 8;

const makeStore = (backing) => ({
  getItem: async (key) => {
    const raw = backing.get(`${key}.manifest`);
    if (!raw) return null;
    const m = JSON.parse(raw);
    const parts = [];
    for (let i = 0; i < m.chunks; i += 1) {
      const p = backing.get(`${key}.${i}`);
      if (p === undefined) return null;
      parts.push(p);
    }
    const joined = parts.join('');
    return joined.length === m.length ? joined : null;
  },
  setItem: async (key, value) => {
    const chunks = [];
    for (let i = 0; i < value.length; i += CHUNK_SIZE) {
      chunks.push(value.slice(i, i + CHUNK_SIZE));
    }
    if (chunks.length === 0) chunks.push('');
    chunks.forEach((c, i) => backing.set(`${key}.${i}`, c));
    backing.set(`${key}.manifest`, JSON.stringify({ chunks: chunks.length, length: value.length }));
    for (let i = chunks.length; i < MAX_CHUNKS; i += 1) backing.delete(`${key}.${i}`);
  },
  removeItem: async (key) => {
    backing.delete(`${key}.manifest`);
    for (let i = 0; i < MAX_CHUNKS; i += 1) backing.delete(`${key}.${i}`);
  },
});

(async () => {
  // "Backing store" survives across both clients, like the device Keystore does.
  const backing = new Map();

  const opts = () => ({
    auth: {
      storage: makeStore(backing),
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  // --- First launch: sign in anonymously ---
  const first = createClient(URL, KEY, opts());
  const { data: signed, error: signErr } = await first.auth.signInAnonymously();
  if (signErr) {
    console.error('FAIL anonymous sign-in:', signErr.message);
    process.exit(1);
  }
  const firstUser = signed.user.id;
  console.log('launch 1 user id      :', firstUser);
  console.log('launch 1 is_anonymous :', signed.user.is_anonymous);

  const keys = Array.from(backing.keys()).sort();
  console.log('keys written          :', keys.join(', '));

  const manifestKey = keys.find((k) => k.endsWith('.manifest'));
  const manifest = JSON.parse(backing.get(manifestKey));
  console.log('session bytes         :', manifest.length);
  console.log('chunks used           :', manifest.chunks);

  const oversize = Array.from(backing.entries()).filter(
    ([k, v]) => !k.endsWith('.manifest') && v.length > 2048,
  );
  console.log('chunks over 2048B     :', oversize.length);

  // --- Simulated restart: brand new client, same backing store ---
  const second = createClient(URL, KEY, opts());
  const { data: restored, error: restoreErr } = await second.auth.getSession();
  if (restoreErr) {
    console.error('FAIL getSession after restart:', restoreErr.message);
    process.exit(1);
  }
  const restoredUser = restored.session && restored.session.user && restored.session.user.id;
  console.log('launch 2 user id      :', restoredUser);

  // The real assertion: the SAME identity came back, not a new anonymous one.
  const ok = restoredUser === firstUser && oversize.length === 0;
  console.log('');
  console.log(ok ? 'PASS session survived restart' : 'FAIL identity not restored');
  process.exit(ok ? 0 : 1);
})();
