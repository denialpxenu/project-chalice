-- ============================================================================
-- 0005: contributor lists, player names, and owner-controlled visibility
-- ============================================================================
-- Adds what the vessel-roster UI needs:
--   A. A per-vessel contributor list (who is here, and how much each put in).
--   B. Player display names, since anonymous users have none.
--   C. An owner-only toggle for public listing.
--   D. A FIX for my_contribution(), which 0003 silently broke.
--
-- Idempotent: safe to re-run.
--
-- ============================================================================
-- D. THE BUG IN my_contribution()
-- ============================================================================
-- 0001 defined it as:
--
--     WHERE v.level = p_level AND c.user_id = auth.uid()
--
-- That was correct when exactly ONE vessel existed per level. After 0003 many
-- worlds have a level 5, so this sums the caller's contributions across EVERY
-- world at that level. A player who contributed 20 marbles to two different
-- vessels would be shown 40 in each. It is a read-only display bug, but it is
-- also the number the roster is built from, so it is fixed here rather than
-- worked around: the function now takes a world id.
--
-- The old single-argument signature is DROPPED, not left in place. Leaving it
-- would (a) keep returning wrong numbers to any caller that missed the update and
-- (b) risk the 42725 "not unique" ambiguity documented in 0003 if a default were
-- added instead.
--
-- ============================================================================
-- B. WHY PLAYER NAMES NEED A TABLE
-- ============================================================================
-- The roster shows who else is in the vessel. Anonymous users have no name, no
-- email, nothing displayable -- only a UUID, which is both meaningless to humans
-- and a stable cross-vessel identifier that should not be broadcast.
--
-- So: an opt-in `player_profiles.display_name`, plus a deterministic fallback
-- derived from the user id ("Player 4F2A"). The fallback is derived server-side
-- rather than client-side so every viewer sees the SAME label for the same
-- person -- otherwise two players would refer to the same contributor by
-- different names.
--
-- Deriving from the uuid does leak 4 hex characters of it. That is deliberate and
-- bounded: 16 bits is not enough to correlate accounts, and the alternative
-- (a random per-vessel label) would make a returning contributor unrecognisable
-- between levels, defeating the point of a roster in a generational game.
--
-- ============================================================================
-- C. VISIBILITY IS OWNER-ONLY, PROVEN BY TOKEN
-- ============================================================================
-- Any contributor being able to publish a vessel would mean one person can expose
-- a group's private vessel to a public list. So the toggle requires the OWNER
-- TOKEN -- the bearer credential minted at creation and stored only as a
-- SHA-256 hash. Compared with digest() inside a SECURITY DEFINER function, so the
-- hash never leaves the server and the token is never stored in plaintext.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. player_profiles — opt-in display name.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.player_profiles (
    user_id      UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Length bound keeps the roster readable and caps abuse surface. Trimmed
    -- non-empty is enforced here so a whitespace-only name cannot be stored and
    -- render as a blank row.
    CONSTRAINT display_name_shape CHECK (
        display_name IS NULL
        OR char_length(btrim(display_name)) BETWEEN 1 AND 20
    )
);

COMMENT ON TABLE public.player_profiles IS
    'Opt-in player display names. Absent -> deterministic "Player XXXX" fallback.';

ALTER TABLE public.player_profiles ENABLE ROW LEVEL SECURITY;

-- Readable by anyone: names appear in vessel rosters. Writes go through the RPC.
DROP POLICY IF EXISTS "profiles are world readable" ON public.player_profiles;
CREATE POLICY "profiles are world readable"
    ON public.player_profiles FOR SELECT
    USING (true);

-- ---------------------------------------------------------------------------
-- 2. display_name_for() — the label every viewer sees for a given user.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.display_name_for(p_user_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        NULLIF(btrim((SELECT pp.display_name
                        FROM public.player_profiles pp
                       WHERE pp.user_id = p_user_id)), ''),
        -- Deterministic fallback: same person, same label, for every viewer.
        -- UPPER of the first 4 hex chars of the uuid.
        'Player ' || UPPER(SUBSTRING(REPLACE(p_user_id::TEXT, '-', ''), 1, 4))
    );
$$;

