#!/usr/bin/env node
/**
 * Adversarial verification of the skins economy and the UGC MODERATION GATE,
 * against the LIVE database, via the Management API (no DB password needed).
 *
 * WHY THIS SHAPE
 * --------------
 * The moderation gate is the whole safety property the user accepted policy
 * responsibility for, so it must be proven rather than asserted. Jest cannot
 * reach RLS, SECURITY DEFINER, or advisory locks -- mocking them tests the mock.
 *
 * Every check runs SQL as a real end-user: `SET LOCAL ROLE authenticated` plus a
 * `request.jwt.claims` containing the user's sub, which is exactly how PostgREST
 * executes a request. Statements are batched into one transaction per check so
 * the role/claims apply, and rolled back where nothing should persist.
 *
 * Usage: SUPABASE_ACCESS_TOKEN=sbp_... node scripts/verify_skins.js
 */

const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!TOKEN || !/^sbp_/.test(TOKEN)) {
  console.error('SUPABASE_ACCESS_TOKEN (sbp_...) required');
  process.exit(2);
}
const REF = process.env.SUPABASE_PROJECT_REF || 'frtedkwjcdmlsukxstrv';

const fails = [];
const ok = (m) => console.log(`  PASS  ${m}`);
const bad = (m) => { console.log(`  FAIL  ${m}`); fails.push(m); };

