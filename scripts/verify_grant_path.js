#!/usr/bin/env node
/**
 * PROVE THE GRANT PATH WITHOUT WATCHING AN AD.
 *
 * WHY THIS EXISTS
 * ---------------
 * AdMob is replacing our server-issued nonce with a placeholder (`fake-user-id-1234`)
 * on impressions from the internal-testing track / registered test devices. The
 * callback is genuine -- signature verifies, 32-hex transaction_id, correct ad
 * unit, reward_amount=10 -- but the one field that identifies the beneficiary is
 * destroyed in flight. So a tap on a test build CANNOT produce a grant, no matter
 * how correct every other component is, and "watch an ad" is therefore not a test
 * of our code at all.
 *
 * This script exercises EVERYTHING except Google's dispatch:
 *
 *   open_ad_reward_ticket()  -> real nonce, bound to a real auth user
 *   grant_ad_reward(p_nonce) -> the actual payment, as service_role
 *   ledger + wallet reads    -> proof a token moved
 *   adversarial replays      -> proof the defences hold
 *
 * A pass here means: if a callback ever arrives carrying an intact nonce, the
 * player gets paid. That is the strongest statement obtainable without Google.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 * --------------------------------
 * It does not fake a signed callback. Signature verification is covered by
 * scripts/verify_ssv_contract.ts against the real Edge Function. Splitting these
 * keeps each one honest: this script would pass even if the crypto were broken,
 * and that one would pass even if the DB were broken.
 *
 * CREDENTIAL
 * ----------
 * Needs the service_role key (legacy JWT or sb_secret_...), because
 * grant_ad_reward is revoked from anon/authenticated by design -- only the Edge
 * Function may pay. Dashboard -> Project Settings -> API keys.
 *
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/verify_grant_path.js
 *
 * Creates a throwaway auth user and DELETES it in a finally block.
 */

const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '..', '.env');
const env = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    env[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
}

const URL_BASE = process.env.EXPO_PUBLIC_SUPABASE_URL || env.EXPO_PUBLIC_SUPABASE_URL;
const ANON = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!URL_BASE || !ANON) {
  console.error('FAIL: EXPO_PUBLIC_SUPABASE_URL / ANON_KEY missing from env and .env');
  process.exit(2);
}
if (!SERVICE) {
  console.error('FAIL: SUPABASE_SERVICE_ROLE_KEY not set.');
  console.error('');
  console.error('  grant_ad_reward() is revoked from anon and authenticated on purpose:');
  console.error('  only the Edge Function may move a balance. Testing the payment');
  console.error('  therefore requires the same credential the Edge Function uses.');
  console.error('');
  console.error('  Dashboard -> Project Settings -> API keys -> service_role');
  console.error('  SUPABASE_SERVICE_ROLE_KEY=... node scripts/verify_grant_path.js');
  process.exit(2);
}

let pass = 0;
let fail = 0;
const ok = (m) => { pass += 1; console.log(`  PASS  ${m}`); };
const bad = (m, extra) => {
  fail += 1;
  console.log(`  FAIL  ${m}`);
  if (extra !== undefined) console.log(`        ${JSON.stringify(extra)}`);
};

const req = async (p, { method = 'POST', token, body, prefer } = {}) => {
  const headers = {
    apikey: ANON,
    Authorization: `Bearer ${token || ANON}`,
    'content-type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${URL_BASE}${p}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON is fine */ }
  return { status: res.status, text, json };
};

/** SECURITY DEFINER RPCs returning TABLE come back as a 1-element array in some
 *  shapes and a bare object in others. Unwrap defensively. */
const row = (j) => (Array.isArray(j) ? j[0] : j);

const admin = (p, opts = {}) => {
  const headers = {
    apikey: SERVICE,
    Authorization: `Bearer ${SERVICE}`,
    'content-type': 'application/json',
  };
  if (opts.prefer) headers.Prefer = opts.prefer;
  return fetch(`${URL_BASE}${p}`, {
    method: opts.method || 'POST',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  }).then(async (r) => {
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* ignore */ }
    return { status: r.status, text, json };
  });
};

