/**
 * Find a pooler host + user combination that actually AUTHENTICATES.
 *
 * Wrong pooler hosts still resolve in DNS and accept TCP on 5432, then fail with
 * "tenant/user not found" -- so connectivity checks prove nothing. Only a
 * successful `select 1` counts.
 *
 * Distinguishing the two failure modes matters:
 *   - "Tenant or user not found"       -> wrong HOST, keep probing
 *   - "password authentication failed" -> right host, wrong PASSWORD/USER format
 */

let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = require('/tmp/pgrun/node_modules/pg'));
}

const REF = 'frtedkwjcdmlsukxstrv';
const PASSWORD = process.env.PGPASSWORD;

const PREFIXES = ['aws-1', 'aws-0'];
const REGIONS = ['us-east-2', 'us-east-1', 'us-west-1', 'us-west-2'];
const PORTS = [5432, 6543]; // 6543 = transaction pooler

const attempts = [];
for (const p of PREFIXES) {
  for (const r of REGIONS) {
    for (const port of PORTS) {
      attempts.push({
        host: `${p}-${r}.pooler.supabase.com`,
        port,
        user: `postgres.${REF}`,
      });
    }
  }
}

(async () => {
  for (const a of attempts) {
    const c = new Client({
      host: a.host,
      port: a.port,
      user: a.user,
      password: PASSWORD,
      database: 'postgres',
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 7000,
    });
    try {
      await c.connect();
      await c.query('select 1');
      await c.end();
      console.log(`SUCCESS  ${a.host}:${a.port} as ${a.user}`);
      process.exit(0);
    } catch (e) {
      const m = (e.message || '').slice(0, 60);
      // Only report interesting failures; "tenant not found" just means wrong host.
      if (!/Tenant or user not found/i.test(m)) {
        console.log(`  ${a.host}:${a.port} -> ${m}`);
      }
      try { await c.end(); } catch {}
    }
  }
  console.log('\nno combination authenticated');
  process.exit(1);
})();
