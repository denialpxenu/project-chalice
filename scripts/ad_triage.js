/**
 * AD REWARD TRIAGE — which layer is dropping the ad reward?
 *
 * The guess reward works and shop debits work, so the wallet, RLS and RPC plumbing
 * are all proven. That narrows an unpaid ad watch to exactly three possibilities,
 * and the ticket rows tell them apart without touching the device:
 *
 *   A. NO TICKET for the watch          -> the client never called
 *                                          open_ad_reward_ticket(). Failure is in
 *                                          the app, BEFORE the ad. AdMob is fine.
 *   B. TICKET, never consumed          -> client minted + showed the ad, but no
 *                                         verified callback ever arrived. FIRST
 *                                         prove which ad unit the bundle carries:
 *                                         Google's SAMPLE units have no SSV
 *                                         config and never call back, which is
 *                                         the usual answer (2026-08-12: .env had
 *                                         APP_VARIANT=preview + no unit id, so
 *                                         every OTA shipped sample units). Only
 *                                         after that suspect console config.
 *   C. TICKET consumed, but no grant    -> the callback landed and verified, and
 *                                          grant_ad_reward() then declined (capped
 *                                          / duplicate) or credited the wrong row.
 *
 * Only B implicates AdMob. A and C are ours. Everything before now conflated them.
 *
 * Usage: PGPASSWORD='<db-pw>' node scripts/ad_triage.js [--user <uuid|8char>]
 */
let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = require('/tmp/pgrun/node_modules/pg'));
}

const argv = process.argv.slice(2);
const at = argv.indexOf('--user');
const USER = at >= 0 ? argv[at + 1] : null;

const c = new Client({
  host: 'aws-1-us-east-2.pooler.supabase.com',
  port: Number(process.env.PGPORT || 5432),
  user: 'postgres.frtedkwjcdmlsukxstrv',
  password: process.env.PGPASSWORD,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
});

const line = (s) => console.log(s);

(async () => {
  await c.connect();

  let uid = null;
  if (USER) {
    const m = await c.query(
      "SELECT id::text FROM auth.users WHERE id::text LIKE $1 || '%'",
      [USER.toLowerCase()],
    );
    if (m.rowCount !== 1) throw new Error(`--user ${USER} matched ${m.rowCount} rows`);
    uid = m.rows[0].id;
    line(`user        : ${uid}`);
  }

  // Ticket timeline. `consumed_at` is set by grant_ad_reward() only, so it is
  // direct evidence a verified callback reached the DB for that specific watch.
  const t = await c.query(
    `SELECT left(nonce, 9) AS nonce_fp, user_id::text, created_at, consumed_at
       FROM public.ad_reward_tickets
      ${uid ? 'WHERE user_id = $1' : ''}
      ORDER BY created_at DESC LIMIT 15`,
    uid ? [uid] : [],
  );
  line('\n--- TICKETS (most recent 15)');
  for (const r of t.rows) {
    line(
      `  ${r.created_at.toISOString()}  ${r.nonce_fp}  user=${r.user_id.slice(0, 8)}  ` +
        `consumed=${r.consumed_at ? r.consumed_at.toISOString() : 'NULL'}`,
    );
  }
  if (t.rowCount === 0) line('  (none)');

  const g = await c.query(
    `SELECT transaction_id, amount, user_id::text, created_at
       FROM public.ad_reward_grants
      ${uid ? 'WHERE user_id = $1' : ''}
      ORDER BY created_at DESC LIMIT 10`,
    uid ? [uid] : [],
  );
  line('\n--- GRANTS (the payout ledger)');
  for (const r of g.rows) {
    line(
      `  ${r.created_at.toISOString()}  tx=${String(r.transaction_id).slice(0, 12)}  ` +
        `+${r.amount}  user=${r.user_id.slice(0, 8)}`,
    );
  }
  if (g.rowCount === 0) line('  (none)');

  // Daily cap state: a capped user gets a verified callback and still no tokens,
  // which presents exactly like a broken callback from the device's point of view.
  if (uid) {
    const cap = await c.query(
      `SELECT COUNT(*) AS grants_today, COALESCE(SUM(amount),0) AS tokens_today
         FROM public.ad_reward_grants
        WHERE user_id = $1 AND created_at >= date_trunc('day', now())`,
      [uid],
    );
    line(`\n--- TODAY: ${JSON.stringify(cap.rows[0])}`);
  }

  const minted = t.rowCount;
  const consumed = t.rows.filter((r) => r.consumed_at).length;
  line('\n=== VERDICT');
  if (minted === 0) {
    line('  A: no tickets at all — the client is not minting. Fault is in the app,');
    line('     before the ad ever loads. AdMob is not involved.');
  } else if (consumed === 0) {
    line('  B: tickets minted, ZERO consumed — no verified callback reached the DB.');
    line('     Do NOT blame AdMob yet. Prove which ad unit the bundle requests:');
    line("     Google's SAMPLE units have no SSV config and never call back.");
    line('     On the device:  adb logcat -d | grep -a "ADLIFECYCLE AD_UNIT"');
    line('     testUnit=true / canEverPay=false  => that is the whole answer.');
    line('     Only if canEverPay=true is this AdMob dispatch or the endpoint.');
  } else if (g.rowCount === 0) {
    line('  C: tickets consumed but no grants — grant_ad_reward() declined every one.');
  } else {
    line(`  Grants exist (${g.rowCount}). Compare grant user_id against the device's`);
    line('  AUTHIDENTITY line: a credited-but-invisible balance is an identity mismatch.');
  }

  await c.end();
})().catch((e) => {
  console.error('FATAL', e.message);
  process.exit(1);
});
