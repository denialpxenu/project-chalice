/**
 * Apply a .sql file to Supabase Postgres directly.
 *
 * WHY THIS EXISTS
 * ---------------
 * The service_role JWT is a PostgREST/GoTrue credential — it CANNOT execute DDL:
 *   - POST /rest/v1/rpc/<fn> only calls pre-existing functions
 *   - the Management API (/v1/projects/.../database/query) rejects it
 *     ("JWT failed verification") — that wants a sbp_ personal access token
 * DDL therefore needs a real Postgres connection, i.e. the DB password.
 *
 * Usage:
 *   PGPASSWORD='<db-password>' node scripts/apply_migration.js <file.sql>
 *   PGPASSWORD=... node scripts/apply_migration.js <file.sql> --project <ref>
 *
 * CONNECTION DISCOVERY (learned the hard way)
 * -------------------------------------------
 * 1. `db.<ref>.supabase.co:5432` is AAAA-only on many projects and is simply
 *    unreachable from WSL2's NAT — the TCP connect never completes.
 * 2. The Supavisor pooler host is NOT guessable from the project region. Both an
 *    `aws-0-` and `aws-1-` prefix exist, and the pooler region can differ from
 *    where you think the project lives. Every wrong host still resolves in DNS
 *    and accepts TCP on 5432, then fails auth with
 *    "(ENOTFOUND) tenant/user postgres.<ref> not found" — so DNS/port checks
 *    prove nothing. This project: aws-1-us-east-2, NOT aws-0-us-east-1.
 * So we probe the full prefix x region matrix and use whichever authenticates.
 * A "tenant not found" error means wrong host, not wrong password.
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
  console.error('usage: node apply_migration.js <file.sql> [--project REF]');
  process.exit(2);
}

const REF = (() => {
  const i = process.argv.indexOf('--project');
  if (i > -1 && process.argv[i + 1]) return process.argv[i + 1];
  return process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';
})();

const PASSWORD = process.env.PGPASSWORD;
if (!PASSWORD) {
  console.error('PGPASSWORD is required (Dashboard -> Settings -> Database).');
  process.exit(2);
}

const PREFIXES = ['aws-1', 'aws-0'];
const REGIONS = [
  'us-east-1', 'us-east-2', 'us-west-1', 'us-west-2',
  'eu-central-1', 'eu-west-1', 'eu-west-2',
  'ap-southeast-1', 'ap-southeast-2', 'ap-northeast-1', 'ca-central-1', 'sa-east-1',
];

/** Preferred host first when the caller already knows it. */
function candidates() {
  const out = [];
  const hintRegion = process.env.SUPABASE_REGION;
  const hintPrefix = process.env.SUPABASE_POOLER_PREFIX;
  if (hintRegion && hintPrefix) {
    out.push({
      label: `${hintPrefix}-${hintRegion}:5432 (hint)`,
      host: `${hintPrefix}-${hintRegion}.pooler.supabase.com`,
      port: 5432,
      user: `postgres.${REF}`,
    });
  }
  for (const p of PREFIXES) {
    for (const r of REGIONS) {
      out.push({
        label: `${p}-${r}:5432`,
        host: `${p}-${r}.pooler.supabase.com`,
        port: 5432,
        user: `postgres.${REF}`,
      });
    }
  }
  out.push({
    label: 'direct db.<ref> (IPv6-only on many projects)',
    host: `db.${REF}.supabase.co`,
    port: 5432,
    user: 'postgres',
  });
  return out;
}

function makeClient(c) {
  return new Client({
    host: c.host,
    port: c.port,
    user: c.user,
    password: PASSWORD,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
    statement_timeout: 180000,
  });
}

async function findWorking() {
  for (const c of candidates()) {
    const client = makeClient(c);
    try {
      await client.connect();
      await client.query('select 1');
      await client.end();
      console.log(`connected via ${c.label}`);
      return c;
    } catch (e) {
      const msg = e.message || '';
      // "tenant/user not found" = wrong pooler host. Stay quiet, keep probing.
      if (!/tenant|ENOTFOUND/i.test(msg)) {
        console.log(`  ${c.label} -> ${msg.slice(0, 80)}`);
      }
      try { await client.end(); } catch {}
    }
  }
  return null;
}

async function run() {
  const sql = fs.readFileSync(path.resolve(file), 'utf8');

  const target = await findWorking();
  if (!target) {
    console.error('could not authenticate to any pooler host — check the DB password.');
    process.exit(1);
  }

  const client = makeClient(target);
  await client.connect();
  try {
    // One call: pg sends this as a simple query, so multi-statement files and
    // DO blocks / function bodies apply exactly as written.
    await client.query(sql);
    console.log('migration applied successfully');

    const { rows } = await client.query(
      'SELECT level, marble_count, required_count FROM public.vessels ORDER BY level LIMIT 5',
    );
    console.log('vessels:', JSON.stringify(rows));
  } finally {
    await client.end();
  }
}

run().catch((e) => {
  console.error('migration FAILED:', e.message);
  process.exit(1);
});
