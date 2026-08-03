/**
 * Adversarial end-to-end test of the ad-reward economy against the LIVE DB.
 *
 * WHY NOT JEST: this exercises real plpgsql, real advisory locks, real UNIQUE
 * constraints and real RLS. Mocking any of that would test the mock. The whole
 * value here is that the database says no.
 *
 * Usage: PGPASSWORD='<db-pw>' node scripts/verify_ad_economy.js
 *
 * Creates two throwaway auth.users, runs the attacks, and always cleans up.
 */
const { Client } = (() => { try { return require('pg'); } catch { return require('/tmp/pgrun/node_modules/pg'); } })();
const crypto = require('crypto');

const REF = process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';
if (!process.env.PGPASSWORD) { console.error('PGPASSWORD required'); process.exit(2); }

const client = new Client({
  host: `${process.env.SUPABASE_POOLER_PREFIX || 'aws-1'}-${process.env.SUPABASE_REGION || 'us-east-2'}.pooler.supabase.com`,
  port: 5432, user: `postgres.${REF}`, password: process.env.PGPASSWORD,
  database: 'postgres', ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000,
});

const fails = [];
const ok = (m) => console.log(`  PASS  ${m}`);
const bad = (m) => { console.log(`  FAIL  ${m}`); fails.push(m); };

const VICTIM = crypto.randomUUID();
const ATTACKER = crypto.randomUUID();

