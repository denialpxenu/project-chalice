/**
 * MERGE ORPHANED WALLETS into the device's current user.
 *
 * DRY RUN BY DEFAULT. Pass --commit to write. This touches a financial record, so
 * the safe mode is the default one and the destructive mode must be typed out.
 *
 *   node scripts/merge_orphan_wallets.js --into <uuid>            # preview
 *   node scripts/merge_orphan_wallets.js --into <uuid> --commit   # apply
 *
 * The target MUST be passed explicitly and must be a real auth.users row. It is
 * not inferred: the only place the device's identity is observable is the
 * AUTHIDENTITY log line on the device itself, and guessing "the most recent user"
 * would silently merge into whichever session happened to be created last --
 * which during the churn bug was frequently NOT the one still installed.
 *
 * Safety properties:
 *   - single transaction; either every wallet moves or none does
 *   - the target's own balance is preserved and added to, never overwritten
 *   - source wallets are zeroed, not deleted, so the merge is auditable
 *   - refuses to run if the target is not an existing user
 */
let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = require('/tmp/pgrun/node_modules/pg'));
}

const argv = process.argv.slice(2);
const COMMIT = argv.includes('--commit');
const intoAt = argv.indexOf('--into');
const TARGET = intoAt >= 0 ? argv[intoAt + 1] : null;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (!TARGET || !UUID_RE.test(TARGET)) {
  console.error(
    'usage: node scripts/merge_orphan_wallets.js --into <full-user-uuid> [--commit]\n' +
      '  The uuid comes from the AUTHIDENTITY line on the device (it is fingerprinted\n' +
      '  to 8 chars there; get the full id from auth.users or the app logs).',
  );
  process.exit(2);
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

  const exists = await c.query('SELECT 1 FROM auth.users WHERE id = $1', [TARGET]);
  if (exists.rowCount === 0) {
    throw new Error(
      `target ${TARGET} is not an existing auth.users row — refusing to create a wallet for a nonexistent user`,
    );
  }

  const src = await c.query(
    `SELECT user_id::text, balance FROM public.player_tokens
      WHERE balance > 0 AND user_id <> $1 ORDER BY balance DESC`,
    [TARGET],
  );
  const moving = src.rows.reduce((s, r) => s + Number(r.balance), 0);

  const cur = await c.query(
    'SELECT balance FROM public.player_tokens WHERE user_id = $1',
    [TARGET],
  );
  const before = cur.rowCount ? Number(cur.rows[0].balance) : 0;

  console.log(`mode        : ${COMMIT ? 'COMMIT' : 'DRY RUN'}`);
  console.log(`target      : ${TARGET.slice(0, 8)} (balance ${before})`);
  console.log(`source rows : ${src.rowCount}`);
  for (const r of src.rows) console.log(`  - ${r.user_id.slice(0, 8)}  ${r.balance}`);
  console.log(`moving      : ${moving} tokens`);
  console.log(`after       : ${before + moving} tokens`);

  if (!COMMIT) {
    console.log('\nDRY RUN — nothing written. Re-run with --commit to apply.');
    await c.end();
    return;
  }

  await c.query('BEGIN');
  try {
    // Upsert the target, ADDING to any existing balance.
    await c.query(
      `INSERT INTO public.player_tokens (user_id, balance, earned_total, purchased_total)
       VALUES ($1, $2, $2, 0)
       ON CONFLICT (user_id) DO UPDATE
         SET balance = public.player_tokens.balance + EXCLUDED.balance,
             earned_total = public.player_tokens.earned_total + EXCLUDED.earned_total,
             updated_at = now()`,
      [TARGET, moving],
    );
    // Zero the sources rather than deleting: keeps the merge auditable.
    await c.query(
      `UPDATE public.player_tokens SET balance = 0, updated_at = now()
        WHERE balance > 0 AND user_id <> $1`,
      [TARGET],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }

  const after = await c.query(
    'SELECT balance FROM public.player_tokens WHERE user_id = $1',
    [TARGET],
  );
  console.log(`\nCOMMITTED. target balance is now ${after.rows[0].balance}`);

  await c.end();
})().catch((e) => {
  console.error('FATAL', e.message);
  process.exit(1);
});
