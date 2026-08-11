/**
 * WALLET PROBE — why did a balance not move?
 *
 * Reads the three tables that can each independently explain a stuck balance:
 * the wallet rows themselves, the guess rewards (settled vs not), and the
 * entitlements. Usage:
 *
 *   PGPORT=5432 PGPASSWORD='<db-pw>' node scripts/wallet_probe.js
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

const Q = [
  ['wallet rows', `SELECT * FROM public.player_tokens LIMIT 5`],
  [
    'player_tokens columns',
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_name='player_tokens' ORDER BY ordinal_position`,
  ],
  [
    'guess columns',
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_name LIKE '%guess%' ORDER BY table_name, ordinal_position`,
  ],
  ['entitlements', `SELECT * FROM public.player_entitlements ORDER BY 1 DESC LIMIT 6`],
];

(async () => {
  await c.connect();
  for (const [label, sql] of Q) {
    try {
      const r = await c.query(sql);
      console.log('--- ' + label);
      console.log(JSON.stringify(r.rows, null, 1).slice(0, 1600));
    } catch (e) {
      console.log('--- ' + label + '\n  ERR ' + e.message);
    }
  }
  await c.end();
})().catch((e) => {
  console.error('FATAL', e.message);
  process.exit(1);
});
