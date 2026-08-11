/**
 * IDENTITY PROBE — is the device's user the same one that owns the wallet?
 *
 * Written because a stuck balance had a much simpler cause than any reward
 * pipeline bug: the two funded wallets belong to user ids that are NOT the id
 * claiming entitlements today. A new anonymous session = a new user_id = a fresh
 * 0-token wallet, and the "120 tokens" seen earlier belonged to older sessions.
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
  [
    'auth users: how many, and are they anonymous?',
    `SELECT id, is_anonymous, created_at, last_sign_in_at
       FROM auth.users ORDER BY created_at DESC LIMIT 12`,
  ],
  [
    'wallet vs entitlement vs ticket owners (do they overlap?)',
    `SELECT 'wallet' src, user_id::text, NULL::timestamptz at FROM public.player_tokens
      UNION ALL
     SELECT 'entitlement', user_id::text, max(created_at) FROM public.player_entitlements GROUP BY user_id
      UNION ALL
     SELECT 'ticket', user_id::text, max(created_at) FROM public.ad_reward_tickets GROUP BY user_id
      ORDER BY 1, 3 DESC NULLS LAST`,
  ],
  [
    'guesses: awarded flag by user',
    `SELECT user_id::text, count(*) total, count(*) FILTER (WHERE awarded) awarded,
            max(created_at) latest
       FROM public.guesses GROUP BY user_id ORDER BY latest DESC LIMIT 8`,
  ],
];

(async () => {
  await c.connect();
  for (const [label, sql] of Q) {
    try {
      const r = await c.query(sql);
      console.log('--- ' + label);
      console.log(JSON.stringify(r.rows, null, 1).slice(0, 2000));
    } catch (e) {
      console.log('--- ' + label + '\n  ERR ' + e.message);
    }
  }
  await c.end();
})().catch((e) => {
  console.error('FATAL', e.message);
  process.exit(1);
});