const q = async (sql) => {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${REF}/database/query`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: sql }),
    },
  );
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch { return []; }
};

/** Run SQL as a specific end user, as PostgREST would. */
const asUser = (uid, sql) => q(`
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);
${sql}
COMMIT;`);

const AUTHOR = crypto.randomUUID();
const OTHER = crypto.randomUUID();
const KEY = `ugc_test_${Date.now().toString(36)}`;

const main = async () => {
  // Seed two real users and a world owned by AUTHOR.
  const OWNER_TOKEN = 'owner-token-' + Math.random().toString(36).slice(2);
  await q(`
    INSERT INTO auth.users (id, instance_id, aud, role, email, created_at, updated_at)
    VALUES
      ('${AUTHOR}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','a-${AUTHOR.slice(0,8)}@example.invalid',NOW(),NOW()),
      ('${OTHER}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','o-${OTHER.slice(0,8)}@example.invalid',NOW(),NOW())
    ON CONFLICT (id) DO NOTHING;`);

  const w = await q(`
    INSERT INTO public.worlds (share_code, owner_token_hash, owner_id)
    VALUES ('${Date.now().toString(36).toUpperCase().slice(-8).padStart(8,'2').replace(/[ILOU]/g,'2')}',
            encode(extensions.digest('${OWNER_TOKEN}','sha256'),'hex'), '${AUTHOR}')
    RETURNING id;`);
  const WORLD = w[0].id;

  try {
    // === 1. SUBMISSION lands as pending ==================================
    const sub = await asUser(AUTHOR,
      `SELECT * FROM public.submit_skin('${KEY}','marble','Test UGC Marble','ugc/${KEY}.png');`);
    const row = sub.find((r) => r && 'out_state' in r) || sub[sub.length - 1];
    if (row?.out_reason === 'ok' && row?.out_state === 'pending') ok('submit_skin -> pending');
    else bad(`submit_skin returned ${JSON.stringify(row)}`);

    const sk = await q(`SELECT id, review_state, price_tokens FROM public.skins WHERE key='${KEY}'`);
    const SKIN = sk[0]?.id;
    if (!SKIN) { bad('submitted skin row not found; aborting'); return; }
    if (sk[0].review_state === 'pending') ok('stored review_state is pending');
    else bad(`stored review_state is ${sk[0].review_state}`);

    // === 2. THE GATE: a pending skin is invisible to everyone else ========
    const seenByOther = await asUser(OTHER,
      `SELECT count(*)::int AS c FROM public.skins WHERE key='${KEY}';`);
    const c1 = (seenByOther.find((r) => r && 'c' in r) || {}).c;
    if (c1 === 0) ok('pending skin is INVISIBLE to another user (RLS)');
    else bad(`pending skin visible to another user (count=${c1}) — MODERATION GATE LEAKS`);

    const seenByAuthor = await asUser(AUTHOR,
      `SELECT count(*)::int AS c FROM public.skins WHERE key='${KEY}';`);
    const c2 = (seenByAuthor.find((r) => r && 'c' in r) || {}).c;
    if (c2 === 1) ok('author CAN see their own pending submission');
    else bad(`author cannot see own submission (count=${c2})`);

    // Not in the public catalogue either.
    const cat = await asUser(OTHER,
      `SELECT count(*)::int AS c FROM public.skin_catalogue() WHERE out_key='${KEY}';`);
    const c3 = (cat.find((r) => r && 'c' in r) || {}).c;
    if (c3 === 0) ok('pending skin absent from skin_catalogue()');
    else bad('pending skin appears in the public catalogue');

    // === 3. No client can approve ========================================
    for (const [role, fn] of [['anon','approve_skin'],['authenticated','approve_skin'],
                              ['anon','reject_skin'],['authenticated','reject_skin']]) {
      const r = await q(`SELECT has_function_privilege('${role}',
        'public.${fn}(${fn === 'approve_skin' ? 'bigint,integer,text' : 'bigint'})','EXECUTE') AS can`);
      if (r[0]?.can === false) ok(`${role} cannot execute ${fn}`);
      else bad(`${role} CAN execute ${fn} — clients could publish unreviewed art`);
    }

    // === 4. An author cannot publish by selecting on their own world ======
    // They MAY preview it (that is deliberate); what matters is that it is not
    // approved, so no other player can select it.
    const selOther = await asUser(OTHER,
      `SELECT * FROM public.select_world_skin(${WORLD}::bigint,'${OWNER_TOKEN}','marble','${KEY}');`);
    const so = selOther.find((r) => r && 'out_reason' in r) || {};
    if (so.out_ok === false) ok(`another user cannot select an unapproved skin (${so.out_reason})`);
    else bad(`another user selected an unapproved skin: ${JSON.stringify(so)}`);

    // === 5. Purchase is blocked while unapproved =========================
    const buyPending = await asUser(OTHER,
      `SELECT * FROM public.purchase_skin(${SKIN}::bigint);`);
    const bp = buyPending.find((r) => r && 'out_reason' in r) || {};
    if (bp.out_owned === false && bp.out_reason === 'unavailable')
      ok('purchase of an unapproved skin -> unavailable');
    else bad(`purchase of unapproved skin returned ${JSON.stringify(bp)}`);

    // === 6. Price cannot be forged; insufficient funds refused ===========
    await q(`SELECT public.approve_skin(${SKIN}::bigint, 500, 'test licence');`);
    const st = await q(`SELECT review_state, price_tokens FROM public.skins WHERE id=${SKIN}`);
    if (st[0].review_state === 'approved' && st[0].price_tokens === 500)
      ok('approve_skin sets approved + price 500');
    else bad(`approve_skin left ${JSON.stringify(st[0])}`);

    const poor = await asUser(OTHER, `SELECT * FROM public.purchase_skin(${SKIN}::bigint);`);
    const pr = poor.find((r) => r && 'out_reason' in r) || {};
    if (pr.out_reason === 'insufficient_tokens') ok('purchase with 0 tokens -> insufficient_tokens');
    else bad(`purchase with no balance returned ${JSON.stringify(pr)}`);

    // Fund OTHER and buy properly.
    await q(`INSERT INTO public.player_tokens (user_id, balance, earned_total)
             VALUES ('${OTHER}', 1000, 1000)
             ON CONFLICT (user_id) DO UPDATE SET balance = 1000;`);
    const buy = await asUser(OTHER, `SELECT * FROM public.purchase_skin(${SKIN}::bigint);`);
    const b = buy.find((r) => r && 'out_reason' in r) || {};
    if (b.out_owned === true && b.out_balance === 500 && b.out_reason === 'purchased')
      ok('purchase debits exactly 500 (1000 -> 500)');
    else bad(`purchase returned ${JSON.stringify(b)}`);

    // Double-tap must be idempotent, not a second charge.
    const again = await asUser(OTHER, `SELECT * FROM public.purchase_skin(${SKIN}::bigint);`);
    const ag = again.find((r) => r && 'out_reason' in r) || {};
    const balNow = await q(`SELECT balance FROM public.player_tokens WHERE user_id='${OTHER}'`);
    if (ag.out_reason === 'already_owned' && balNow[0].balance === 500)
      ok('repeat purchase is idempotent (balance still 500)');
    else bad(`repeat purchase charged again: ${JSON.stringify(ag)} balance=${balNow[0]?.balance}`);

    // === 7. Cannot select a skin you do not own ==========================
    const freeSkin = await q(`SELECT id FROM public.skins WHERE key='cobalt_swirl'`);
    const selUnowned = await asUser(AUTHOR,
      `SELECT * FROM public.select_world_skin(${WORLD}::bigint,'${OWNER_TOKEN}','marble','cobalt_swirl');`);
    const su = selUnowned.find((r) => r && 'out_reason' in r) || {};
    if (su.out_ok === false && su.out_reason === 'not_owned')
      ok('cannot select an unowned skin (not_owned)');
    else bad(`selected an unowned skin: ${JSON.stringify(su)}`);

    // === 8. Owner-token proof ============================================
    const selBadTok = await asUser(AUTHOR,
      `SELECT * FROM public.select_world_skin(${WORLD}::bigint,'wrong-token','marble','${KEY}');`);
    const sbt = selBadTok.find((r) => r && 'out_reason' in r) || {};
    if (sbt.out_ok === false && sbt.out_reason === 'not_owner')
      ok('wrong owner token -> not_owner');
    else bad(`wrong owner token accepted: ${JSON.stringify(sbt)}`);

    // === 9. Approved + owned -> selection works, and visitors see it ======
    const selOk = await asUser(OTHER,
      `SELECT * FROM public.select_world_skin(${WORLD}::bigint,'${OWNER_TOKEN}','marble','${KEY}');`);
    const sok = selOk.find((r) => r && 'out_reason' in r) || {};
    if (sok.out_ok === true) ok('approved + owned -> selection succeeds');
    else bad(`selection failed: ${JSON.stringify(sok)}`);

    const worldSkin = await q(`SELECT skin_marble FROM public.worlds WHERE id=${WORLD}`);
    if (worldSkin[0].skin_marble === KEY) ok('worlds.skin_marble persisted');
    else bad(`worlds.skin_marble is ${worldSkin[0]?.skin_marble}`);

    // === 10. reject_skin pulls it from every world =======================
    await q(`SELECT public.reject_skin(${SKIN}::bigint);`);
    const afterReject = await q(`SELECT skin_marble FROM public.worlds WHERE id=${WORLD}`);
    if (afterReject[0].skin_marble === null)
      ok('reject_skin deselected the skin from the world (art can be pulled)');
    else bad(`rejected skin still selected: ${afterReject[0]?.skin_marble}`);

    const rejVisible = await asUser(OTHER,
      `SELECT count(*)::int AS c FROM public.skin_catalogue() WHERE out_key='${KEY}';`);
    const rc = (rejVisible.find((r) => r && 'c' in r) || {}).c;
    if (rc === 0) ok('rejected skin absent from the catalogue');
    else bad('rejected skin still in the catalogue');

    // === 11. Direct table writes are closed to clients ==================
    for (const t of ['skins', 'player_entitlements']) {
      const r = await q(`SELECT has_table_privilege('authenticated','public.${t}','INSERT') AS can`);
      if (r[0]?.can === false) ok(`authenticated cannot INSERT into ${t}`);
      else bad(`authenticated can INSERT into ${t} directly`);
    }

    // === 12. Pending-submission cap =====================================
    for (let i = 0; i < 6; i += 1) {
      await asUser(AUTHOR,
        `SELECT * FROM public.submit_skin('${KEY}_f${i}','marble','Flood ${i}','ugc/f${i}.png');`);
    }
    const pend = await q(
      `SELECT count(*)::int AS c FROM public.skins WHERE author_id='${AUTHOR}' AND review_state='pending'`);
    if (pend[0].c <= 5) ok(`pending submissions capped at 5 (found ${pend[0].c})`);
    else bad(`pending cap breached: ${pend[0].c} pending submissions`);
  } finally {
    await q(`DELETE FROM public.skins WHERE author_id IN ('${AUTHOR}','${OTHER}');`).catch(() => {});
    await q(`DELETE FROM public.worlds WHERE id=${WORLD};`).catch(() => {});
    await q(`DELETE FROM auth.users WHERE id IN ('${AUTHOR}','${OTHER}');`).catch(() => {});
  }

  console.log(fails.length ? `\n${fails.length} CHECK(S) FAILED` : `\nall checks passed`);
  process.exit(fails.length ? 1 : 0);
};

main().catch((e) => { console.error('verify FAILED:', e.message); process.exit(1); });
