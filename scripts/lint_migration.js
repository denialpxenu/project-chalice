#!/usr/bin/env node
/**
 * Static review of a migration file for the mistakes THIS SCHEMA has actually
 * made before. Not a parser -- a checklist of scars, so a migration cannot be
 * applied without at least tripping over known traps.
 *
 * Runs with no database, which is the point: it is useful when credentials are
 * unavailable, and as a pre-apply gate in general.
 *
 * Usage: node scripts/lint_migration.js supabase/migrations/0009_skins.sql
 */
const fs = require('fs');

const file = process.argv[2];
if (!file) {
  console.error('usage: node lint_migration.js <file.sql>');
  process.exit(2);
}
const sql = fs.readFileSync(file, 'utf8');
const lines = sql.split('\n');

const problems = [];
const notes = [];
const add = (line, msg) => problems.push(`${file}:${line}: ${msg}`);

/** Strip line comments so comment prose does not trigger checks. */
const codeOnly = lines.map((l) => l.replace(/--.*$/, ''));
const code = codeOnly.join('\n');

// ---------------------------------------------------------------------------
// 1. Balanced dollar-quoting. An unbalanced $$ silently swallows the rest of
//    the file, so the migration "applies" while doing almost nothing.
// ---------------------------------------------------------------------------
const dollarCount = (code.match(/\$\$/g) || []).length;
if (dollarCount % 2 !== 0) {
  add(0, `odd number of $$ delimiters (${dollarCount}) — a function body is unterminated`);
}

// ---------------------------------------------------------------------------
// 2. pgcrypto in a pinned search_path. digest()/gen_random_bytes() live in the
//    `extensions` schema on Supabase. `SET search_path = public` alone makes
//    them unresolvable AT RUNTIME, not at migration time. Bit us in 0008.
// ---------------------------------------------------------------------------
const PGCRYPTO_FNS = /\b(digest|gen_random_bytes|crypt|hmac|encrypt|decrypt)\s*\(/;
// Split into function definitions to check each one's search_path.
const fnBlocks = [];
{
  const re = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w.]+)/gi;
  let m;
  const starts = [];
  while ((m = re.exec(code)) !== null) starts.push({ idx: m.index, name: m[1] });
  for (let i = 0; i < starts.length; i += 1) {
    const from = starts[i].idx;
    const to = i + 1 < starts.length ? starts[i + 1].idx : code.length;
    fnBlocks.push({
      name: starts[i].name,
      body: code.slice(from, to),
      line: code.slice(0, from).split('\n').length,
    });
  }
}

for (const fn of fnBlocks) {
  if (!PGCRYPTO_FNS.test(fn.body)) continue;
  const sp = fn.body.match(/SET\s+search_path\s*=\s*([^\n;]+)/i);
  if (!sp) {
    add(fn.line, `${fn.name}() uses pgcrypto but sets no search_path`);
  } else if (!/extensions/i.test(sp[1])) {
    add(
      fn.line,
      `${fn.name}() calls pgcrypto (digest/gen_random_bytes) but search_path is "${sp[1].trim()}" — needs \`, extensions\` or it fails at RUNTIME`,
    );
  }
}

// ---------------------------------------------------------------------------
// 3. SECURITY DEFINER functions must pin search_path at all (mutable
//    search_path in a DEFINER function is a privilege-escalation vector).
// ---------------------------------------------------------------------------
for (const fn of fnBlocks) {
  if (!/SECURITY\s+DEFINER/i.test(fn.body)) continue;
  if (!/SET\s+search_path\s*=/i.test(fn.body)) {
    add(fn.line, `${fn.name}() is SECURITY DEFINER with no pinned search_path`);
  }
}

// ---------------------------------------------------------------------------
// 4. RETURNS TABLE OUT params must not collide with real column names. A param
//    named after a column stays in scope for the whole body and raises 42702.
//    This schema uses an out_ prefix precisely because it has been bitten.
// ---------------------------------------------------------------------------
for (const fn of fnBlocks) {
  const rt = fn.body.match(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/i);
  if (!rt) continue;
  const params = rt[1]
    .split(',')
    .map((p) => p.trim().split(/\s+/)[0])
    .filter(Boolean);
  for (const p of params) {
    if (!/^out_/i.test(p)) {
      add(fn.line, `${fn.name}() RETURNS TABLE param "${p}" lacks an out_ prefix (42702 risk)`);
    }
  }
}

