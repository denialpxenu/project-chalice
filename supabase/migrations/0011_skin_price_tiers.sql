-- ============================================================================
-- 0011: skin PRICE TIERS — add a 50-token entry tier and regularise the ladder
-- ============================================================================
-- 0009 shipped a catalogue with a DEMAND problem, not a supply problem. Priced
-- in the only unit a human can sanity-check — days of maxed earning, where a day
-- is AD_REWARD_TOKENS (10) x MAX_ADS_PER_DAY (5) = 50 tokens — it looked like:
--
--   free            0     day 0    (4 items, one per surface)
--   cobalt_swirl    200    4 days
--   salt_flats      200    4 days
--   smoked_quartz   500   10 days
--   obsidian_plinth 500   10 days
--   molten_core     500   10 days
--   galaxy_shard    1000  20 days
--
-- Three tells, all present:
--   1. NO ENTRY TIER. A new player can buy NOTHING on day one; the cheapest
--      thing they can own is four consecutive days of watching every available
--      ad. First-purchase latency is the metric that decides whether the
--      economy is ever entered at all, and four days is past most churn.
--   2. A FLAT CLUSTER. Three unrelated items at exactly 500 is not a ladder —
--      it gives the player nothing to climb and no reason to prefer one.
--   3. A GAP above free. Nothing at all exists between 0 and 4 days.
--
-- The fix is a PRICING migration, not more content. Adding an eleventh item at
-- the crowded 500 point would have made all three worse while looking like
-- progress.
--
-- THE LADDER
-- ----------
--   tier        price   days   role
--   default        0     0     never skinless; the launch look
--   entry         50     1     ONE day of ads. The day-one purchase.
--   standard     100     2     the first real choice
--   premium      250     5     aspirational, reachable inside a week
--   flagship     600    12     the top of the ladder
--
-- Geometric spacing, and every consecutive rung is within 2.5x of the last
-- (2x, 2.5x, 2.4x) — asserted by tests/skinDefsParity.test.ts. A wider jump
-- reads as a wall rather than a next step: the player cannot see progress
-- toward it inside a play session, so they stop saving. The faucet is FLAT
-- (a constant 50 tokens/day), so a rung's cost in days is exactly
-- price / 50 and the whole ladder has to live inside a two-week horizon.
--
-- WHY 50 AND NOT LESS
-- -------------------
-- 50 is exactly one maxed day, so the entry tier is earned by ENGAGING with the
-- faucet for a full day rather than incidentally. Below that (say 20) the first
-- purchase happens inside a single session and the ladder loses its bottom rung
-- immediately; above it (100+) day-one purchasing is impossible again.
--
-- Note for whenever IAP lands (PRODUCT_DECISIONS.md §4 keeps it on the roadmap,
-- and nothing purchasable with real money exists yet): the entry tier must stay
-- BELOW the cheapest token pack, or the pack is strictly dominated by one day of
-- free ads. At the modelled 100-token/$0.99 pack, 50 satisfies that.
--
-- REPRICING IS DOWNWARD ONLY
-- --------------------------
-- Every existing price moves DOWN or stays. purchase_skin() reads price_tokens
-- at purchase time and player_entitlements.price_paid records what was actually
-- charged, so there is no retroactive overcharge to refund — but the converse is
-- not true: raising a price a player is saving toward is the thing that
-- generates tickets. Keep repricing monotonically downward, or grandfather.
--
-- The client's parity guard (tests/skinDefsParity.test.ts) parses BOTH 0009 and
-- this file, so the four new keys below must have render definitions in
-- src/skins/skinDefs.ts or the suite fails. That is deliberate: a seeded key
-- with no definition is a PAID product that renders as the free default.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Reprice the existing paid catalogue onto the ladder.
--    Keyed by `key`, never by id: ids are identity-generated and differ between
--    a fresh database and the deployed one.
-- ---------------------------------------------------------------------------
UPDATE public.skins SET price_tokens = 100 WHERE key = 'cobalt_swirl';
UPDATE public.skins SET price_tokens = 250 WHERE key = 'molten_core';
UPDATE public.skins SET price_tokens = 600 WHERE key = 'galaxy_shard';
UPDATE public.skins SET price_tokens = 250 WHERE key = 'smoked_quartz';
UPDATE public.skins SET price_tokens = 250 WHERE key = 'obsidian_plinth';
UPDATE public.skins SET price_tokens = 100 WHERE key = 'salt_flats';

-- ---------------------------------------------------------------------------
-- 2. Seed the entry tier: one 50-token skin per surface.
--
--    One PER SURFACE on purpose. A single entry item would mean the day-one
--    purchase is whichever surface we happened to pick, and a player who only
--    cares about the marbles would still have nothing to buy. Every surface
--    needs a rung at every reachable price or the ladder has holes per-surface
--    even though it looks complete in aggregate.
--
--    review_state='approved' + reviewed_at=NOW() is required by the
--    skin_approved_is_reviewed CHECK in 0009. These are first-party
--    (author_id NULL, asset_path NULL) parameter packs, not UGC, so they bypass
--    the moderation gate legitimately — nothing was uploaded to review.
-- ---------------------------------------------------------------------------
INSERT INTO public.skins (key, surface, display_name, price_tokens, review_state, reviewed_at)
VALUES
    ('frosted_pearl',    'marble',   'Frosted Pearl',    50, 'approved', NOW()),
    ('sea_glass',        'glass',    'Sea Glass',        50, 'approved', NOW()),
    ('sandstone_plinth', 'pedestal', 'Sandstone Plinth', 50, 'approved', NOW()),
    ('red_mesa',         'desert',   'Red Mesa',         50, 'approved', NOW())
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Expose the tier ladder to the app as data, not as a duplicated constant.
--
--    The client needs to render "1 day of ads" style affordability copy without
--    hard-coding the ladder a second time (the same drift risk that made
--    skinDefsParity.test.ts necessary). Reading it from the catalogue means the
--    next repricing migration updates the UI automatically.
--
--    STABLE and read-only. No auth.uid() dependency, so it is safe for anon.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.skin_price_tiers()
RETURNS TABLE (
    out_price          INT,
    out_count          INT,
    out_days_of_ads    NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT s.price_tokens,
           COUNT(*)::INT,
           -- Days at the maxed faucet. ad_reward_tokens() x max_ads_per_day()
           -- are the SERVER's copies (0006) -- the ones that actually move the
           -- balance -- so this figure cannot disagree with what a player can
           -- really earn per day.
           ROUND(
               s.price_tokens::NUMERIC
               / GREATEST(public.ad_reward_tokens() * public.max_ads_per_day(), 1),
               2
           )
      FROM public.skins s
     WHERE s.review_state = 'approved'
       AND s.is_active
       AND s.author_id IS NULL   -- first-party ladder only; UGC prices are ad hoc
     GROUP BY s.price_tokens
     ORDER BY s.price_tokens;
$$;

-- §3a discipline (0004): strip the implicit PUBLIC grant FIRST, then re-grant.
-- `REVOKE ... FROM anon` alone is a no-op against the implicit PUBLIC grant that
-- Postgres puts on every new function.
REVOKE ALL ON FUNCTION public.skin_price_tiers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.skin_price_tiers() TO anon, authenticated;

COMMENT ON FUNCTION public.skin_price_tiers() IS
    'First-party skin price ladder with days-of-ads cost, derived from ad_reward_tokens() x max_ads_per_day().';
