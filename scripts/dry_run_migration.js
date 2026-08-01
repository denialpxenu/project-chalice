/**
 * Dry-run a migration inside a transaction that is ALWAYS rolled back, then
 * exercise the resulting schema with a functional smoke test.
 *
 * WHY
 * ---
 * 0003 rewrites contribute_marble() -- the function that caused the 42702
 * incident -- and mutates the LIVE vessel table (drops a unique constraint,
 * backfills world_id). There is no local Postgres and no Docker in this
 * environment, so the only realistic validation target is the live database.
 *
 * Postgres DDL is transactional, so the whole thing can be applied, tested, and
 * rolled back with nothing persisted. Two important limits of that:
 *
 *   - CREATE EXTENSION is transactional too, so the pgcrypto line rolls back
 *     with everything else. Fine, since it is IF NOT EXISTS.
 *   - ALTER PUBLICATION is NOT transactional in all cases. The migration wraps
 *     those in exception-swallowing DO blocks, so a failure there is tolerated.
 *
 * The smoke test matters more than the DDL succeeding. "Migration applied" only
 * proves it parses; it says nothing about whether contribute_marble() still
 * works, whether settlement pays the right number of tokens, or whether the
 * legacy vessel survived. Each of those is asserted below.
 *
 * Usage: PGPASSWORD='<db-pw>' node scripts/dry_run_migration.js <file.sql>
 */

const fs = require('fs');
const path = require('path');

let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = require('/tmp/pgrun/node_modules/pg'));
}

const file = process.argv[2];
if (!file) {
  console.error('usage: node dry_run_migration.js <file.sql>');
  process.exit(2);
}

const REF = process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';
const PASSWORD = process.env.PGPASSWORD;
if (!PASSWORD) {
  console.error('PGPASSWORD required');
  process.exit(2);
}

const HOST = process.env.SUPABASE_POOLER_HOST || 'aws-1-us-east-2.pooler.supabase.com';

const client = new Client({
  host: HOST,
  port: 5432,
  user: `postgres.${REF}`,
  password: PASSWORD,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
  statement_timeout: 180000,
});

const checks = [];
const check = (name, pass, detail) => {
  checks.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
};