CREATE OR REPLACE FUNCTION public.set_display_name(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid   UUID := auth.uid();
    v_clean TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'must be signed in to set a name';
    END IF;

    v_clean := btrim(COALESCE(p_name, ''));

    -- Empty clears the name and reverts to the fallback, rather than storing ''
    -- which would render as a blank roster row.
    IF v_clean = '' THEN
        UPDATE public.player_profiles
           SET display_name = NULL, updated_at = NOW()
         WHERE user_id = v_uid;
        RETURN public.display_name_for(v_uid);
    END IF;

    IF char_length(v_clean) > 20 THEN
        v_clean := SUBSTRING(v_clean, 1, 20);
    END IF;

    INSERT INTO public.player_profiles (user_id, display_name)
    VALUES (v_uid, v_clean)
    ON CONFLICT (user_id) DO UPDATE
        SET display_name = v_clean, updated_at = NOW();

    RETURN public.display_name_for(v_uid);
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. FIX my_contribution() — must be scoped to a world.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.my_contribution(INT);

CREATE OR REPLACE FUNCTION public.my_contribution(
    p_level    INT,
    p_world_id BIGINT
)
RETURNS INT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(SUM(c.amount), 0)::INT
      FROM public.contributions c
      JOIN public.vessels v ON v.id = c.vessel_id
     WHERE v.level = p_level
       AND v.world_id = p_world_id
       AND c.user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- 4. vessel_contributors() — the roster for the CURRENT generation.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vessel_contributors(
    p_world_id BIGINT DEFAULT NULL,
    p_limit    INT DEFAULT 50
)
RETURNS TABLE (
    out_display_name TEXT,
    out_amount       INT,
    out_is_me        BOOLEAN,
    out_last_at      TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v public.vessels;
BEGIN
    v := public.current_vessel(p_world_id);

    RETURN QUERY
    SELECT
        public.display_name_for(c.user_id),
        SUM(c.amount)::INT,
        (c.user_id = auth.uid()),
        MAX(c.created_at)
      FROM public.contributions c
     WHERE c.vessel_id = v.id
       -- NULL user_id is a pre-auth contribution (user_id is nullable by design).
       -- There is no one to attribute it to, so it is excluded rather than shown
       -- as a mystery participant.
       AND c.user_id IS NOT NULL
     GROUP BY c.user_id
     ORDER BY SUM(c.amount) DESC, MAX(c.created_at) ASC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END;
$$;

COMMENT ON FUNCTION public.vessel_contributors(BIGINT, INT) IS
    'Roster for the open generation: who contributed and how much. Aggregated per user.';

-- ---------------------------------------------------------------------------
-- 5. world_info() — everything the roster header needs, in one round trip.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.world_info(p_world_id BIGINT DEFAULT NULL)
RETURNS TABLE (
    out_world_id     BIGINT,
    out_share_code   TEXT,
    out_display_name TEXT,
    out_is_public    BOOLEAN,
    out_level        INT,
    out_marble_count INT,
    out_contributors INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v public.vessels;
    w public.worlds;
BEGIN
    v := public.current_vessel(p_world_id);
    SELECT * INTO w FROM public.worlds ww WHERE ww.id = v.world_id;

    RETURN QUERY
    SELECT
        w.id,
        w.share_code,
        w.display_name,
        w.is_public,
        v.level,
        v.marble_count,
        (SELECT COUNT(DISTINCT c.user_id)::INT
           FROM public.contributions c
          WHERE c.vessel_id = v.id AND c.user_id IS NOT NULL);
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. set_world_visibility() — OWNER ONLY, proven by bearer token.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_world_visibility(
    p_world_id    BIGINT,
    p_owner_token TEXT,
    p_is_public   BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
-- extensions for digest() (pgcrypto). Same requirement as create_world in 0003.
SET search_path = public, extensions
AS $$
DECLARE
    v_hash TEXT;
BEGIN
    IF p_owner_token IS NULL OR char_length(p_owner_token) < 16 THEN
        RETURN FALSE;
    END IF;

    SELECT w.owner_token_hash INTO v_hash
      FROM public.worlds w WHERE w.id = p_world_id;

    IF v_hash IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Compare hashes, never plaintext. Returns FALSE rather than raising so a
    -- wrong token is indistinguishable from an unknown world to the caller.
    IF v_hash <> encode(digest(p_owner_token, 'sha256'), 'hex') THEN
        RETURN FALSE;
    END IF;

    UPDATE public.worlds
       SET is_public = COALESCE(p_is_public, FALSE)
     WHERE id = p_world_id;

    RETURN TRUE;
END;
$$;

-- Rename is the same capability, so it lives behind the same proof.
CREATE OR REPLACE FUNCTION public.set_world_name(
    p_world_id    BIGINT,
    p_owner_token TEXT,
    p_name        TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_hash  TEXT;
    v_clean TEXT;
BEGIN
    IF p_owner_token IS NULL OR char_length(p_owner_token) < 16 THEN
        RETURN FALSE;
    END IF;

    SELECT w.owner_token_hash INTO v_hash
      FROM public.worlds w WHERE w.id = p_world_id;
    IF v_hash IS NULL
       OR v_hash <> encode(digest(p_owner_token, 'sha256'), 'hex') THEN
        RETURN FALSE;
    END IF;

    v_clean := NULLIF(btrim(COALESCE(p_name, '')), '');
    IF v_clean IS NOT NULL AND char_length(v_clean) > 32 THEN
        v_clean := SUBSTRING(v_clean, 1, 32);
    END IF;

    UPDATE public.worlds SET display_name = v_clean WHERE id = p_world_id;
    RETURN TRUE;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Grants.
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.display_name_for(UUID)                    TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_display_name(TEXT)                    TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_contribution(INT, BIGINT)              TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vessel_contributors(BIGINT, INT)          TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.world_info(BIGINT)                        TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_world_visibility(BIGINT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_world_name(BIGINT, TEXT, TEXT)        TO anon, authenticated;
