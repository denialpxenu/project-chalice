/**
 * Dry-run + functional smoke test for 0005, inside a transaction that is always
 * rolled back. Same rationale as scripts/dry_run_migration.js: no local Postgres
 * or Docker here, and Postgres DDL is transactional.
 *
 * Usage: PGPASSWORD='<pw>' node scripts/dry_run_0005.js
 */

let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = require('/tmp/pgrun/node_modules/pg'));
}

const fs = require('fs');
const path = require('path');

const client = new Client({
  host: 'aws-1-us-east-2.pooler.supabase.com',
  port: 5432,
  user: 'postgres.frtedkwjcdmlsukxstrv',
  password: process.env.PGPASSWORD,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
  statement_timeout: 120000,
});

const checks = [];
const check = (name, pass, detail) => {
  checks.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
};

(async () => {
  const sql = fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'migrations', '0005_roster_names_visibility.sql'),
    'utf8',
  );

  await client.connect();
  await client.query('BEGIN');

  let ok = false;
  try {
    await client.query(sql);
    ok = true;
    check('DDL applies without error', true);
  } catch (e) {
    check('DDL applies without error', false, `${e.code || ''} ${e.message}`);
  }

  if (ok) {
    try {
      // my_contribution must now REQUIRE a world id. The old 1-arg form summed
      // across every world at that level.
      const overloads = await client.query(`
        SELECT pg_get_function_identity_arguments(p.oid) AS args
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname='public' AND p.proname='my_contribution'`);
      check(
        'my_contribution has exactly one signature, taking a world id',
        overloads.rows.length === 1 && /bigint/i.test(overloads.rows[0].args),
        overloads.rows.map((r) => r.args).join(' | '),
      );

      // Deterministic fallback name: every viewer must see the same label.
      const uid = '4f2a1234-0000-0000-0000-000000000000';
      const n1 = await client.query('SELECT public.display_name_for($1) AS n', [uid]);
      const n2 = await client.query('SELECT public.display_name_for($1) AS n', [uid]);
      check(
        'display_name_for is deterministic and derived from the uuid',
        n1.rows[0].n === n2.rows[0].n && n1.rows[0].n === 'Player 4F2A',
        n1.rows[0].n,
      );

      // --- build an isolated world and exercise the roster ---
      const w = await client.query(
        `SELECT public.create_world('DRY00005','dryrun-owner-token-abcdef123456','Dry 0005',FALSE) AS id`,
      );
      const wid = w.rows[0].id;

      const users = await client.query(
        'SELECT id FROM auth.users ORDER BY created_at DESC LIMIT 2',
      );

      if (users.rows.length >= 1) {
        const v = await client.query('SELECT * FROM public.open_vessel($1)', [wid]);
        const vid = v.rows[0].id;

        // Two separate contributions from the same user must AGGREGATE to one row.
        await client.query(
          'INSERT INTO public.contributions (vessel_id, user_id, amount) VALUES ($1,$2,5),($1,$2,7)',
          [vid, users.rows[0].id],
        );
        // A NULL-user contribution must be excluded, not shown as a mystery player.
        await client.query(
          'INSERT INTO public.contributions (vessel_id, user_id, amount) VALUES ($1,NULL,3)',
          [vid],
        );

        const roster = await client.query(
          'SELECT * FROM public.vessel_contributors($1)',
          [wid],
        );
        check(
          'vessel_contributors aggregates per user (2 rows -> 1)',
          roster.rows.length === 1 && roster.rows[0].out_amount === 12,
          `${roster.rows.length} rows, amount ${roster.rows[0] && roster.rows[0].out_amount}`,
        );
        check(
          'vessel_contributors excludes NULL-user contributions',
          roster.rows.every((r) => r.out_display_name != null),
        );

        if (users.rows.length >= 2) {
          await client.query(
            'INSERT INTO public.contributions (vessel_id, user_id, amount) VALUES ($1,$2,50)',
            [vid, users.rows[1].id],
          );
          const sorted = await client.query(
            'SELECT * FROM public.vessel_contributors($1)',
            [wid],
          );
          check(
            'roster is ordered by contribution descending',
            sorted.rows.length === 2 && sorted.rows[0].out_amount === 50,
            sorted.rows.map((r) => r.out_amount).join(','),
          );
        }

        const info = await client.query('SELECT * FROM public.world_info($1)', [wid]);
        const i = info.rows[0];
        check(
          'world_info returns code, visibility, level and contributor count',
          i.out_share_code === 'DRY00005' &&
            i.out_is_public === false &&
            i.out_level === 1 &&
            i.out_contributors >= 1,
          `code ${i.out_share_code} public ${i.out_is_public} level ${i.out_level} contributors ${i.out_contributors}`,
        );
      } else {
        check('roster tests skipped (no auth.users)', true);
      }

      // --- visibility toggle is owner-only ---
      const wrong = await client.query(
        'SELECT public.set_world_visibility($1,$2,TRUE) AS ok',
        [wid, 'wrong-token-that-is-long-enough'],
      );
      check('set_world_visibility REJECTS a wrong owner token', wrong.rows[0].ok === false);

      const short = await client.query(
        'SELECT public.set_world_visibility($1,$2,TRUE) AS ok',
        [wid, 'short'],
      );
      check('set_world_visibility rejects a too-short token', short.rows[0].ok === false);

      const right = await client.query(
        'SELECT public.set_world_visibility($1,$2,TRUE) AS ok',
        [wid, 'dryrun-owner-token-abcdef123456'],
      );
      check('set_world_visibility ACCEPTS the correct owner token', right.rows[0].ok === true);

      const nowPublic = await client.query(
        'SELECT is_public FROM public.worlds WHERE id=$1',
        [wid],
      );
      check('visibility actually changed', nowPublic.rows[0].is_public === true);

      const listed = await client.query('SELECT * FROM public.public_worlds(50)');
      check(
        'a newly published world appears in public_worlds',
        listed.rows.some((r) => r.out_share_code === 'DRY00005'),
      );

      // Flip back to private and confirm it leaves the list.
      await client.query('SELECT public.set_world_visibility($1,$2,FALSE)', [
        wid,
        'dryrun-owner-token-abcdef123456',
      ]);
      const delisted = await client.query('SELECT * FROM public.public_worlds(50)');
      check(
        'un-publishing removes it from public_worlds',
        !delisted.rows.some((r) => r.out_share_code === 'DRY00005'),
      );

      const rename = await client.query(
        'SELECT public.set_world_name($1,$2,$3) AS ok',
        [wid, 'dryrun-owner-token-abcdef123456', '  Renamed Vessel  '],
      );
      const named = await client.query(
        'SELECT display_name FROM public.worlds WHERE id=$1',
        [wid],
      );
      check(
        'set_world_name trims and stores the name',
        rename.rows[0].ok === true && named.rows[0].display_name === 'Renamed Vessel',
        JSON.stringify(named.rows[0].display_name),
      );

      const renameWrong = await client.query(
        'SELECT public.set_world_name($1,$2,$3) AS ok',
        [wid, 'not-the-owner-token-at-all', 'Hijacked'],
      );
      check('set_world_name rejects a wrong token', renameWrong.rows[0].ok === false);

      // Whitespace-only display name must clear, not store blank.
      const blankCheck = await client.query(`
        SELECT COUNT(*)::INT AS n FROM pg_constraint
         WHERE conrelid='public.player_profiles'::regclass AND conname='display_name_shape'`);
      check('player_profiles has a name-shape CHECK', blankCheck.rows[0].n === 1);
    } catch (e) {
      check('smoke test completed', false, `${e.code || ''} ${e.message}`);
    }
  }

  await client.query('ROLLBACK');
  console.log('\nROLLED BACK -- nothing persisted.');

  const failed = checks.filter((c) => !c.pass);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) failed.forEach((f) => console.log(`  FAILED: ${f.name}: ${f.detail || ''}`));
  await client.end();
  process.exit(failed.length ? 1 : 0);
})().catch(async (e) => {
  console.error('harness error:', e.message);
  try {
    await client.query('ROLLBACK');
    await client.end();
  } catch {}
  process.exit(1);
});