async function main() {
  const sql = fs.readFileSync(path.resolve(file), 'utf8');
  await client.connect();
  console.log(`connected to ${HOST}\n`);

  // Snapshot the live state so we can prove the backfill preserved it.
  const before = await client.query(
    'SELECT level, marble_count, required_count FROM public.vessels ORDER BY level',
  );
  console.log('live vessels before:', JSON.stringify(before.rows), '\n');

  await client.query('BEGIN');
  let ddlOk = false;
  try {
    await client.query(sql);
    ddlOk = true;
    check('DDL applies without error', true);
  } catch (e) {
    check('DDL applies without error', false, `${e.code || ''} ${e.message}`);
  }

  if (ddlOk) {
    try {
      // --- structural assertions ---
      const cons = await client.query(`
        SELECT conname FROM pg_constraint
         WHERE conrelid = 'public.vessels'::regclass AND contype = 'u'`);
      const names = cons.rows.map((r) => r.conname);
      check(
        'vessels uniqueness moved to (world_id, level)',
        names.includes('vessels_world_level_key') && !names.includes('vessels_level_key'),
        names.join(',') || 'none',
      );

      const backfill = await client.query(
        'SELECT COUNT(*)::INT AS n FROM public.vessels WHERE world_id IS NULL',
      );
      check('every pre-existing vessel got a world_id', backfill.rows[0].n === 0);

      const after = await client.query(
        'SELECT level, marble_count, required_count FROM public.vessels ORDER BY level',
      );
      const preserved = before.rows.every((b) =>
        after.rows.some(
          (a) =>
            a.level === b.level &&
            a.marble_count === b.marble_count &&
            a.required_count === b.required_count,
        ),
      );
      // The live vessel and its progress must NOT be disturbed by the migration.
      check('live vessel rows preserved unchanged', preserved);

      // --- bucket ladder: partition with no gaps or overlaps ---
      const ladder = await client.query(
        'SELECT * FROM public.guess_buckets(7, 196) ORDER BY bucket_index',
      );
      let contiguous = ladder.rows.length === 7;
      for (let i = 1; i < ladder.rows.length; i += 1) {
        if (ladder.rows[i].bucket_min !== ladder.rows[i - 1].bucket_max + 1) contiguous = false;
        if (ladder.rows[i].bucket_max < ladder.rows[i].bucket_min) contiguous = false;
      }
      check(
        'guess_buckets returns 7 contiguous non-overlapping buckets',
        contiguous,
        ladder.rows.map((r) => `${r.bucket_min}-${r.bucket_max}`).join(' '),
      );

      // --- jitter stays inside the physical bound ---
      const jit = await client.query(
        'SELECT MIN(j) AS lo, MAX(j) AS hi FROM (SELECT public.new_jitter() AS j FROM generate_series(1,500)) s',
      );
      const lo = Number(jit.rows[0].lo);
      const hi = Number(jit.rows[0].hi);
      check(
        'new_jitter() stays within +/-0.12 over 500 samples',
        lo >= -0.12 && hi <= 0.12,
        `range ${lo}..${hi}`,
      );
      // If the sampled range is tiny the jitter would not actually obscure the
      // target, which is the entire point of it existing.
      check('jitter actually varies', hi - lo > 0.1, `spread ${(hi - lo).toFixed(3)}`);

      // --- reward table matches REWARD_BY_DISTANCE in guessing.ts ---
      const rew = await client.query(
        'SELECT array_agg(public.reward_for_distance(d) ORDER BY d) AS r FROM generate_series(0,5) d',
      );
      check(
        'reward_for_distance matches [50,20,8,3,0,0]',
        JSON.stringify(rew.rows[0].r) === JSON.stringify([50, 20, 8, 3, 0, 0]),
        JSON.stringify(rew.rows[0].r),
      );

      // --- functional: a whole isolated world, created and filled ---
      const w = await client.query(
        `SELECT public.create_world('TESTAA01', 'dryrun-owner-token-abcdef123456', 'Dry Run', FALSE) AS id`,
      );
      const worldId = w.rows[0].id;
      check('create_world() returns an id and opens level 1', worldId != null, `world ${worldId}`);

      const hashed = await client.query(
        'SELECT owner_token_hash FROM public.worlds WHERE id = $1',
        [worldId],
      );
      const h = hashed.rows[0].owner_token_hash;
      check(
        'owner token stored hashed, not plaintext',
        typeof h === 'string' && h.length === 64 && !h.includes('dryrun'),
        h ? `${h.slice(0, 16)}...` : 'null',
      );

      const joined = await client.query(`SELECT public.join_world('testaa01') AS id`);
      check(
        'join_world() is case-insensitive and resolves to the same world',
        String(joined.rows[0].id) === String(worldId),
      );

      const v1 = await client.query('SELECT * FROM public.open_vessel($1)', [worldId]);
      const req1 = v1.rows[0].required_count;
      const jitter1 = Number(v1.rows[0].jitter);
      const nominal1 = (
        await client.query('SELECT public.required_for_level(1) AS n')
      ).rows[0].n;
      check(
        'required_count reflects the stored jitter',
        req1 === Math.max(1, Math.round(nominal1 * (1 + jitter1))),
        `nominal ${nominal1}, jitter ${jitter1}, stored ${req1}`,
      );

      // Fill level 1 to force completion + next-level opening.
      let done = false;
      let vesselId1 = v1.rows[0].id;
      for (let i = 0; i < 40 && !done; i += 1) {
        const c = await client.query(
          'SELECT * FROM public.contribute_marble(50, $1)',
          [worldId],
        );
        done = c.rows[0].out_completed;
      }
      check('contribute_marble() completes a level', done);

      const v2 = await client.query('SELECT * FROM public.open_vessel($1)', [worldId]);
      check(
        'completing level 1 opens level 2 in the same world',
        v2.rows[0].level === 2,
        `level ${v2.rows[0].level}`,
      );

      const opts = await client.query('SELECT * FROM public.guess_options($1)', [worldId]);
      check(
        'guess_options() offers 7 buckets at level 2',
        opts.rows.length === 7 && opts.rows.every((r) => r.out_level === 2),
        `${opts.rows.length} rows`,
      );

      const reveal = await client.query('SELECT * FROM public.guess_result($1)', [vesselId1]);
      check(
        'guess_result() reveals the actual count for a COMPLETED vessel',
        reveal.rows[0].out_revealed === true && reveal.rows[0].out_actual === req1,
        `revealed=${reveal.rows[0].out_revealed} actual=${reveal.rows[0].out_actual}`,
      );

      const hidden = await client.query('SELECT * FROM public.guess_result($1)', [
        v2.rows[0].id,
      ]);
      // Leaking required_count before completion would hand over the answer.
      check(
        'guess_result() withholds the answer for an OPEN vessel',
        hidden.rows[0].out_revealed === false && hidden.rows[0].out_actual === null,
      );

      // --- settlement pays the right amount, exactly once ---
      const u = await client.query(
        `SELECT id FROM auth.users ORDER BY created_at DESC LIMIT 1`,
      );
      if (u.rows.length) {
        const uid = u.rows[0].id;
        const lvl2 = v2.rows[0];
        const prevReq = req1;
        const actualIdx = (
          await client.query('SELECT public.bucket_index_for($1,$2,$3) AS i', [
            2,
            prevReq,
            lvl2.required_count,
          ])
        ).rows[0].i;

        await client.query(
          'INSERT INTO public.guesses (vessel_id, user_id, bucket_index) VALUES ($1,$2,$3)',
          [lvl2.id, uid, actualIdx],
        );
        await client.query('SELECT public.settle_guesses($1)', [lvl2.id]);

        const paid = await client.query(
          'SELECT awarded FROM public.guesses WHERE vessel_id=$1 AND user_id=$2',
          [lvl2.id, uid],
        );
        check(
          'settle_guesses() pays 50 for an exact-bucket guess',
          paid.rows[0].awarded === 50,
          `awarded ${paid.rows[0].awarded}`,
        );

        const bal1 = await client.query(
          'SELECT balance FROM public.player_tokens WHERE user_id=$1',
          [uid],
        );
        // Idempotency: re-running settlement must not double-credit.
        await client.query('SELECT public.settle_guesses($1)', [lvl2.id]);
        const bal2 = await client.query(
          'SELECT balance FROM public.player_tokens WHERE user_id=$1',
          [uid],
        );
        check(
          'settle_guesses() is idempotent (no double payout)',
          bal1.rows[0].balance === bal2.rows[0].balance,
          `${bal1.rows[0].balance} -> ${bal2.rows[0].balance}`,
        );

        const dup = await client.query(
          `INSERT INTO public.guesses (vessel_id, user_id, bucket_index)
           VALUES ($1,$2,$3) ON CONFLICT (vessel_id, user_id) DO NOTHING
           RETURNING id`,
          [lvl2.id, uid, 0],
        );
        check('a second guess on the same vessel is rejected', dup.rows.length === 0);
      } else {
        check('settlement test skipped (no auth.users row)', true);
      }

      // --- backward compatibility for clients still on the old signature ---
      const legacy = await client.query('SELECT * FROM public.current_vessel()');
      check(
        'current_vessel() with no args still resolves (old clients keep working)',
        legacy.rows.length === 1 && legacy.rows[0].level != null,
        `level ${legacy.rows[0] && legacy.rows[0].level}`,
      );

      const cw = await client.query(
        `SELECT p.proname, COUNT(*)::INT AS n
           FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public'
            AND p.proname IN ('contribute_marble','current_vessel','open_vessel',
                              'submit_guess','guess_options','guess_result')
          GROUP BY p.proname HAVING COUNT(*) > 1`,
      );
      // Duplicate overloads make a no-arg or single-arg PostgREST call ambiguous
      // (42725), which breaks EVERY client rather than just old ones. Adding a
      // DEFAULT to an existing function creates a second overload unless the old
      // signature is explicitly dropped first.
      check(
        'no function has duplicate overloads',
        cw.rows.length === 0,
        cw.rows.map((r) => `${r.proname} x${r.n}`).join(', ') || 'all unique',
      );
    } catch (e) {
      check('smoke test completed', false, `${e.code || ''} ${e.message}`);
    }
  }

  await client.query('ROLLBACK');
  console.log('\nROLLED BACK -- nothing persisted.');

  const failed = checks.filter((c) => !c.pass);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) {
    console.log('failures:');
    failed.forEach((f) => console.log(`  - ${f.name}: ${f.detail || ''}`));
  }
  await client.end();
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (e) => {
  console.error('harness error:', e.message);
  try {
    await client.query('ROLLBACK');
    await client.end();
  } catch {}
  process.exit(1);
});
