/**
 * Post-apply verification for 0006_ad_rewards.sql.
 *
 * WHY: `REVOKE EXECUTE ... FROM anon` is a NO-OP against the implicit PUBLIC
 * grant Postgres puts on every new function. 0004 exists because that mistake
 * already shipped a client-callable token-minting function once. So we assert
 * the effective privilege, not the presence of a REVOKE statement.
 *
 * Usage: PGPASSWORD='<db-pw>' node scripts/verify_0006.js
 */
const { Client } = (() => { try { return require('pg'); } catch { return require('/tmp/pgrun/node_modules/pg'); } })();

const REF = process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';
const PASSWORD = process.env.PGPASSWORD;
if (!PASSWORD) { console.error('PGPASSWORD required'); process.exit(2); }

const client = new Client({
  host: `${process.env.SUPABASE_POOLER_PREFIX || 'aws-1'}-${process.env.SUPABASE_REGION || 'us-east-2'}.pooler.supabase.com`,
  port: 5432,
  user: `postgres.${REF}`,
  password: PASSWORD,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 8000,
});

const fails = [];
const ok = (m) => console.log(`  PASS  ${m}`);
const bad = (m) => { console.log(`  FAIL  ${m}`); fails.push(m); };

async function main() {
  await client.connect();

  // 1. objects exist
  const objs = await client.query(`
    SELECT p.proname, p.prosecdef
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('grant_ad_reward','my_ad_quota')
  `);
  const byName = Object.fromEntries(objs.rows.map((r) => [r.proname, r]));
  for (const fn of ['grant_ad_reward', 'my_ad_quota']) {
    if (byName[fn]) ok(`${fn}() exists`); else bad(`${fn}() MISSING`);
  }
  // SECURITY DEFINER is required: it writes to a table clients cannot touch.
  if (byName.grant_ad_reward?.prosecdef) ok('grant_ad_reward is SECURITY DEFINER');
  else bad('grant_ad_reward is NOT SECURITY DEFINER');

  const tbl = await client.query(`SELECT to_regclass('public.ad_reward_grants') AS t`);
  if (tbl.rows[0].t) ok('ad_reward_grants table exists'); else bad('ad_reward_grants MISSING');

  const rls = await client.query(`
    SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ad_reward_grants'::regclass
  `);
  if (rls.rows[0]?.relrowsecurity) ok('ad_reward_grants has RLS enabled');
  else bad('ad_reward_grants RLS is OFF');

  // 2. effective execute privilege — the part that actually matters
  for (const role of ['anon', 'authenticated', 'public']) {
    const r = await client.query(
      `SELECT has_function_privilege($1, 'public.grant_ad_reward(uuid,text,text,text)', 'EXECUTE') AS can`,
      [role === 'public' ? 'public' : role],
    ).catch(() => null);
    if (!r) { bad(`could not evaluate grant_ad_reward privilege for ${role} (signature mismatch?)`); continue; }
    if (r.rows[0].can) bad(`${role} CAN EXECUTE grant_ad_reward — token minting is client-callable`);
    else ok(`${role} cannot execute grant_ad_reward`);
  }

  const svc = await client.query(
    `SELECT has_function_privilege('service_role', 'public.grant_ad_reward(uuid,text,text,text)', 'EXECUTE') AS can`,
  ).catch(() => ({ rows: [{ can: null }] }));
  if (svc.rows[0].can === true) ok('service_role can execute grant_ad_reward');
  else bad('service_role CANNOT execute grant_ad_reward — SSV function will 403');

  // my_ad_quota is a read-only self-scoped view of the cap; clients need it.
  const quotaAuth = await client.query(
    `SELECT has_function_privilege('authenticated', 'public.my_ad_quota()', 'EXECUTE') AS can`,
  ).catch(() => ({ rows: [{ can: null }] }));
  if (quotaAuth.rows[0].can === true) ok('authenticated can execute my_ad_quota');
  else bad('authenticated cannot execute my_ad_quota — UI cap display will fail');

  // 3. direct table writes must be closed to clients
  for (const role of ['anon', 'authenticated']) {
    const r = await client.query(
      `SELECT has_table_privilege($1, 'public.ad_reward_grants', 'INSERT') AS can`, [role],
    );
    if (r.rows[0].can) bad(`${role} can INSERT into ad_reward_grants directly`);
    else ok(`${role} cannot INSERT into ad_reward_grants`);
  }

  // 4. replay protection: the SSV transaction_id must be unique, else one
  //    verified ad callback can be replayed for unlimited tokens.
  const uniq = await client.query(`
    SELECT i.indisunique, pg_get_indexdef(i.indexrelid) AS def
    FROM pg_index i WHERE i.indrelid = 'public.ad_reward_grants'::regclass AND i.indisunique
  `);
  const hasTxUnique = uniq.rows.some((r) => /transaction_id/i.test(r.def));
  if (hasTxUnique) ok('unique index on transaction_id (replay-safe)');
  else bad('NO unique index on transaction_id — SSV callbacks are replayable');

  await client.end();
  console.log(fails.length ? `\n${fails.length} CHECK(S) FAILED` : '\nall checks passed');
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => { console.error('verify FAILED:', e.message); process.exit(1); });
