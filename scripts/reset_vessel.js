/**
 * Reset the shared vessel to a clean level 1.
 *
 * WHY THIS EXISTS
 * ---------------
 * The vessel is GLOBAL, server-authoritative state. Every player joins the same
 * one. Automated on-device testing (adb tap loops) therefore advanced the real
 * shared vessel to level 5 with ~120 marbles, so pressing Begin dropped a new
 * player straight into a half-full level 5. That is indistinguishable from a bug
 * to the player.
 *
 * RULE: never run bulk tap automation against the production vessel without
 * resetting afterwards. Prefer solo mode (unset credentials) for feel testing.
 *
 * Usage:
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/reset_vessel.js
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/reset_vessel.js --check
 */

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';
const URL = `https://${PROJECT_REF}.supabase.co`;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!KEY) {
  console.error('SUPABASE_SERVICE_ROLE_KEY is required.');
  process.exit(1);
}

const headers = {
  apikey: KEY,
  Authorization: `Bearer ${KEY}`,
  'Content-Type': 'application/json',
};

const checkOnly = process.argv.includes('--check');

async function state() {
  const r = await fetch(
    `${URL}/rest/v1/vessels?select=level,marble_count,required_count&order=level`,
    { headers }
  );
  if (!r.ok) throw new Error(`read failed: ${r.status} ${await r.text()}`);
  return r.json();
}

async function main() {
  const before = await state();
  console.log('current:', JSON.stringify(before));

  if (checkOnly) {
    const dirty =
      before.length > 1 ||
      (before.length === 1 &&
        (before[0].level !== 1 || before[0].marble_count !== 0));
    console.log(dirty ? 'DIRTY — needs reset' : 'CLEAN — level 1, 0 marbles');
    process.exit(dirty ? 1 : 0);
  }

  // contributions first: it references vessels.
  for (const [table, filter] of [
    ['contributions', 'id=gt.0'],
    ['vessels', 'level=gt.0'],
  ]) {
    const r = await fetch(`${URL}/rest/v1/${table}?${filter}`, {
      method: 'DELETE',
      headers,
    });
    if (!r.ok) throw new Error(`delete ${table} failed: ${r.status}`);
    console.log(`cleared ${table}`);
  }

  // Recreate level 1 through the RPC so it matches server-side logic exactly.
  const r = await fetch(`${URL}/rest/v1/rpc/current_vessel`, {
    method: 'POST',
    headers,
    body: '{}',
  });
  if (!r.ok) throw new Error(`current_vessel failed: ${r.status}`);

  const after = await state();
  console.log('after:  ', JSON.stringify(after));

  const ok =
    after.length === 1 && after[0].level === 1 && after[0].marble_count === 0;
  if (!ok) {
    console.error('RESET DID NOT PRODUCE A CLEAN LEVEL 1');
    process.exit(1);
  }
  console.log('OK — shared vessel reset to level 1, 0 marbles');
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