/** Run as a specific end-user, exactly as PostgREST does. */
async function asUser(uid, fn) {
  await client.query('BEGIN');
  try {
    await client.query(`SET LOCAL ROLE authenticated`);
    await client.query(`SELECT set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    const r = await fn();
    await client.query('COMMIT');
    return r;
  } catch (e) { await client.query('ROLLBACK'); throw e; }
}

async function seed() {
  for (const id of [VICTIM, ATTACKER]) {
    await client.query(
      `INSERT INTO auth.users (id, instance_id, aud, role, email, created_at, updated_at)
       VALUES ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`, [id, `test-${id.slice(0, 8)}@example.invalid`]);
  }
}

async function cleanup() {
  await client.query(`DELETE FROM auth.users WHERE id = ANY($1)`, [[VICTIM, ATTACKER]]);
}

const balance = async (uid) => {
  const r = await client.query(`SELECT COALESCE(balance,0) b FROM public.player_tokens WHERE user_id=$1`, [uid]);
  return r.rows[0]?.b ?? 0;
};
const grant = (nonce, txn) =>
  client.query(`SELECT * FROM public.grant_ad_reward($1,$2,'unit','cd')`, [nonce, txn]);

async function main() {
  await client.connect();
  await seed();
  try {
    // --- 0. the old vulnerable signature must be GONE ------------------------
    const old = await client.query(`
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname='grant_ad_reward'
        AND pg_get_function_identity_arguments(p.oid) = 'uuid, text, text, text'`);
    if (old.rowCount === 0) ok('vulnerable grant_ad_reward(uuid,...) overload is dropped');
    else bad('vulnerable grant_ad_reward(uuid,...) STILL EXISTS — stale Edge Fn would use it');

    // --- 1. clients cannot call the grant path -------------------------------
    for (const role of ['anon', 'authenticated']) {
      const r = await client.query(
        `SELECT has_function_privilege($1,'public.grant_ad_reward(text,text,text,text)','EXECUTE') c`, [role]);
      if (r.rows[0].c) bad(`${role} can execute grant_ad_reward`); else ok(`${role} cannot execute grant_ad_reward`);
    }

    // --- 2. a ticket is bound to auth.uid(), not to any argument -------------
    const t = await asUser(VICTIM, () => client.query(`SELECT * FROM public.open_ad_reward_ticket()`));
    const victimNonce = t.rows[0].out_nonce;
    if (/^rw_[0-9a-f]{64}$/.test(victimNonce || '')) ok('open_ad_reward_ticket issues a well-formed nonce');
    else bad(`malformed nonce: ${victimNonce}`);

    const owner = await client.query(`SELECT user_id FROM public.ad_reward_tickets WHERE nonce=$1`, [victimNonce]);
    if (owner.rows[0]?.user_id === VICTIM) ok('nonce is bound to the caller uid');
    else bad('nonce bound to the wrong user');

    // --- 3. THE ORIGINAL EXPLOIT: forge a nonce ------------------------------
    const forged = `rw_${crypto.randomBytes(32).toString('hex')}`;
    const f = await grant(forged, `txn-forged-${Date.now()}`);
    if (f.rows[0].out_granted === false && f.rows[0].out_reason === 'invalid_ticket')
      ok('forged nonce rejected (invalid_ticket)');
    else bad(`forged nonce was honoured: ${JSON.stringify(f.rows[0])}`);

    // --- 4. THE CAP BYPASS: fresh identity per view -------------------------
    // Previously: a new uuid each callback always read "0 grants today".
    // Now the beneficiary comes from a ticket, and tickets are refused at cap.
    let capBypassTokens = 0;
    for (let i = 0; i < 9; i += 1) {
      const n = `rw_${crypto.randomBytes(32).toString('hex')}`;
      const r = await grant(n, `txn-bypass-${i}-${Date.now()}`);
      if (r.rows[0].out_granted) capBypassTokens += r.rows[0].out_amount;
    }
    if (capBypassTokens === 0) ok('cap bypass via fresh identities yields 0 tokens');
    else bad(`cap bypass still works: minted ${capBypassTokens} tokens`);

    // --- 5. single-use ------------------------------------------------------
    const g1 = await grant(victimNonce, `txn-a-${Date.now()}`);
    if (g1.rows[0].out_granted === true && g1.rows[0].out_amount === 10) ok('valid ticket grants 10 tokens');
    else bad(`valid ticket did not grant: ${JSON.stringify(g1.rows[0])}`);

    const g2 = await grant(victimNonce, `txn-b-${Date.now()}`);
    if (g2.rows[0].out_granted === false) ok('consumed ticket cannot be reused');
    else bad('ticket is REUSABLE — unlimited tokens per ad');

    // --- 6. replay of the same AdMob transaction ---------------------------
    const t2 = await asUser(VICTIM, () => client.query(`SELECT * FROM public.open_ad_reward_ticket()`));
    const txn = `txn-replay-${Date.now()}`;
    await grant(t2.rows[0].out_nonce, txn);
    const t3 = await asUser(VICTIM, () => client.query(`SELECT * FROM public.open_ad_reward_ticket()`));
    const rp = await grant(t3.rows[0].out_nonce, txn);
    if (rp.rows[0].out_granted === false && rp.rows[0].out_reason === 'duplicate')
      ok('replayed transaction_id rejected (duplicate)');
    else bad(`transaction replay paid twice: ${JSON.stringify(rp.rows[0])}`);

    // --- 7. attacker cannot redeem the victim's ticket to their own wallet --
    const t4 = await asUser(VICTIM, () => client.query(`SELECT * FROM public.open_ad_reward_ticket()`));
    const beforeAtk = await balance(ATTACKER);
    await grant(t4.rows[0].out_nonce, `txn-steal-${Date.now()}`);
    const afterAtk = await balance(ATTACKER);
    if (afterAtk === beforeAtk) ok("stolen nonce credits its owner, not the redeemer");
    else bad(`attacker gained ${afterAtk - beforeAtk} tokens from someone else's nonce`);

    // --- 8. the real cap holds ---------------------------------------------
    // VICTIM has 3 grants so far (steps 5, 6, 7). Cap is 5.
    let extra = 0;
    for (let i = 0; i < 6; i += 1) {
      const tk = await asUser(VICTIM, () => client.query(`SELECT * FROM public.open_ad_reward_ticket()`));
      if (!tk.rows[0].out_nonce) continue;           // refused at cap
      const r = await grant(tk.rows[0].out_nonce, `txn-cap-${i}-${Date.now()}`);
      if (r.rows[0].out_granted) extra += 1;
    }
    const total = await client.query(
      `SELECT COUNT(*)::int c FROM public.ad_reward_grants WHERE user_id=$1`, [VICTIM]);
    if (total.rows[0].c === 5) ok(`daily cap enforced at exactly 5 grants (2 more allowed, ${extra} taken)`);
    else bad(`cap breached: ${total.rows[0].c} grants for one user in one day`);

    const bal = await balance(VICTIM);
    if (bal === 50) ok('balance is exactly 5 x 10 = 50 tokens');
    else bad(`balance is ${bal}, expected 50`);

    // --- 9. clients cannot read the nonce table ---------------------------
    for (const role of ['anon', 'authenticated']) {
      const r = await client.query(`SELECT has_table_privilege($1,'public.ad_reward_tickets','SELECT') c`, [role]);
      if (r.rows[0].c) bad(`${role} can SELECT ad_reward_tickets — nonces are enumerable`);
      else ok(`${role} cannot read ad_reward_tickets`);
    }

    // --- 10. expired ticket -----------------------------------------------
    const t5 = await asUser(VICTIM, () => client.query(`SELECT * FROM public.open_ad_reward_ticket()`));
    if (t5.rows[0].out_nonce) {
      await client.query(`UPDATE public.ad_reward_tickets SET created_at = NOW() - INTERVAL '3 hours' WHERE nonce=$1`,
        [t5.rows[0].out_nonce]);
      const ex = await grant(t5.rows[0].out_nonce, `txn-exp-${Date.now()}`);
      if (ex.rows[0].out_reason === 'invalid_ticket') ok('expired ticket rejected');
      else bad(`expired ticket honoured: ${JSON.stringify(ex.rows[0])}`);
    } else {
      ok('expired-ticket case n/a (capped, ticket refused up front)');
    }
  } finally {
    await cleanup();
    await client.end();
  }
  console.log(fails.length ? `\n${fails.length} CHECK(S) FAILED` : `\nall checks passed`);
  process.exit(fails.length ? 1 : 0);
}

main().catch(async (e) => {
  console.error('verify FAILED:', e.message);
  try { await cleanup(); await client.end(); } catch {}
  process.exit(1);
});
