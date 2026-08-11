/**
 * ORPHAN WALLET REPORT (read-only).
 *
 * 43 anonymous users accumulated for one device because ensureAnonSession() was
 * not single-flight and the session did not always survive restart. Tokens
 * credited correctly, but to users nobody can sign in as again.
 *
 * This script only REPORTS. It deliberately does not merge:
 *
 *   - Merging requires knowing WHICH user the device is now, and that is only
 *     observable from the device (the AUTHIDENTITY log line), not from here.
 *   - "Every anonymous wallet belongs to Andrew" is an assumption that is true
 *     today and false the moment a second person installs the app. A merge
 *     keyed on that assumption is a financial-data bug waiting to happen.
 *
 * So: run this, read the AUTHIDENTITY line off the device, then pass the target
 * explicitly to merge_orphan_wallets.js.
 *
 *   PGPORT=5432 PGPASSWORD='<db-pw>' node scripts/orphan_wallets.js
 */
let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = require('/tmp/pgrun/node_modules/pg'));
}

const c = new Client({
  host: 'aws-1-us-east-2.pooler.supabase.com',
  port: Number(process.env.PGPORT || 5432),
  user: 'postgres.frtedkwjcdmlsukxstrv',
  password: process.env.PGPASSWORD,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
});

(async () => {
  await c.connect();

  const wallets = await c.query(
    `SELECT user_id::text, balance, earned_total, purchased_total, updated_at
       FROM public.player_tokens WHERE balance > 0 ORDER BY balance DESC`,
  );
  console.log('--- funded wallets');
  for (const w of wallets.rows) {
    console.log(
      `  ${w.user_id.slice(0, 8)}  balance=${w.balance}  earned=${w.earned_total}  updated=${w.updated_at ? w.updated_at.toISOString() : 'null'}`,
    );
  }
  const total = wallets.rows.reduce((s, w) => s + Number(w.balance), 0);
  console.log(`  TOTAL RECOVERABLE: ${total} tokens across ${wallets.rows.length} wallets`);

  // Which of those users still has a usable session? None, if they were orphaned
  // -- but worth stating rather than assuming.
  const users = await c.query(
    `SELECT count(*) total, count(*) FILTER (WHERE is_anonymous) anon FROM auth.users`,
  );
  console.log(
    `--- auth.users: ${users.rows[0].total} total, ${users.rows[0].anon} anonymous`,
  );

  const churn = await c.query(
    `SELECT count(*) n FROM (
       SELECT EXTRACT(EPOCH FROM (created_at - lag(created_at) OVER (ORDER BY created_at))) s
         FROM auth.users
     ) q WHERE s < 30`,
  );
  console.log(
    `--- users created <30s after another (the single-flight race): ${churn.rows[0].n}`,
  );

  console.log(
    '\nNext: read the AUTHIDENTITY line from the device, then run\n' +
      '  node scripts/merge_orphan_wallets.js --into <full-user-uuid> [--commit]',
  );

  await c.end();
})().catch((e) => {
  console.error('FATAL', e.message);
  process.exit(1);
});