const main = async () => {
  console.log('=== grant-path verification (no ad impressions) ===');
  console.log(`project ${URL_BASE}`);
  console.log('');

  // Sanity: the service_role credential actually works before we create state.
  const probe = await admin('/rest/v1/ad_reward_grants?select=count', { method: 'GET' });
  if (probe.status !== 200) {
    console.error(`FAIL: service_role key rejected (${probe.status}): ${probe.text.slice(0, 200)}`);
    console.error('  A wrong key here reads as "no grants", which is the exact false');
    console.error('  negative this script exists to avoid. Refusing to continue.');
    process.exit(2);
  }
  const grantsBefore = probe.json?.[0]?.count ?? '?';
  console.log(`ledger rows before: ${grantsBefore}`);
  console.log('');

  let uid = null;
  let token = null;

  try {
    // ---- 1. A real authenticated user, via the real auth endpoint -----------
    const email = `ssvgrant_${Date.now()}_${process.pid}@example.com`;
    const su = await req('/auth/v1/signup', {
      body: { email, password: `Tp!${Math.random().toString(36).slice(2)}A9` },
    });
    token = su.json?.access_token;
    uid = su.json?.user?.id;
    if (!token || !uid) {
      bad('create throwaway auth user', su.text.slice(0, 200));
      throw new Error('cannot continue without a session');
    }
    ok(`throwaway user created (${uid.slice(0, 8)})`);

    // ---- 2. Quota, over a real JWT (exercises PostgREST claim handling) -----
    const quota = row((await req('/rest/v1/rpc/my_ad_quota', { token, body: {} })).json);
    if (quota && quota.out_cap > 0 && quota.out_reward > 0) {
      ok(`my_ad_quota: cap=${quota.out_cap} remaining=${quota.out_remaining} reward=${quota.out_reward}`);
    } else {
      bad('my_ad_quota returned an unusable shape', quota);
    }
    const reward = quota?.out_reward ?? 0;
    const cap = quota?.out_cap ?? 0;

    // ---- 3. Mint a ticket --------------------------------------------------
    const t1 = row((await req('/rest/v1/rpc/open_ad_reward_ticket', { token, body: {} })).json);
    const nonce = t1?.out_nonce;
    if (nonce && /^rw_[0-9a-f]{64}$/.test(nonce)) {
      ok(`ticket minted, nonce well-formed (${nonce.slice(0, 9)}...)`);
    } else {
      bad('open_ad_reward_ticket did not return a well-formed nonce', t1);
      throw new Error('no nonce');
    }

    // ---- 4. THE PAYMENT. This is the thing an ad watch cannot currently test.
    const txn = `verify-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const g = row((await admin('/rest/v1/rpc/grant_ad_reward', {
      body: {
        p_nonce: nonce,
        p_transaction_id: txn,
        p_ad_unit_id: 'verify_grant_path',
        p_custom_data: null,
      },
    })).json);

    if (g?.out_granted === true && g.out_amount === reward) {
      ok(`GRANTED ${g.out_amount} tokens, balance now ${g.out_balance}, remaining ${g.out_remaining}`);
    } else {
      bad('grant_ad_reward did not grant', g);
    }

    // ---- 5. Prove it on the LEDGER, not on the return value ----------------
    const led = await admin(
      `/rest/v1/ad_reward_grants?select=transaction_id,amount,user_id&transaction_id=eq.${txn}`,
      { method: 'GET' },
    );
    if (led.json?.length === 1 && led.json[0].user_id === uid) {
      ok(`ledger row exists and is owned by the ticket's user (not the caller)`);
    } else {
      bad('ledger row missing or wrong owner', led.json);
    }

    const wal = await admin(
      `/rest/v1/player_tokens?select=balance,earned_total&user_id=eq.${uid}`,
      { method: 'GET' },
    );
    if (wal.json?.[0]?.balance === reward) {
      ok(`wallet balance == reward (${reward}), earned_total == ${wal.json[0].earned_total}`);
    } else {
      bad('wallet balance did not move to exactly the reward', wal.json);
    }

    // ---- 6. Adversarial: the defences that make this safe to ship ----------
    /**
     * REPLAY OF A transaction_id, tested with a FRESH ticket.
     *
     * Replaying the *same* nonce AND the same transaction_id does NOT return
     * 'duplicate' -- it returns 'invalid_ticket', because grant_ad_reward()
     * resolves the ticket BEFORE it checks the ledger, and the ticket was
     * consumed by the first grant. That ordering is correct, but it means the
     * obvious way to write this test asserts the wrong reason and fails on a
     * healthy system.
     *
     * Operationally this matters: when Google retries a callback it repeats the
     * same nonce and transaction_id, so the retry lands on 'invalid_ticket', not
     * 'duplicate'. Both are terminal 200s that pay nothing, so behaviour is
     * correct -- but do not read 'invalid_ticket' in the logs as evidence of a
     * forged nonce when it may simply be a retry of an already-paid callback.
     *
     * To exercise the UNIQUE(transaction_id) defence specifically, a fresh valid
     * ticket must be paired with an already-used transaction_id.
     */
    const t2 = row((await req('/rest/v1/rpc/open_ad_reward_ticket', { token, body: {} })).json);
    const dup = row((await admin('/rest/v1/rpc/grant_ad_reward', {
      body: { p_nonce: t2?.out_nonce, p_transaction_id: txn },
    })).json);
    if (dup?.out_granted === false && dup.out_reason === 'duplicate') {
      ok('reused transaction_id on a fresh ticket -> duplicate, paid nothing');
    } else {
      bad('reused transaction_id was not refused as duplicate', dup);
    }

    const retry = row((await admin('/rest/v1/rpc/grant_ad_reward', {
      body: { p_nonce: nonce, p_transaction_id: txn },
    })).json);
    if (retry?.out_granted === false) {
      ok(`Google-style retry (same nonce+txn) pays nothing (reason: ${retry.out_reason})`);
    } else {
      bad('a repeated callback double-paid', retry);
    }

    const reuse = row((await admin('/rest/v1/rpc/grant_ad_reward', {
      body: { p_nonce: nonce, p_transaction_id: `${txn}-second` },
    })).json);
    if (reuse?.out_granted === false && reuse.out_reason === 'invalid_ticket') {
      ok('consumed ticket cannot be reused (single-use holds)');
    } else {
      bad('consumed ticket was accepted again', reuse);
    }

    const forged = row((await admin('/rest/v1/rpc/grant_ad_reward', {
      body: { p_nonce: `rw_${'0'.repeat(64)}`, p_transaction_id: `${txn}-forged` },
    })).json);
    if (forged?.out_granted === false && forged.out_reason === 'invalid_ticket') {
      ok('forged nonce refused');
    } else {
      bad('forged nonce was accepted', forged);
    }

    // The exact value AdMob is sending. Must be refused: it maps to no ticket.
    const fake = row((await admin('/rest/v1/rpc/grant_ad_reward', {
      body: { p_nonce: 'fake-user-id-1234', p_transaction_id: `${txn}-fake` },
    })).json);
    if (fake?.out_granted === false) {
      ok(`the placeholder AdMob is sending is refused (reason: ${fake.out_reason})`);
    } else {
      bad('the AdMob placeholder was ACCEPTED -- this would be a free-money bug', fake);
    }

    // A client must not be able to pay itself.
    const selfPay = await req('/rest/v1/rpc/grant_ad_reward', {
      token,
      body: { p_nonce: nonce, p_transaction_id: `${txn}-self` },
    });
    if (selfPay.status === 404 || selfPay.status === 403) {
      ok(`authenticated client cannot call grant_ad_reward (${selfPay.status} -- expected)`);
    } else {
      bad('a client could reach grant_ad_reward', selfPay.status);
    }

    // Clients must not be able to read the nonce->user mapping.
    const peek = await req('/rest/v1/ad_reward_tickets?select=nonce', { method: 'GET', token });
    if (peek.status !== 200 || (peek.json?.length ?? 0) === 0) {
      ok(`client cannot enumerate tickets (${peek.status})`);
    } else {
      bad('client could read the ticket table', peek.json);
    }

    // ---- 7. The daily cap, counted against the RESOLVED user ---------------
    let granted = 1; // the one above
    for (let i = 0; i < cap + 2; i += 1) {
      const tk = row((await req('/rest/v1/rpc/open_ad_reward_ticket', { token, body: {} })).json);
      if (!tk?.out_nonce) break; // server refuses once capped -- correct
      const r = row((await admin('/rest/v1/rpc/grant_ad_reward', {
        body: { p_nonce: tk.out_nonce, p_transaction_id: `${txn}-cap-${i}` },
      })).json);
      if (r?.out_granted) granted += 1;
    }
    if (granted === cap) {
      ok(`cap enforced at exactly ${cap} grants`);
    } else {
      bad(`cap not enforced: ${granted} grants against a cap of ${cap}`, { granted, cap });
    }

    const wal2 = await admin(
      `/rest/v1/player_tokens?select=balance&user_id=eq.${uid}`,
      { method: 'GET' },
    );
    if (wal2.json?.[0]?.balance === cap * reward) {
      ok(`final balance == cap x reward == ${cap * reward}`);
    } else {
      bad(`final balance != cap x reward (${cap * reward})`, wal2.json);
    }
  } catch (e) {
    console.log(`  ERROR ${e.message}`);
  } finally {
    if (uid) {
      const del = await admin(`/auth/v1/admin/users/${uid}`, { method: 'DELETE' });
      console.log('');
      console.log(
        del.status < 300
          ? `cleanup: throwaway user ${uid.slice(0, 8)} deleted (cascades ticket/grant/wallet rows)`
          : `cleanup WARNING: could not delete ${uid} (${del.status}) -- remove manually`,
      );
    }
  }

  console.log('');
  console.log(`${pass} passed, ${fail} failed`);
  if (fail === 0) {
    console.log('');
    console.log('VERDICT: the grant path is proven end-to-end minus Google dispatch.');
    console.log('  A callback carrying an INTACT nonce would pay the correct player,');
    console.log('  exactly once, up to the daily cap. The only unproven link is AdMob');
    console.log('  preserving our nonce in the user_id field -- which it currently does');
    console.log('  NOT do on test-device traffic (it sends fake-user-id-1234 instead).');
  }
  process.exit(fail === 0 ? 0 : 1);
};

main().catch((e) => {
  console.error('unexpected:', e);
  process.exit(2);
});
