/**
 * Ad-economy LEDGER REPORT — the only proof a rewarded ad actually paid.
 *
 * A success toast, a green test suite, and a saved SSV URL are all self-reports
 * from layers that can be wrong. A row in ad_reward_grants is not.
 *
 * Usage: PGPASSWORD='<db-pw>' node scripts/ledger_report.js
 */
let Client; try { ({ Client } = require('pg')); } catch { ({ Client } = require('/tmp/pgrun/node_modules/pg')); }
const c = new Client({
  // 5432, NOT 6543: on this pooler the transaction-mode port strips the `.{ref}`
  // suffix from the username and every connection dies with "password
  // authentication failed for user \"postgres\"" — which looks like a bad
  // password and is not.
  host: 'aws-1-us-east-2.pooler.supabase.com', port: Number(process.env.PGPORT || 5432),
  user: 'postgres.frtedkwjcdmlsukxstrv',
  password: process.env.PGPASSWORD, database: 'postgres',
  ssl: { rejectUnauthorized: false },
});
const Q = [
  ['GRANTS (the payout ledger)', `SELECT COUNT(*) total, COALESCE(SUM(amount),0) tokens_paid, MAX(created_at) latest FROM public.ad_reward_grants`],
  ['grants: most recent 10', `SELECT transaction_id, amount, created_at FROM public.ad_reward_grants ORDER BY created_at DESC LIMIT 10`],
  ['TICKETS (nonces minted -> watch attempts)', `SELECT COUNT(*) minted, COUNT(*) FILTER (WHERE consumed_at IS NOT NULL) consumed, MAX(created_at) latest FROM public.ad_reward_tickets`],
  ['WALLETS', `SELECT COUNT(*) wallets, COUNT(*) FILTER (WHERE balance>0) funded, COALESCE(SUM(balance),0) total_tokens FROM public.player_tokens`],
  ['SINK: entitlements bought', `SELECT COUNT(*) owned, COALESCE(SUM(price_paid),0) tokens_spent FROM public.player_entitlements`],
];
(async () => {
  await c.connect();
  for (const [label, sql] of Q) {
    try { const r = await c.query(sql); console.log('--- ' + label); console.log(JSON.stringify(r.rows)); }
    catch (e) { console.log('--- ' + label + '\n  ERR ' + e.message); }
  }
  await c.end();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
