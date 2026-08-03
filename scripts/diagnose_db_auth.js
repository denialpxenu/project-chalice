/**
 * Diagnose a pooler auth failure precisely instead of guessing.
 *
 * Distinguishes:
 *   - wrong password        -> "password authentication failed"
 *   - wrong host/tenant     -> "Tenant or user not found"
 *   - wrong port for mode   -> connects on 6543 (transaction) but not 5432
 *   - stray whitespace      -> password differs only after trim
 */
const { Client } = (() => { try { return require('pg'); } catch { return require('/tmp/pgrun/node_modules/pg'); } })();

const REF = 'frtedkwjcdmlsukxstrv';
const HOST = 'aws-1-us-east-2.pooler.supabase.com';
const raw = process.env.PGPASSWORD || '';

const variants = [
  ['as given', raw],
  ['trimmed', raw.trim()],
];

const attempts = [];
for (const [plabel, pw] of variants) {
  for (const port of [6543, 5432]) {
    for (const [ulabel, user] of [
      ['pooler user', `postgres.${REF}`],
      ['bare postgres', 'postgres'],
    ]) {
      attempts.push({ plabel, pw, port, ulabel, user });
    }
  }
}

(async () => {
  console.log(`password length: ${raw.length} (trimmed: ${raw.trim().length})`);
  if (raw !== raw.trim()) console.log('  WARNING: password has surrounding whitespace');

  for (const a of attempts) {
    const c = new Client({
      host: HOST,
      port: a.port,
      user: a.user,
      password: a.pw,
      database: 'postgres',
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 8000,
    });
    try {
      await c.connect();
      const r = await c.query('select current_user, version()');
      console.log(`  OK  ${a.port} ${a.ulabel} (${a.plabel}) -> current_user=${r.rows[0].current_user}`);
      await c.end();
      console.log(`\nWORKING: port=${a.port} user=${a.user} password=${a.plabel}`);
      process.exit(0);
    } catch (e) {
      console.log(`  --  ${a.port} ${a.ulabel} (${a.plabel}): ${e.message.slice(0, 70)}`);
      try { await c.end(); } catch {}
    }
  }
  console.log('\nno combination authenticated');
  process.exit(1);
})();
