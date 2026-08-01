/**
 * Verify the 0005 RPCs over PostgREST as the ANON role, with the exact argument
 * names the client sends. Same rationale as verify_rpcs_over_http.js: argument
 * mismatches and missing grants only surface over HTTP, and the client swallows
 * the resulting 404 as a warning.
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!URL || !KEY) {
  console.error('missing EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY');
  process.exit(2);
}

const checks = [];
const check = (n, p, d) => {
  checks.push({ n, p });
  console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? `  -- ${d}` : ''}`);
};

async function anonToken() {
  const r = await fetch(`${URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: {} }),
  });
  return (await r.json()).access_token || null;
}

async function rpc(name, args, token) {
  const r = await fetch(`${URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${token || KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args || {}),
  });
  const t = await r.text();
  let b;
  try {
    b = JSON.parse(t);
  } catch {
    b = t;
  }
  return { status: r.status, body: b };
}

const randomCode = () => {
  const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let s = '';
  for (let i = 0; i < 8; i += 1) s += A[Math.floor(Math.random() * A.length)];
  return s;
};

(async () => {
  const token = await anonToken();
  const token2 = await anonToken(); // a SECOND player, to prove the roster aggregates
  check('two anonymous sessions created', !!token && !!token2);

  const code = randomCode();
const ownerToken = 'verify0005-owner-token-abcdef123456';
  const created = await rpc(
    'create_world',
    {
      p_share_code: code,
      p_owner_token: ownerToken,
      p_display_name: 'Verify 0005',
      p_is_public: false,
    },
    token,
  );
  const wid = typeof created.body === 'number' ? created.body : null;
  check('create_world', wid != null, `world ${wid}`);

  // Two different players contribute.
  await rpc('contribute_marble', { p_amount: 5, p_world_id: wid }, token);
  await rpc('contribute_marble', { p_amount: 3, p_world_id: wid }, token);
  await rpc('contribute_marble', { p_amount: 9, p_world_id: wid }, token2);

  const roster = await rpc('vessel_contributors', { p_world_id: wid, p_limit: 50 }, token);
  const rows = Array.isArray(roster.body) ? roster.body : [];
  check('vessel_contributors returns both players', roster.status === 200 && rows.length === 2,
    `status ${roster.status} rows ${rows.length}`);

  // 5 + 3 must aggregate to 8 on one row, not appear as two rows.
  const mine = rows.find((r) => r.out_is_me);
  check('own contributions aggregate (5+3=8) and out_is_me is set',
    mine && mine.out_amount === 8, mine ? `amount ${mine.out_amount}` : 'no is_me row');

  check('roster is sorted by amount descending',
    rows.length === 2 && rows[0].out_amount >= rows[1].out_amount,
    rows.map((r) => r.out_amount).join(','));

  check('display names are non-empty for every row',
    rows.every((r) => typeof r.out_display_name === 'string' && r.out_display_name.length > 0),
    rows.map((r) => r.out_display_name).join(', '));

  // The other player's view must show the SAME label for the same person.
  const roster2 = await rpc('vessel_contributors', { p_world_id: wid }, token2);
  const rows2 = Array.isArray(roster2.body) ? roster2.body : [];
  const namesA = rows.map((r) => r.out_display_name).sort().join('|');
  const namesB = rows2.map((r) => r.out_display_name).sort().join('|');
  check('both players see identical labels for the same contributors', namesA === namesB,
    `${namesA} vs ${namesB}`);

  const info = await rpc('world_info', { p_world_id: wid }, token);
  const i = Array.isArray(info.body) ? info.body[0] : info.body;
  check('world_info returns code/visibility/level/contributor count',
    info.status === 200 && i && i.out_share_code === code && i.out_is_public === false &&
      i.out_contributors === 2,
    i ? `code ${i.out_share_code} public ${i.out_is_public} contributors ${i.out_contributors}` : 'no row');

  // --- my_contribution must be world-scoped now ---
  const mc = await rpc('my_contribution', { p_level: 1, p_world_id: wid }, token);
  check('my_contribution(level, world) returns own total only',
    mc.status === 200 && mc.body === 8, `status ${mc.status} -> ${mc.body}`);

  const mcOld = await rpc('my_contribution', { p_level: 1 }, token);
  // The old unscoped signature must be GONE: it summed across every world.
  check('the old single-arg my_contribution is gone', mcOld.status >= 400, `status ${mcOld.status}`);

  // --- visibility: owner token required ---
  const nonOwner = await rpc(
    'set_world_visibility',
    { p_world_id: wid, p_owner_token: 'wrong-token-long-enough-x', p_is_public: true },
    token2,
  );
  check('set_world_visibility refuses a non-owner', nonOwner.status === 200 && nonOwner.body === false,
    `status ${nonOwner.status} -> ${nonOwner.body}`);

  const stillPrivate = await rpc('world_info', { p_world_id: wid }, token);
  const sp = Array.isArray(stillPrivate.body) ? stillPrivate.body[0] : stillPrivate.body;
  check('vessel is still private after a refused attempt', sp && sp.out_is_public === false);

  const owned = await rpc(
    'set_world_visibility',
    { p_world_id: wid, p_owner_token: ownerToken, p_is_public: true },
    token,
  );
  check('set_world_visibility accepts the owner', owned.status === 200 && owned.body === true);

  const list = await rpc('public_worlds', { p_limit: 100 }, token);
  check('published vessel appears in public_worlds',
    Array.isArray(list.body) && list.body.some((r) => r.out_share_code === code));

  // Un-publish, so this smoke run does not leave clutter in the public list.
  await rpc('set_world_visibility',
    { p_world_id: wid, p_owner_token: ownerToken, p_is_public: false }, token);
  const list2 = await rpc('public_worlds', { p_limit: 100 }, token);
  check('un-published vessel leaves public_worlds',
    Array.isArray(list2.body) && !list2.body.some((r) => r.out_share_code === code));

  // --- display names ---
  const named = await rpc('set_display_name', { p_name: '  Andrew  ' }, token);
  check('set_display_name trims and returns the label',
    named.status === 200 && named.body === 'Andrew', `-> ${JSON.stringify(named.body)}`);

  const rosterNamed = await rpc('vessel_contributors', { p_world_id: wid }, token2);
  const rn = Array.isArray(rosterNamed.body) ? rosterNamed.body : [];
  check('the chosen name shows in the OTHER player\'s roster',
    rn.some((r) => r.out_display_name === 'Andrew'),
    rn.map((r) => r.out_display_name).join(', '));

  const cleared = await rpc('set_display_name', { p_name: '   ' }, token);
  // Whitespace-only must revert to the fallback, not store a blank row.
  check('a whitespace-only name reverts to the Player fallback',
    cleared.status === 200 && /^Player [0-9A-F]{4}$/.test(String(cleared.body)),
    `-> ${JSON.stringify(cleared.body)}`);

  const rename = await rpc('set_world_name',
    { p_world_id: wid, p_owner_token: ownerToken, p_name: 'Renamed' }, token);
  check('set_world_name accepts the owner', rename.status === 200 && rename.body === true);

  const renameHijack = await rpc('set_world_name',
    { p_world_id: wid, p_owner_token: 'not-the-owner-token-here', p_name: 'Hijacked' }, token2);
  check('set_world_name refuses a non-owner',
    renameHijack.status === 200 && renameHijack.body === false);

  const failed = checks.filter((c) => !c.p);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) failed.forEach((f) => console.log(`  FAILED: ${f.n}`));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('harness error:', e.message);
  process.exit(1);
});
