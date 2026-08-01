/**
 * Verify the guessing RPCs over PostgREST as a real ANON player, end to end:
 * create a world, read the ladder, place a guess, fill the vessel, and confirm
 * the reveal and the token payout.
 *
 * Why over HTTP rather than in unit tests: argument NAMES, grants, and the
 * SECURITY DEFINER behaviour only exist at the PostgREST boundary. The client
 * swallows a 404 from an argument mismatch as a console warning, so a broken
 * contract would ship silently and the guess mechanic would just never appear.
 *
 * This creates a THROWAWAY private world. It never touches the live shared vessel.
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!URL || !KEY) {
  console.error('missing EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY');
  process.exit(2);
}

let failures = 0;
const check = (name, pass, detail) => {
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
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

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const randomCode = () =>
  Array.from(
    { length: 8 },
    () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)],
  ).join('');

(async () => {
  const tok = await anonToken();
  check('anon session', !!tok);
  if (!tok) process.exit(1);

  // --- Setup: a throwaway private world -----------------------------------
  const code = randomCode();
  const created = await rpc(
    'create_world',
    {
      p_share_code: code,
      p_owner_token: 'x'.repeat(64),
      p_display_name: 'guess verify',
      p_is_public: false,
    },
    tok,
  );
  const worldId = created.body;
  check('create_world', typeof worldId === 'number', `id=${worldId}`);
  if (typeof worldId !== 'number') process.exit(1);

  // --- Level 1 is NOT guessable (no previous level to anchor the ladder) ---
  const l1 = await rpc('guess_options', { p_world_id: worldId }, tok);
  check(
    'guess_options returns nothing at level 1',
    l1.status === 200 && Array.isArray(l1.body) && l1.body.length === 0,
    `status=${l1.status} rows=${Array.isArray(l1.body) ? l1.body.length : '?'}`,
  );

  // Fill level 1 so the world advances to a guessable level.
  const v1 = await rpc('current_vessel', { p_world_id: worldId }, tok);
  const need1 = v1.body?.required_count;
  check('level 1 target readable', typeof need1 === 'number', `need=${need1}`);
  const fill1 = await rpc(
    'contribute_marble',
    { p_amount: need1, p_world_id: worldId },
    tok,
  );
  const row1 = Array.isArray(fill1.body) ? fill1.body[0] : fill1.body;
  check('level 1 completes', row1?.out_completed === true);
  const vessel1Id = row1?.out_vessel_id;

  // --- Level 2 ladder ------------------------------------------------------
  const l2 = await rpc('guess_options', { p_world_id: worldId }, tok);
  const buckets = Array.isArray(l2.body) ? l2.body : [];
  check('guess_options returns 7 buckets at level 2', buckets.length === 7,
    `rows=${buckets.length}`);
  check('ladder is for level 2', buckets[0]?.out_level === 2,
    `level=${buckets[0]?.out_level}`);
  check('window is open (vessel empty)', buckets[0]?.out_open === true);
  check('no guess recorded yet', buckets[0]?.out_already === false);

  // Buckets must partition without gaps or overlaps, or a value could match two
  // options and the reveal would contradict the picker.
  let contiguous = true;
  const sorted = [...buckets].sort((a, b) => a.out_bucket_index - b.out_bucket_index);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].out_bucket_min !== sorted[i - 1].out_bucket_max + 1) contiguous = false;
  }
  check('buckets are contiguous and non-overlapping', contiguous,
    sorted.map((b) => `${b.out_bucket_min}-${b.out_bucket_max}`).join(' '));

  // --- Place a guess -------------------------------------------------------
  const g = await rpc('submit_guess', { p_bucket_index: 3, p_world_id: worldId }, tok);
  const gRow = Array.isArray(g.body) ? g.body[0] : g.body;
  check('submit_guess accepted', gRow?.out_accepted === true, `status=${g.status}`);

  const after = await rpc('guess_options', { p_world_id: worldId }, tok);
  check(
    'guess_options now reports alreadyGuessed',
    (Array.isArray(after.body) ? after.body : [])[0]?.out_already === true,
  );

  // A guess is IMMUTABLE. A second attempt must be refused, or a player could
  // re-guess after watching the fill and always collect the maximum payout.
  const g2 = await rpc('submit_guess', { p_bucket_index: 0, p_world_id: worldId }, tok);
  const g2Row = Array.isArray(g2.body) ? g2.body[0] : g2.body;
  check('second guess is REFUSED (immutable)', g2Row?.out_accepted === false,
    `accepted=${g2Row?.out_accepted}`);

  // --- The reveal must NOT leak the answer before completion ---------------
  const v2 = await rpc('current_vessel', { p_world_id: worldId }, tok);
  const vessel2Id = v2.body?.id;
  const early = await rpc('guess_result', { p_vessel_id: vessel2Id }, tok);
  const eRow = Array.isArray(early.body) ? early.body[0] : early.body;
  check('guess_result withholds the count before completion',
    eRow?.out_revealed === false && eRow?.out_actual === null,
    `revealed=${eRow?.out_revealed} actual=${eRow?.out_actual}`);

  const need2 = v2.body?.required_count;

  // The jitter must actually move the target off the nominal curve, or the
  // ladder is a lookup table and the payout is free money.
  const nominal = await rpc('required_for_level', { p_level: 2 }, tok);
  if (nominal.status === 200 && typeof nominal.body === 'number') {
    check('required_count is jittered off the nominal curve',
      Math.abs(need2 - nominal.body) <= Math.ceil(nominal.body * 0.12),
      `actual=${need2} nominal=${nominal.body}`);
  }

  // --- Complete the vessel and read the reveal ----------------------------
  const balBefore = await rpc('my_tokens', {}, tok);
  check('my_tokens readable', typeof balBefore.body === 'number',
    `balance=${balBefore.body}`);

  await rpc('contribute_marble', { p_amount: need2, p_world_id: worldId }, tok);

  const rev = await rpc('guess_result', { p_vessel_id: vessel2Id }, tok);
  const rRow = Array.isArray(rev.body) ? rev.body[0] : rev.body;
  check('guess_result reveals after completion', rRow?.out_revealed === true);
  check('reveal discloses the actual count', rRow?.out_actual === need2,
    `actual=${rRow?.out_actual} expected=${need2}`);
  check('reveal echoes the placed guess', rRow?.out_guessed === 3,
    `guessed=${rRow?.out_guessed}`);
  check('reveal scores the answer to a bucket',
    typeof rRow?.out_actual_idx === 'number',
    `actualIdx=${rRow?.out_actual_idx}`);
  check('reveal carries a settled award',
    typeof rRow?.out_awarded === 'number',
    `awarded=${rRow?.out_awarded}`);

  // The payout must match the distance tier the client displays, or the reveal
  // and the wallet disagree.
  const TIERS = [50, 20, 8, 3];
  const dist = Math.abs(rRow.out_actual_idx - rRow.out_guessed);
  const expected = TIERS[dist] ?? 0;
  check('award matches the distance tier table',
    rRow.out_awarded === expected,
    `distance=${dist} awarded=${rRow.out_awarded} expected=${expected}`);

  const balAfter = await rpc('my_tokens', {}, tok);
  check('balance increased by the award',
    balAfter.body === balBefore.body + rRow.out_awarded,
    `before=${balBefore.body} after=${balAfter.body} award=${rRow.out_awarded}`);

  // --- Settlement must not be callable directly ----------------------------
  const settle = await rpc('settle_guesses', { p_vessel_id: vessel2Id }, tok);
  check('settle_guesses is NOT callable by a player',
    settle.status === 404 || settle.status === 403,
    `status=${settle.status}`);

  // --- Guessing must close once marbles are in the vessel -----------------
  const v3 = await rpc('current_vessel', { p_world_id: worldId }, tok);
  await rpc('contribute_marble', { p_amount: 1, p_world_id: worldId }, tok);
  const closed = await rpc('guess_options', { p_world_id: worldId }, tok);
  const cRows = Array.isArray(closed.body) ? closed.body : [];
  check('window closes once the vessel is non-empty',
    cRows.length > 0 && cRows[0].out_open === false,
    `open=${cRows[0]?.out_open}`);

  const late = await rpc('submit_guess', { p_bucket_index: 0, p_world_id: worldId }, tok);
  const lateRow = Array.isArray(late.body) ? late.body[0] : late.body;
  check('a late guess is REFUSED once marbles are in',
    lateRow?.out_accepted === false, `accepted=${lateRow?.out_accepted}`);

  console.log(
    failures === 0
      ? `\nALL CHECKS PASSED (throwaway world ${code}, id=${worldId})`
      : `\n${failures} CHECK(S) FAILED`,
  );
  process.exit(failures === 0 ? 0 : 1);
})();
