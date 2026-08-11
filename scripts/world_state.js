
let Client; try { ({ Client } = require('pg')); } catch { ({ Client } = require('/tmp/pgrun/node_modules/pg')); }
const c = new Client({
  host: 'aws-1-us-east-2.pooler.supabase.com', port: Number(process.env.PGPORT || 6543),
  user: 'postgres.frtedkwjcdmlsukxstrv', password: process.env.PGPASSWORD,
  database: 'postgres', ssl: { rejectUnauthorized: false },
});
(async () => {
  await c.connect();
  const q = async (label, sql) => {
    try { const r = await c.query(sql); console.log('==', label, '=='); console.table(r.rows); }
    catch (e) { console.log('==', label, '== ERROR', e.message); }
  };
  await q('ticket cols', `select column_name from information_schema.columns
      where table_schema='public' and table_name='ad_reward_tickets' order by ordinal_position`);
  await q('grant cols', `select column_name from information_schema.columns
      where table_schema='public' and table_name='ad_reward_grants' order by ordinal_position`);
  await c.end();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
