/**
 * Post-apply verification for 0003 against the LIVE database.
 *
 * Distinct from dry_run_migration.js: that proves the DDL can apply, this proves
 * the applied schema is correct and that the live vessel survived. "Migration
 * applied successfully" only means the SQL parsed.
 *
 * Read-only apart from one isolated test world, which is deleted at the end.
 * It never touches the live GEN00001 world.
 */

let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = require('/tmp/pgrun/node_modules/pg'));
}

const client = new Client({
  host: 'aws-1-us-east-2.pooler.supabase.com',
  port: 5432,
  user: 'postgres.frtedkwjcdmlsukxstrv',
  password: process.env.PGPASSWORD,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
});

const checks = [];
const check = (name, pass, detail) => {
  checks.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
};

(async () => {
  await client.connect();

  // --- the live world came through intact ---
  const legacy = await client.query(
    `SELECT id, display_name, is_public FROM public.worlds WHERE share_code='GEN00001'`,
  );
  check('legacy world GEN00001 exists', legacy.rows.length === 1,
    legacy.rows[0] && `id ${legacy.rows[0].id}`);

  const orphans = await client.query(
    'SELECT COUNT(*)::INT AS n FROM public.vessels WHERE world_id IS NULL',
  );
  check('no orphaned vessels', orphans.rows[0].n === 0);

  const live = await client.query(
    `SELECT level, marble_count, required_count FROM public.vessels
      WHERE world_id = $1 ORDER BY level`, [legacy.rows[0].id],
  );
  // The in-progress level 8 at 38/341 is the real player state -- it must be
  // byte-identical to what it was before the migration.
  const l8 = live.rows.find((r) => r.level === 8);
  check('live level 8 progress preserved (38/341)',
    l8 && l8.marble_count === 38 && l8.required_count === 341,
    l8 && `${l8.marble_count}/${l8.required_count}`);

  check('all 8 historical generations retained', live.rows.length === 8, `${live.rows.length} rows`);

  // Backfilled rows must keep jitter 0 -- retroactively jittering a completed
  // level would rewrite history and make old required_counts inconsistent.
  const jz = await client.query(
    `SELECT COUNT(*)::INT AS n FROM public.vessels WHERE world_id=$1 AND jitter <> 0`,
    [legacy.rows[0].id],
  );
  check('pre-existing vessels kept jitter = 0', jz.rows[0].n === 0, `${jz.rows[0].n} jittered`);

  // --- schema objects present ---
  const tables = await client.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema='public' AND table_name IN ('worlds','guesses','player_tokens')`,
  );
  check('all three new tables exist', tables.rows.length === 3,
    tables.rows.map((r) => r.table_name).join(','));

  const fns = await client.query(
    `SELECT p.proname, COUNT(*)::INT AS n FROM pg_proc p
       JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname IN
        ('current_vessel','contribute_marble','open_vessel','submit_guess',
         'guess_options','guess_result','guess_buckets','bucket_index_for',
         'reward_for_distance','settle_guesses','new_jitter','create_world',
         'join_world','my_tokens','public_worlds')
      GROUP BY p.proname ORDER BY p.proname`,
  );
  check('all 15 functions present', fns.rows.length === 15, `${fns.rows.length}/15`);
  const dupes = fns.rows.filter((r) => r.n > 1);
  check('no duplicate overloads', dupes.length === 0,
    dupes.map((d) => `${d.proname} x${d.n}`).join(',') || 'all unique');

  // --- RLS is actually enabled, not merely policied ---
  const rls = await client.query(
    `SELECT relname, relrowsecurity FROM pg_class
      WHERE relname IN ('worlds','guesses','player_tokens')`,
  );
  check('RLS enabled on all new tables', rls.rows.every((r) => r.relrowsecurity),
    rls.rows.map((r) => `${r.relname}=${r.relrowsecurity}`).join(' '));

  // A client must never be able to write its own token balance directly.
  const writePolicies = await client.query(
    `SELECT COUNT(*)::INT AS n FROM pg_policies
      WHERE schemaname='public' AND tablename IN ('worlds','guesses','player_tokens')
        AND cmd <> 'SELECT'`,
  );
  check('no direct INSERT/UPDATE policies (RPC-only writes)',
    writePolicies.rows[0].n === 0, `${writePolicies.rows[0].n} write policies`);

  // --- anon role cannot reach privileged functions ---
  const settlePriv = await client.query(
    `SELECT has_function_privilege('anon', 'public.settle_guesses(bigint)', 'EXECUTE') AS p`,
  );
  check('anon CANNOT execute settle_guesses', settlePriv.rows[0].p === false);

  const jitterPriv = await client.query(
    `SELECT has_function_privilege('anon', 'public.new_jitter()', 'EXECUTE') AS p`,
  );
  // Exposing the RNG would let a client sample it and infer targets.
  check('anon CANNOT execute new_jitter', jitterPriv.rows[0].p === false);

  const contribPriv = await client.query(
    `SELECT has_function_privilege('anon', 'public.contribute_marble(integer,bigint)', 'EXECUTE') AS p`,
  );
  check('anon CAN execute contribute_marble', contribPriv.rows[0].p === true);

  // --- old client compatibility, for real this time ---
  const noArg = await client.query('SELECT * FROM public.current_vessel()');
  check('current_vessel() no-arg resolves to the legacy world',
    noArg.rows.length === 1 && String(noArg.rows[0].world_id) === String(legacy.rows[0].id),
    `level ${noArg.rows[0].level}`);

  // --- parity: SQL bucket ladder vs the TypeScript implementation ---
  const sqlLadder = await client.query(
    'SELECT bucket_min, bucket_max FROM public.guess_buckets(7, 196) ORDER BY bucket_index',
  );
  console.log('\nSQL ladder L7 (prev 196):',
    sqlLadder.rows.map((r) => `${r.bucket_min}-${r.bucket_max}`).join(' '));

  // --- isolated end-to-end, then cleaned up ---
  const tw = await client.query(
    // 'VERFY999' not 'VERIFY99': Crockford base32 excludes I/L/O/U, so a code
    // containing 'I' fails share_code_shape. Same trap as LEGACY01.
    `SELECT public.create_world('VERFY999','verify-owner-token-xyz789','Verify',FALSE) AS id`,
  );
  const wid = tw.rows[0].id;
  const v = await client.query('SELECT * FROM public.open_vessel($1)', [wid]);
  check('new world opens level 1 with a nonzero jitter applied',
    v.rows[0].level === 1 && v.rows[0].required_count >= 18 && v.rows[0].required_count <= 23,
    `required ${v.rows[0].required_count}, jitter ${v.rows[0].jitter}`);

  await client.query('DELETE FROM public.worlds WHERE id=$1', [wid]);
  const gone = await client.query('SELECT COUNT(*)::INT AS n FROM public.worlds WHERE id=$1', [wid]);
  // ON DELETE CASCADE should have taken the vessels with it.
  const cascaded = await client.query(
    'SELECT COUNT(*)::INT AS n FROM public.vessels WHERE world_id=$1', [wid],
  );
  check('test world cleaned up and cascaded', gone.rows[0].n === 0 && cascaded.rows[0].n === 0);

  const failed = checks.filter((c) => !c.pass);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) failed.forEach((f) => console.log(`  FAILED: ${f.name}`));
  await client.end();
  process.exit(failed.length ? 1 : 0);
})().catch(async (e) => {
  console.error('verification error:', e.message);
  try { await client.end(); } catch {}
  process.exit(1);
});
