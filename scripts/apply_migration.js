/**
 * Apply a .sql file to Supabase Postgres directly.
 *
 * WHY THIS EXISTS
 * ---------------
 * The service_role JWT is a PostgREST/GoTrue credential — it CANNOT execute DDL:
 *   - POST /rest/v1/rpc/<fn> only calls pre-existing functions
 *   - the Management API (/v1/projects/.../database/query) rejects it
 *     ("JWT failed verification") because that wants a sbp_ personal access token
 * DDL therefore needs a real Postgres connection, which needs the DB password.
 *
 * Usage:
 *   PGPASSWORD='<db-password>' node scripts/apply_migration.js <file.sql> [--project REF]
 *
 * Connection strategy: tries the Supavisor session pooler first (IPv4, works
 * from WSL) and falls back to a direct connection. Direct db.<ref>.supabase.co
 * resolves AAAA-only on many networks, which fails from WSL2's NAT.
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
  console.error('usage: node apply_migration.js <file.sql>');
  process.exit(2);
}

const REF = (() => {
  const i = process.argv.indexOf('--project');
  if (i > -1 && process.argv[i + 1]) return process.argv[i + 1];
  return process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';
})();

const PASSWORD = process.env.PGPASSWORD;
if (!PASSWORD) {
  console.error('PGPASSWORD is required (Supabase dashboard -> Settings -> Database).');
  process.exit(2);
}

const REGION = process.env.SUPABASE_REGION || 'us-east-1';

const candidates = [
  {
    label: 'supavisor session pooler (IPv4)',
    host: `aws-0-${REGION}.pooler.supabase.com`,
    port: 5432,
    user: `postgres.${REF}`,
  },
  {
    label: 'direct',
    host: `db.${REF}.supabase.co`,
    port: 5432,
    user: 'postgres',
  },
];

async function run() {
  const sql = fs.readFileSync(path.resolve(file), 'utf8');
  let lastErr;

  for (const c of candidates) {
    const client = new Client({
      host: c.host,
      port: c.port,
      user: c.user,
      password: PASSWORD,
      database: 'postgres',
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 15000,
      statement_timeout: 120000,
    });
    try {
      process.stdout.write(`connecting via ${c.label} ... `);
      await client.connect();
      console.log('OK');

      // Single call so the file's DO blocks / functions apply as written.
      // pg sends this as a simple query, allowing multiple statements.
      await client.query(sql);
      console.log('migration applied successfully');

      const { rows } = await client.query(
        'SELECT level, marble_count, required_count FROM public.vessels ORDER BY level LIMIT 5',
      );
      console.log('vessels:', JSON.stringify(rows));
      await client.end();
      return;
    } catch (e) {
      console.log('FAILED');
      lastErr = e;
      try { await client.end(); } catch {}
    }
  }

  console.error('all connection attempts failed:', lastErr && lastErr.message);
  process.exit(1);
}

run();
