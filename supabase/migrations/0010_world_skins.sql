-- ============================================================================
-- 0010: world_skins() — the READ path for per-vessel skin selections
-- ============================================================================
-- 0009 built the whole write path (purchase, entitle, select) but visitors had
-- no way to READ a world's selections: world_info() (0005) predates the skin
-- columns, and direct SELECT on worlds is RLS-gated to is_public — a private
-- world's members would never see the owner's skins, which defeats
-- PRODUCT_DECISIONS.md §3 ("the owner's choice is what visitors see").
--
-- A separate zero-to-four-key RPC rather than widening world_info():
--   * widening world_info() means DROP + re-CREATE (RETURNS TABLE cannot gain
--     columns via CREATE OR REPLACE, error 42P13) and every existing client
--     unwraps world_info by column name — a forced lockstep deploy;
--   * skins change rarely; vessel counts change four times a second. Splitting
--     the reads lets the client fetch skins once per level instead of paying
--     for four TEXT columns on every reconcile tick.
--
-- Deliberately callable for ANY world id, including private ones: the four skin
-- keys are cosmetic strings from a public catalogue and reveal nothing about
-- the world's members, count, or code. The same information leaks on-screen to
-- anyone the code was shared with.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.world_skins(p_world_id BIGINT DEFAULT NULL)
RETURNS TABLE (
    out_marble   TEXT,
    out_glass    TEXT,
    out_pedestal TEXT,
    out_desert   TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v public.vessels;
BEGIN
    -- NULL world id resolves the shared/global world, same convention as
    -- current_vessel() and world_info().
    v := public.current_vessel(p_world_id);

    RETURN QUERY
    SELECT w.skin_marble, w.skin_glass, w.skin_pedestal, w.skin_desert
      FROM public.worlds w
     WHERE w.id = v.world_id;
END;
$$;

-- §3a discipline: strip the implicit PUBLIC grant first, then re-grant.
REVOKE ALL ON FUNCTION public.world_skins(BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.world_skins(BIGINT) TO anon, authenticated;

COMMENT ON FUNCTION public.world_skins(BIGINT) IS
    'Cosmetic skin keys for a world''s four surfaces. Callable by anyone; keys are catalogue strings, not secrets.';
