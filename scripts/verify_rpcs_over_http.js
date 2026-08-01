/**
 * Verify the 0003 RPCs are callable THROUGH PostgREST with the exact argument
 * names the client sends.
 *
 * Direct SQL (scripts/verify_0003.js) proves the functions work. It does NOT prove
 * PostgREST can route to them: named-argument mismatches, missing grants, and
 * overload ambiguity all surface only over HTTP. A typo in p_world_id vs
 * p_worldid returns a 404 the client logs as a warning and swallows, so the
 * feature would silently do nothing on device.
 *
 * Runs as the ANON role with the public key -- the same credentials the app uses.
 * Creates one throwaway world and leaves it (harmless, non-public); never touches
 * the live GEN00001 world.
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!URL || !KEY) {
  console.error('missing EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY');
  process.exit(2);
}

const checks = [];
const check = (name, pass, detail) => {
  checks.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
};

/** Sign in anonymously, exactly as the client does. */
async function anonToken() {
  const res = await fetch(`${URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: {} }),
  });
  const j = await res.json();
  return j.access_token || null;
}

async function rpc(name, args, token) {
  const res = await fetch(`${URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${token || KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args || {}),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

/** Crockford base32, excluding I/L/O/U -- must match share_code_shape. */
const randomCode = () => {
  const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let s = '';
  for (let i = 0; i < 8; i += 1) s += A[Math.floor(Math.random() * A.length)];
  return s;
};

(async () => {
  const token = await anonToken();
  check('anonymous sign-in works', typeof token === 'string' && token.length > 20);

  // --- legacy no-arg path: old clients must keep working ---
  const legacy = await rpc('current_vessel', {}, token);
  check(
    'current_vessel with no args (old client) returns a row',
    legacy.status === 200 && legacy.body && legacy.body.level != null,
    `status ${legacy.status} level ${legacy.body && legacy.body.level}`,
  );

  // --- explicit null world id: what the client sends before joining ---
  const nulled = await rpc('current_vessel', { p_world_id: null }, token);
  check(
    'current_vessel with p_world_id:null resolves to the legacy world',
    nulled.status === 200 && nulled.body && nulled.body.level != null,
    `status ${nulled.status}`,
  );

  // --- create_world with the client's exact argument names ---
  const code = randomCode();
  const created = await rpc(
    'create_world',
    {
      p_share_code: code,
      p_owner_token: 'rpcsmoke-owner-token-0123456789abcdef',
      p_display_name: 'RPC Smoke',
      p_is_public: false,
    },
    token,
  );
  const worldId = typeof created.body === 'number' ? created.body : null;
  check(
    'create_world accepts the client argument names',
    created.status === 200 && worldId != null,
    `status ${created.status} -> world ${worldId}`,
  );

  // --- join_world, lowercase to prove server-side normalisation ---
  const joined = await rpc('join_world', { p_share_code: code.toLowerCase() }, token);
  check(
    'join_world resolves a lowercase code to the same world',
    joined.status === 200 && String(joined.body) === String(worldId),
    `status ${joined.status} -> ${joined.body}`,
  );

  const missing = await rpc('join_world', { p_share_code: 'ZZZZZZZZ' }, token);
  // The client keys "not found" UI off this exact message.
  check(
    'join_world reports an unknown code distinguishably',
    missing.status >= 400 &&
      /no such vessel code/i.test(JSON.stringify(missing.body)),
    `status ${missing.status}`,
  );

  // --- guessing on the new world ---
  const optsL1 = await rpc('guess_options', { p_world_id: worldId }, token);
  check(
    'guess_options returns NO buckets at level 1 (not guessable)',
    optsL1.status === 200 && Array.isArray(optsL1.body) && optsL1.body.length === 0,
    `status ${optsL1.status} rows ${Array.isArray(optsL1.body) ? optsL1.body.length : '?'}`,
  );

  // Fill level 1 so level 2 opens and becomes guessable.
  let completed = false;
  let firstVessel = null;
  for (let i = 0; i < 30 && !completed; i += 1) {
    const c = await rpc('contribute_marble', { p_amount: 50, p_world_id: worldId }, token);
    if (c.status !== 200 || !Array.isArray(c.body) || !c.body[0]) {
      check('contribute_marble over PostgREST', false, `status ${c.status} ${JSON.stringify(c.body).slice(0, 120)}`);
      break;
    }
    firstVessel = c.body[0].out_vessel_id;
    completed = c.body[0].out_completed;
  }
  check('contribute_marble returns out_vessel_id and completes', completed && firstVessel != null,
    `vessel ${firstVessel}`);

  const optsL2 = await rpc('guess_options', { p_world_id: worldId }, token);
  const rows = Array.isArray(optsL2.body) ? optsL2.body : [];
  check(
    'guess_options returns 7 buckets at level 2',
    optsL2.status === 200 && rows.length === 7,
    `rows ${rows.length}`,
  );
  if (rows.length === 7) {
    // Contiguity matters: a gap means a jittered target matches no bucket.
    const sorted = [...rows].sort((a, b) => a.out_bucket_index - b.out_bucket_index);
    let contiguous = true;
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].out_bucket_min !== sorted[i - 1].out_bucket_max + 1) contiguous = false;
    }
    check('bucket ladder over the wire is contiguous', contiguous,
      sorted.map((r) => `${r.out_bucket_min}-${r.out_bucket_max}`).join(' '));
    check('guess_options reports open=true on an empty vessel', sorted[0].out_open === true);
  }

  const g1 = await rpc('submit_guess', { p_bucket_index: 3, p_world_id: worldId }, token);
  const accepted = Array.isArray(g1.body) && g1.body[0] && g1.body[0].out_accepted;
  check('submit_guess accepts a first guess', g1.status === 200 && accepted === true,
    `status ${g1.status}`);

  const g2 = await rpc('submit_guess', { p_bucket_index: 5, p_world_id: worldId }, token);
  const reAccepted = Array.isArray(g2.body) && g2.body[0] && g2.body[0].out_accepted;
  // Immutability is the anti-cheat: a second guess must be refused, not overwrite.
  check('submit_guess REFUSES a second guess (immutable)', reAccepted === false);

  // --- reveal semantics: withheld while open, disclosed once complete ---
  const openVessel = await rpc('current_vessel', { p_world_id: worldId }, token);
  const openId = openVessel.body && openVessel.body.id;
  const hidden = await rpc('guess_result', { p_vessel_id: openId }, token);
  const hiddenRow = Array.isArray(hidden.body) ? hidden.body[0] : hidden.body;
  check(
    'guess_result WITHHOLDS the answer for an open vessel',
    hiddenRow && hiddenRow.out_revealed === false && hiddenRow.out_actual === null,
  );

  const shown = await rpc('guess_result', { p_vessel_id: firstVessel }, token);
  const shownRow = Array.isArray(shown.body) ? shown.body[0] : shown.body;
  check(
    'guess_result REVEALS the answer for a completed vessel',
    shownRow && shownRow.out_revealed === true && typeof shownRow.out_actual === 'number',
    `actual ${shownRow && shownRow.out_actual}`,
  );

  // --- tokens ---
  const bal = await rpc('my_tokens', {}, token);
  check('my_tokens returns a number', bal.status === 200 && typeof bal.body === 'number',
    `status ${bal.status} balance ${bal.body}`);

  const pub = await rpc('public_worlds', { p_limit: 5 }, token);
  check('public_worlds returns an array', pub.status === 200 && Array.isArray(pub.body),
    `${Array.isArray(pub.body) ? pub.body.length : '?'} rows`);

  // --- privileged functions must NOT be reachable as anon ---
  const settle = await rpc('settle_guesses', { p_vessel_id: firstVessel }, token);
  // Callable settle_guesses would let anyone mint tokens.
  check('settle_guesses is NOT callable by anon', settle.status >= 400, `status ${settle.status}`);

  const jitter = await rpc('new_jitter', {}, token);
  check('new_jitter is NOT callable by anon', jitter.status >= 400, `status ${jitter.status}`);

  const failed = checks.filter((c) => !c.pass);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) failed.forEach((f) => console.log(`  FAILED: ${f.name}`));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('harness error:', e.message);
  process.exit(1);
});
