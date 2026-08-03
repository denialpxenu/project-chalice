#!/usr/bin/env node
/**
 * Apply a .sql migration via the Supabase MANAGEMENT API.
 *
 * WHY THIS EXISTS ALONGSIDE apply_migration.js
 * --------------------------------------------
 * apply_migration.js needs the DB password and a reachable pooler. This one
 * needs only an `sbp_` personal access token, which is also what deploying Edge
 * Functions requires -- so a single credential covers both, and a rotated DB
 * password no longer blocks DDL.
 *
 * The endpoint POST /v1/projects/<ref>/database/query runs as `postgres`, so it
 * CAN execute DDL. (The service_role JWT cannot -- it only reaches PostgREST.)
 *
 * ATOMICITY
 * ---------
 * The endpoint does not wrap the body in a transaction, and a half-applied
 * migration is far worse than a failed one. So the SQL is wrapped in
 * BEGIN/COMMIT here unless --no-transaction is passed.
 *
 * CAVEAT: statements that cannot run inside a transaction block (CREATE INDEX
 * CONCURRENTLY, ALTER TYPE ... ADD VALUE on older PG) require
 * --no-transaction, and are then NOT atomic. Prefer non-concurrent indexes in
 * migrations so this stays unnecessary.
 *
 * Usage:
 *   SUPABASE_ACCESS_TOKEN=sbp_... node scripts/apply_migration_api.js <file.sql>
 *   ... node scripts/apply_migration_api.js <file.sql> --no-transaction
 *   ... node scripts/apply_migration_api.js --query "select 1"
 */

const fs = require('fs');
const path = require('path');

const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!TOKEN) {
  console.error('SUPABASE_ACCESS_TOKEN required (sbp_... from Dashboard -> Account -> Access Tokens)');
  process.exit(2);
}
if (!/^sbp_/.test(TOKEN)) {
  // A service_role JWT here yields a confusing 401; say so up front.
  console.error('SUPABASE_ACCESS_TOKEN must be an sbp_ personal access token.');
  console.error('A service_role key (JWT or sb_secret_) is REJECTED by the Management API.');
  process.exit(2);
}

const REF = (() => {
  const i = process.argv.indexOf('--project');
  if (i > -1 && process.argv[i + 1]) return process.argv[i + 1];
  return process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';
})();

const noTx = process.argv.includes('--no-transaction');

const inlineAt = process.argv.indexOf('--query');
let sql;
let label;
if (inlineAt > -1) {
  sql = process.argv[inlineAt + 1];
  label = '<inline query>';
  if (!sql) {
    console.error('--query needs an argument');
    process.exit(2);
  }
} else {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) {
    console.error('usage: node apply_migration_api.js <file.sql> [--no-transaction]');
    process.exit(2);
  }
  label = file;
  sql = fs.readFileSync(path.resolve(file), 'utf8');
}

const body = inlineAt > -1 || noTx ? sql : `BEGIN;\n${sql}\nCOMMIT;`;

const run = async () => {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${REF}/database/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: body }),
    },
  );

  const text = await res.text();
  if (!res.ok) {
    console.error(`FAILED (${res.status}): ${text.slice(0, 1500)}`);
    if (!noTx) {
      // The BEGIN/COMMIT wrapper means nothing was committed.
      console.error('\nWrapped in a transaction, so NOTHING was applied.');
    }
    process.exit(1);
  }

  console.log(`applied ${label} via Management API`);
  // Result rows are usually [] for DDL; print anything informative.
  try {
    const rows = JSON.parse(text);
    if (Array.isArray(rows) && rows.length) {
      console.log(JSON.stringify(rows).slice(0, 800));
    }
  } catch {
    if (text.trim()) console.log(text.slice(0, 400));
  }
};

run().catch((e) => {
  console.error('request failed:', e.message);
  process.exit(1);
});