// ---------------------------------------------------------------------------
// 5. REVOKE ... FROM anon/authenticated without also revoking FROM PUBLIC is a
//    NO-OP against the implicit PUBLIC grant. This is exactly why 0004 exists.
// ---------------------------------------------------------------------------
{
  const revokedFromPublic = new Set();
  const reP = /REVOKE\s+[\s\S]*?ON\s+FUNCTION\s+([\w.]+)\s*\([^)]*\)\s*FROM\s+PUBLIC/gi;
  let m;
  while ((m = reP.exec(code)) !== null) revokedFromPublic.add(m[1].toLowerCase());

  const reA = /REVOKE\s+[\s\S]*?ON\s+FUNCTION\s+([\w.]+)\s*\([^)]*\)\s*FROM\s+(anon|authenticated)/gi;
  while ((m = reA.exec(code)) !== null) {
    if (!revokedFromPublic.has(m[1].toLowerCase())) {
      const line = code.slice(0, m.index).split('\n').length;
      add(
        line,
        `REVOKE on ${m[1]} targets ${m[2]} but never PUBLIC — the implicit PUBLIC grant makes this a no-op`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 6. A revoke-from-PUBLIC strips service_role too, so any function revoked from
//    PUBLIC that is meant to be callable must be re-granted.
// ---------------------------------------------------------------------------
{
  const reP = /REVOKE\s+ALL\s+ON\s+FUNCTION\s+([\w.]+)\s*\([^)]*\)\s*FROM\s+PUBLIC/gi;
  let m;
  while ((m = reP.exec(code)) !== null) {
    const name = m[1];
    const granted = new RegExp(
      `GRANT\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+${name.replace('.', '\\.')}\\s*\\(`,
      'i',
    ).test(code);
    if (!granted) {
      const line = code.slice(0, m.index).split('\n').length;
      notes.push(
        `${file}:${line}: ${name} is revoked from PUBLIC and never re-granted — intentional only if nothing should call it`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 7. Tables with RLS enabled should also have client write grants revoked.
//    Supabase's default GRANT ALL leaves RLS as the single point of failure
//    (the 0007 finding).
// ---------------------------------------------------------------------------
{
  const rls = [];
  const re = /ALTER\s+TABLE\s+([\w.]+)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/gi;
  let m;
  while ((m = re.exec(code)) !== null) rls.push(m[1]);
  for (const t of rls) {
    const bare = t.replace(/^public\./, '');
    const revoked = new RegExp(
      `REVOKE[\\s\\S]{0,80}ON\\s+(public\\.)?${bare}\\s+FROM[^;]*(anon|authenticated)`,
      'i',
    ).test(code);
    if (!revoked) {
      notes.push(
        `${file}: ${t} has RLS enabled but no REVOKE of write grants from anon/authenticated (RLS becomes the only guard)`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 8. ON CONFLICT DO UPDATE must use the BARE table name on the SET right-hand
//    side. `SET x = public.tbl.x + 1` is a syntax error.
// ---------------------------------------------------------------------------
{
  const re = /ON\s+CONFLICT[\s\S]{0,200}?DO\s+UPDATE[\s\S]{0,400}?(?=;)/gi;
  let m;
  while ((m = re.exec(code)) !== null) {
    if (/SET[\s\S]*?\bpublic\.\w+\.\w+/i.test(m[0])) {
      const line = code.slice(0, m.index).split('\n').length;
      add(line, 'ON CONFLICT DO UPDATE references public.<table>.<col> — must use the bare table name');
    }
  }
}

// ---------------------------------------------------------------------------
// 9. Idempotency. A migration should be safely re-runnable.
// ---------------------------------------------------------------------------
{
  const re = /CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)([\w.]+)/gi;
  let m;
  while ((m = re.exec(code)) !== null) {
    const line = code.slice(0, m.index).split('\n').length;
    add(line, `CREATE TABLE ${m[1]} without IF NOT EXISTS — not re-runnable`);
  }
  const reI = /CREATE\s+INDEX\s+(?!IF\s+NOT\s+EXISTS)([\w.]+)/gi;
  while ((m = reI.exec(code)) !== null) {
    const line = code.slice(0, m.index).split('\n').length;
    add(line, `CREATE INDEX ${m[1]} without IF NOT EXISTS — not re-runnable`);
  }
  // CREATE POLICY has no IF NOT EXISTS; it needs a preceding DROP POLICY.
  const rePol = /CREATE\s+POLICY\s+"([^"]+)"\s+ON\s+([\w.]+)/gi;
  while ((m = rePol.exec(code)) !== null) {
    const dropped = new RegExp(
      `DROP\\s+POLICY\\s+IF\\s+EXISTS\\s+"${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`,
      'i',
    ).test(code);
    if (!dropped) {
      const line = code.slice(0, m.index).split('\n').length;
      add(line, `CREATE POLICY "${m[1]}" has no matching DROP POLICY IF EXISTS — not re-runnable`);
    }
  }
}

// ---------------------------------------------------------------------------
// 10. CREATE TYPE has no IF NOT EXISTS; it needs the duplicate_object guard.
// ---------------------------------------------------------------------------
{
  const re = /CREATE\s+TYPE\s+([\w.]+)/gi;
  let m;
  while ((m = re.exec(code)) !== null) {
    const around = code.slice(Math.max(0, m.index - 400), m.index + 400);
    if (!/duplicate_object/i.test(around)) {
      const line = code.slice(0, m.index).split('\n').length;
      add(line, `CREATE TYPE ${m[1]} without a duplicate_object guard — not re-runnable`);
    }
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
console.log(`checked ${file} (${lines.length} lines, ${fnBlocks.length} functions)`);
for (const n of notes) console.log(`  NOTE  ${n}`);
if (problems.length === 0) {
  console.log(`  no known-trap violations found`);
  process.exit(0);
}
for (const p of problems) console.log(`  FAIL  ${p}`);
console.log(`\n${problems.length} problem(s)`);
process.exit(1);
