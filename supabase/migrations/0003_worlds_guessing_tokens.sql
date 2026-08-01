-- ============================================================================
-- 0003: shareable vessels, pre-level guessing, and the token economy
-- ============================================================================
-- This is the largest migration so far and it rewrites contribute_marble(),
-- the function that caused the 42702 incident in 0002. Three changes are folded
-- into one migration BECAUSE they all touch that function; doing them as three
-- migrations would mean rewriting it three times.
--
--   A. Vessels stop being globally unique per level.
--   B. Vessels carry a server-generated jitter, so the fill target is not a
--      publishable constant.
--   C. Guesses and token balances become server-owned records.
--
-- Idempotent: safe to re-run.
--
-- ============================================================================
-- A. WHY A `worlds` TABLE INSTEAD OF COLUMNS ON `vessels`
-- ============================================================================
-- Today `vessels.level` is UNIQUE, which hard-codes exactly one shared vessel in
-- the entire game. Sharing by code requires many independent vessels.
--
-- The obvious move is to hang share_code / display_name / is_public /
-- owner_token directly on `vessels`. That is wrong, because a vessel row is ONE
-- GENERATION (one level). A lineage advances level 1 -> 2 -> 3 by inserting a
-- NEW vessel row each time. Per-row identity columns would mean:
--
--   - The share code changes every time the group completes a level, breaking
--     every link anyone has posted. Codes are the entire distribution mechanism.
--   - display_name and is_public have to be copied forward on every completion,
--     and any missed copy silently resets a group's name or un-publishes them.
--   - owner_token is a bearer credential; duplicating it per row multiplies the
--     places it can leak from and makes revocation a multi-row update.
--
-- So identity lives on `worlds` (stable, one row per group) and progress lives
-- on `vessels` (one row per level within a world). Uniqueness becomes
-- (world_id, level).
--
-- ============================================================================
-- B. WHY required_count IS NO LONGER DERIVABLE FROM required_for_level()
-- ============================================================================
-- required_for_level() is IMMUTABLE and deterministic: level 7 is always 238.
-- With tokens paid for guess accuracy AND sold for money, a published lookup
-- table would let anyone farm the maximum payout forever. Each vessel now stores
-- a signed `jitter` fraction in [-0.12, +0.12], generated server-side at
-- insert, and required_count = ROUND(nominal * (1 + jitter)).
--
-- required_for_level() is unchanged and remains the NOMINAL base. That matters:
-- tests/levelingParity.test.ts compares it against the TypeScript fillTarget(),
-- and that comparison stays valid precisely because the jitter is stored
-- separately rather than folded into the function.
--
-- The ±12% bound is physical, not aesthetic. Marble radius is derived so the
-- nominal count fills ~72% of interior volume; +12% lands near 81%, under the
-- rim. Overflowing the rim was a real shipped bug (INTERIOR_INSET).
--
-- ============================================================================
-- C. WHY REWARDS ARE COMPUTED SERVER-SIDE ON COMPLETION
-- ============================================================================
-- The alternative is a client "claim my reward" RPC, which means trusting the
-- client's own report of what it guessed and how close it was. Since tokens are
-- purchasable, they are a financial record, so the server computes the payout
-- itself when the vessel completes and credits every guesser atomically in the
-- same transaction. The client wallet in src/game/tokens.ts is a display mirror.
--
-- This requires the bucket ladder in SQL as well as TypeScript. That duplication
-- is a real divergence risk and is covered by a parity test, exactly as the
-- leveling curve is.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 0. Extensions. digest() for owner-token hashing lives in pgcrypto, which
--    Supabase installs into the `extensions` schema, NOT public. The functions
--    below run with `SET search_path = public`, so without extensions on the
--    path digest() resolves to nothing and create_world() fails at runtime --
--    long after this migration reports success.
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;


-- ---------------------------------------------------------------------------
-- 1. worlds — stable per-group identity. One row per shared vessel lineage.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.worlds (
    id           BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    -- Crockford base32, 8 symbols. Generated by the CLIENT (src/net/shareCode.ts)
    -- because it screens for profanity and excludes ambiguous glyphs (I/L/O/U),
    -- neither of which is reasonable to reimplement in plpgsql.
    share_code   TEXT NOT NULL UNIQUE,
    display_name TEXT,
    -- Opt-in only. A public list of user-named vessels is user-generated content
    -- and carries moderation duty, so the default must be false.
    is_public    BOOLEAN NOT NULL DEFAULT FALSE,
    -- Bearer capability: whoever holds it may rename or unpublish this world.
    -- Stored as a SHA-256 hash, never in plaintext. A DB leak then does not hand
    -- an attacker control of every vessel.
    owner_token_hash TEXT,
    owner_id     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT share_code_shape CHECK (share_code ~ '^[0-9A-HJ-KMNP-TV-Z]{8}$'),
    CONSTRAINT display_name_length CHECK (
        display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 32
    )
);

COMMENT ON TABLE public.worlds IS
    'Stable identity for a shared vessel lineage. Progress lives in vessels.';
COMMENT ON COLUMN public.worlds.owner_token_hash IS
    'SHA-256 of the owner bearer token. Never store the token itself.';

CREATE INDEX IF NOT EXISTS worlds_public_idx
    ON public.worlds (is_public, created_at DESC)
    WHERE is_public;

-- ---------------------------------------------------------------------------
-- 2. vessels — add world_id + jitter, and move uniqueness to (world_id, level).
-- ---------------------------------------------------------------------------
ALTER TABLE public.vessels
    ADD COLUMN IF NOT EXISTS world_id BIGINT REFERENCES public.worlds(id) ON DELETE CASCADE;

ALTER TABLE public.vessels
    ADD COLUMN IF NOT EXISTS jitter NUMERIC(4,3) NOT NULL DEFAULT 0;

-- Bound the stored jitter at the schema level. applyJitter() in TypeScript also
-- clamps defensively, but a CHECK means a bad value can never be persisted at
-- all -- an out-of-range jitter would push marbles over the vessel rim.
DO $$
BEGIN
    ALTER TABLE public.vessels
        ADD CONSTRAINT jitter_bounded CHECK (jitter >= -0.12 AND jitter <= 0.12);
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- Backfill: adopt every pre-existing vessel row into one legacy world, so the
-- live vessel and its contribution history survive this migration.
--
-- The sentinel code is 'GEN00001', NOT the obvious 'LEGACY01': Crockford base32
-- EXCLUDES I, L, O and U as visually ambiguous, so 'LEGACY01' fails
-- share_code_shape. The dry run caught this as a 23514 -- worth keeping in mind
-- for any future hand-written code, since 'L' and 'O' are natural to reach for.
INSERT INTO public.worlds (share_code, display_name, is_public)
SELECT 'GEN00001', 'The First Vessel', TRUE
WHERE NOT EXISTS (SELECT 1 FROM public.worlds WHERE share_code = 'GEN00001');

UPDATE public.vessels
   SET world_id = (SELECT id FROM public.worlds WHERE share_code = 'GEN00001')
 WHERE world_id IS NULL;

ALTER TABLE public.vessels ALTER COLUMN world_id SET NOT NULL;

-- Swap the uniqueness constraint. The old one is what forced a single global
-- vessel per level; ON CONFLICT (level) in 0001/0002 depended on it, so every
-- function referencing it is rewritten below.
ALTER TABLE public.vessels DROP CONSTRAINT IF EXISTS vessels_level_key;

DO $$
BEGIN
    ALTER TABLE public.vessels
        ADD CONSTRAINT vessels_world_level_key UNIQUE (world_id, level);
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS vessels_world_open_idx
    ON public.vessels (world_id, level)
    WHERE completed_at IS NULL;

-- ---------------------------------------------------------------------------
-- 3. guesses — one guess per player per vessel, immutable once placed.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guesses (
    id            BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    vessel_id     BIGINT NOT NULL REFERENCES public.vessels(id) ON DELETE CASCADE,
    user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    bucket_index  INT NOT NULL,
    -- Payout, written when the vessel completes. NULL means not yet settled;
    -- the column is what makes settlement idempotent under concurrent
    -- completion attempts.
    awarded       INT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- A guess cannot be revised after the fact, and cannot be placed twice to
    -- cover two buckets. This is the anti-cheat core of the mechanic.
    CONSTRAINT guesses_one_per_player UNIQUE (vessel_id, user_id),
    CONSTRAINT bucket_index_range CHECK (bucket_index BETWEEN 0 AND 6)
);

COMMENT ON TABLE public.guesses IS
    'Pre-level guess of the fill target. One per player per vessel, immutable.';

CREATE INDEX IF NOT EXISTS guesses_vessel_idx ON public.guesses (vessel_id);

-- ---------------------------------------------------------------------------
-- 4. player_tokens — server-authoritative balance.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.player_tokens (
    user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    balance    INT NOT NULL DEFAULT 0,
    -- Lifetime counters, kept separate so purchased and earned tokens can be
    -- told apart. Required for refund handling and for spotting a reward exploit
    -- (earned climbing without matching completions).
    earned_total    INT NOT NULL DEFAULT 0,
    purchased_total INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT balance_non_negative CHECK (balance >= 0)
);

COMMENT ON TABLE public.player_tokens IS
    'Authoritative token balance. Purchasable, so treat as a financial record.';

-- ---------------------------------------------------------------------------
-- 5. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.worlds        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guesses       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_tokens ENABLE ROW LEVEL SECURITY;

-- Worlds are readable when public OR when the reader knows the code. A code
-- lookup goes through an RPC, so direct SELECT only exposes the public list.
DROP POLICY IF EXISTS "public worlds are readable" ON public.worlds;
CREATE POLICY "public worlds are readable"
    ON public.worlds FOR SELECT
    USING (is_public);

-- Guesses are PRIVATE. Seeing others' guesses before the reveal would let a
-- group coordinate to cover all seven buckets and farm a guaranteed payout.
DROP POLICY IF EXISTS "own guesses are readable" ON public.guesses;
CREATE POLICY "own guesses are readable"
    ON public.guesses FOR SELECT
    USING (user_id = auth.uid());

DROP POLICY IF EXISTS "own balance is readable" ON public.player_tokens;
CREATE POLICY "own balance is readable"
    ON public.player_tokens FOR SELECT
    USING (user_id = auth.uid());

-- No INSERT/UPDATE/DELETE policies anywhere. Every mutation goes through a
-- SECURITY DEFINER RPC below. In particular a client must never be able to
-- UPDATE player_tokens.balance.

-- ---------------------------------------------------------------------------
-- 6. Bucket ladder in SQL — mirrors src/game/guessing.ts getBuckets().
--    Divergence here is a payout bug, so tests/guessingParity.test.ts asserts
--    these bounds equal the TypeScript ones across many levels.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guess_buckets(
    p_level           INT,
    p_previous_actual INT
)
RETURNS TABLE (bucket_index INT, bucket_min INT, bucket_max INT)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    bucket_count CONSTANT INT := 7;
    span_low     NUMERIC;
    span_high    NUMERIC;
    i            INT;
    edge_lo      NUMERIC;
    edge_hi      NUMERIC;
    v_min        INT;
    v_max        INT;
    prev_max     INT := 0;
BEGIN
    IF p_level < 2 THEN
        RAISE EXCEPTION 'guess_buckets: level must be >= 2, got %', p_level;
    END IF;
    IF p_previous_actual < 1 THEN
        RAISE EXCEPTION 'guess_buckets: previous_actual must be >= 1, got %',
            p_previous_actual;
    END IF;

    -- Level 2 grows 2.20x from level 1, outside the normal span.
    IF p_level = 2 THEN
        span_low := 1.4; span_high := 3.2;
    ELSE
        span_low := 1.0; span_high := 2.0;
    END IF;

    FOR i IN 0 .. bucket_count - 1 LOOP
        edge_lo := p_previous_actual * span_low
                 * POWER(span_high / span_low, i::NUMERIC / bucket_count);
        edge_hi := p_previous_actual * span_low
                 * POWER(span_high / span_low, (i + 1)::NUMERIC / bucket_count);

        IF i = 0 THEN
            v_min := GREATEST(1, ROUND(edge_lo)::INT);
        ELSE
            v_min := prev_max + 1;
        END IF;
        -- GREATEST keeps every bucket at least one integer wide; at low levels
        -- consecutive rounded edges can otherwise collide and invert.
        v_max := GREATEST(v_min, ROUND(edge_hi)::INT);

        prev_max := v_max;
        RETURN QUERY SELECT i, v_min, v_max;
    END LOOP;
END;
$$;

-- Which bucket a value falls in. Out-of-range values clamp to the end buckets
-- rather than returning NULL: a jittered target landing just outside the ladder
-- must still be scoreable, or a rounding artifact could deny a player a reward.
CREATE OR REPLACE FUNCTION public.bucket_index_for(
    p_level           INT,
    p_previous_actual INT,
    p_value           INT
)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    b RECORD;
    first_min INT;
    last_index INT;
BEGIN
    FOR b IN SELECT * FROM public.guess_buckets(p_level, p_previous_actual) LOOP
        IF first_min IS NULL THEN first_min := b.bucket_min; END IF;
        IF p_value >= b.bucket_min AND p_value <= b.bucket_max THEN
            RETURN b.bucket_index;
        END IF;
        last_index := b.bucket_index;
    END LOOP;

    IF p_value < first_min THEN RETURN 0; END IF;
    RETURN last_index;
END;
$$;

-- Payout by bucket distance. Mirrors REWARD_BY_DISTANCE = [50, 20, 8, 3].
CREATE OR REPLACE FUNCTION public.reward_for_distance(p_distance INT)
RETURNS INT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE p_distance
        WHEN 0 THEN 50
        WHEN 1 THEN 20
        WHEN 2 THEN 8
        WHEN 3 THEN 3
        ELSE 0
    END;
$$;

-- ---------------------------------------------------------------------------
-- 7. new_jitter() — the per-vessel offset.
--    VOLATILE by necessity; every other math function here is IMMUTABLE.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.new_jitter()
RETURNS NUMERIC
LANGUAGE sql
VOLATILE
AS $$
    -- Rounded to 3dp to match vessels.jitter NUMERIC(4,3); rounding at insert
    -- keeps the stored value byte-identical to what the client is told.
    --
    -- The ::NUMERIC cast is REQUIRED, not stylistic. random() returns DOUBLE
    -- PRECISION and Postgres has no round(double precision, integer) -- only
    -- round(numeric, integer). Without the cast this raises 42883 at migration
    -- time. Caught by the dry run.
    SELECT ROUND((((random() * 2) - 1) * 0.12)::NUMERIC, 3);
$$;

-- ---------------------------------------------------------------------------
-- 8. open_vessel() — get or create the open generation for a world.
--    Replaces the ON CONFLICT (level) pattern with (world_id, level).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_vessel(p_world_id BIGINT)
RETURNS public.vessels
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v      public.vessels;
    v_next INT;
    v_jit  NUMERIC;
BEGIN
    SELECT * INTO v
      FROM public.vessels vv
     WHERE vv.world_id = p_world_id
       AND vv.completed_at IS NULL
     ORDER BY vv.level ASC
     LIMIT 1;

    IF FOUND THEN
        RETURN v;
    END IF;

    SELECT COALESCE(MAX(vv.level), 0) + 1 INTO v_next
      FROM public.vessels vv
     WHERE vv.world_id = p_world_id;

    v_jit := public.new_jitter();

    INSERT INTO public.vessels (world_id, level, required_count, jitter)
    VALUES (
        p_world_id,
        v_next,
        GREATEST(1, ROUND(public.required_for_level(v_next) * (1 + v_jit))::INT),
        v_jit
    )
    ON CONFLICT (world_id, level) DO NOTHING;

    -- Lost the insert race against a concurrent caller: re-read rather than
    -- error. Two players opening the same next level simultaneously is the
    -- normal case in a co-op game, not an edge case.
    SELECT * INTO v
      FROM public.vessels vv
     WHERE vv.world_id = p_world_id
       AND vv.completed_at IS NULL
     ORDER BY vv.level ASC
     LIMIT 1;

    RETURN v;
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. create_world() / join_world() / current_vessel()
-- ---------------------------------------------------------------------------
-- The share code and owner token are generated CLIENT-side (secureRandom.ts,
-- which fails closed) and the token is transmitted once, hashed here, and never
-- returned again.
CREATE OR REPLACE FUNCTION public.create_world(
    p_share_code   TEXT,
    p_owner_token  TEXT,
    p_display_name TEXT DEFAULT NULL,
    p_is_public    BOOLEAN DEFAULT FALSE
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
-- extensions is on the path for digest() (pgcrypto). See section 0.
SET search_path = public, extensions
AS $$
DECLARE
    v_id BIGINT;
BEGIN
    IF p_owner_token IS NULL OR char_length(p_owner_token) < 16 THEN
        RAISE EXCEPTION 'owner token too short';
    END IF;

    INSERT INTO public.worlds (
        share_code, display_name, is_public, owner_token_hash, owner_id
    )
    VALUES (
        UPPER(p_share_code),
        p_display_name,
        COALESCE(p_is_public, FALSE),
        encode(digest(p_owner_token, 'sha256'), 'hex'),
        auth.uid()
    )
    RETURNING id INTO v_id;

    -- Open level 1 immediately so the creator has somewhere to drop.
    PERFORM public.open_vessel(v_id);
    RETURN v_id;
END;
$$;

-- Resolve a share code. SECURITY DEFINER so a non-public world is reachable by
-- code without exposing the whole table through RLS.
CREATE OR REPLACE FUNCTION public.join_world(p_share_code TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id BIGINT;
BEGIN
    SELECT w.id INTO v_id
      FROM public.worlds w
     WHERE w.share_code = UPPER(TRIM(p_share_code));

    IF v_id IS NULL THEN
        RAISE EXCEPTION 'no such vessel code';
    END IF;

    PERFORM public.open_vessel(v_id);
    RETURN v_id;
END;
$$;

-- Backward-compatible: no argument means the legacy world, so existing clients
-- keep working through the rollout. OTA and binary versions coexist in the wild,
-- so an old client MUST NOT break the moment this migration lands.
--
-- The explicit DROP is essential. `CREATE OR REPLACE FUNCTION
-- current_vessel(p_world_id BIGINT DEFAULT NULL)` does NOT replace the zero-arg
-- current_vessel() from 0001/0002 -- a different argument list is a different
-- function, so both would exist. A no-arg call then matches BOTH (the new one
-- via its default) and Postgres raises:
--
--     ERROR 42725: function public.current_vessel() is not unique
--
-- which is worse than the incompatibility this default was added to avoid: it
-- breaks every client, old and new. The dry run caught this. Same reason 0002
-- dropped contribute_marble(INT) before recreating it.
DROP FUNCTION IF EXISTS public.current_vessel();

CREATE OR REPLACE FUNCTION public.current_vessel(p_world_id BIGINT DEFAULT NULL)
RETURNS public.vessels
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_world BIGINT := p_world_id;
BEGIN
    IF v_world IS NULL THEN
        SELECT w.id INTO v_world
          FROM public.worlds w
         WHERE w.share_code = 'GEN00001';
    END IF;

    RETURN public.open_vessel(v_world);
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. submit_guess() — place an immutable guess on the open vessel.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_guess(
    p_bucket_index INT,
    p_world_id     BIGINT DEFAULT NULL
)
RETURNS TABLE (
    out_vessel_id BIGINT,
    out_level     INT,
    out_accepted  BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v      public.vessels;
    v_uid  UUID := auth.uid();
    v_ins  BIGINT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'must be signed in to guess';
    END IF;
    IF p_bucket_index IS NULL OR p_bucket_index < 0 OR p_bucket_index > 6 THEN
        RAISE EXCEPTION 'bucket_index out of range: %', p_bucket_index;
    END IF;

    v := public.current_vessel(p_world_id);

    -- A guess placed after marbles are already in would be informed by the
    -- visible fill level, so guessing closes once the vessel is non-empty.
    IF v.marble_count > 0 THEN
        RETURN QUERY SELECT v.id, v.level, FALSE;
        RETURN;
    END IF;

    INSERT INTO public.guesses (vessel_id, user_id, bucket_index)
    VALUES (v.id, v_uid, p_bucket_index)
    ON CONFLICT (vessel_id, user_id) DO NOTHING
    RETURNING id INTO v_ins;

    -- DO NOTHING means a guess already existed. Report not-accepted rather than
    -- overwriting: the immutability of a placed guess is the anti-cheat.
    RETURN QUERY SELECT v.id, v.level, (v_ins IS NOT NULL);
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. settle_guesses() — pay out every guess on a completed vessel.
--     Called from contribute_marble() inside the completion transaction.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_guesses(p_vessel_id BIGINT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_level    INT;
    v_world    BIGINT;
    v_required INT;
    v_prev     INT;
    g          RECORD;
    v_actual_i INT;
    v_award    INT;
BEGIN
    SELECT v.level, v.world_id, v.required_count
      INTO v_level, v_world, v_required
      FROM public.vessels v WHERE v.id = p_vessel_id;

    -- Level 1 has no previous level to anchor a ladder on, so it is never
    -- guessable and there is nothing to settle.
    IF v_level IS NULL OR v_level < 2 THEN
        RETURN;
    END IF;

    SELECT v.required_count INTO v_prev
      FROM public.vessels v
     WHERE v.world_id = v_world AND v.level = v_level - 1;

    -- Fall back to the nominal target if the previous row is missing (possible
    -- for the legacy world, whose early levels predate this schema). Without
    -- this, settlement would raise and roll back the player's contribution --
    -- losing a marble drop to a bookkeeping problem.
    IF v_prev IS NULL THEN
        v_prev := public.required_for_level(v_level - 1);
    END IF;

    v_actual_i := public.bucket_index_for(v_level, v_prev, v_required);

    -- `awarded IS NULL` makes this idempotent: two concurrent callers reaching
    -- the completion branch cannot double-pay. FOR UPDATE SKIP LOCKED means the
    -- loser skips rows the winner is already settling instead of blocking.
    FOR g IN
        SELECT gg.id, gg.user_id, gg.bucket_index
          FROM public.guesses gg
         WHERE gg.vessel_id = p_vessel_id
           AND gg.awarded IS NULL
         FOR UPDATE SKIP LOCKED
    LOOP
        v_award := public.reward_for_distance(ABS(v_actual_i - g.bucket_index));

        UPDATE public.guesses SET awarded = v_award WHERE id = g.id;

        -- ON CONFLICT DO UPDATE: the SET targets must be UNQUALIFIED, and the
        -- right-hand references use the bare table name (`player_tokens.x`).
        -- A schema-qualified `public.player_tokens.x` is a syntax error here.
        INSERT INTO public.player_tokens (user_id, balance, earned_total)
        VALUES (g.user_id, v_award, v_award)
        ON CONFLICT (user_id) DO UPDATE
            SET balance      = player_tokens.balance + v_award,
                earned_total = player_tokens.earned_total + v_award,
                updated_at   = NOW();
    END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 12. contribute_marble() — rewritten for worlds, jitter, and settlement.
--     Keeps the out_ prefixes from 0002: plpgsql OUT params stay in scope for
--     the whole body, and a param named `level` made ON CONFLICT ambiguous
--     (42702). Do not rename these back.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.contribute_marble(INT);

CREATE OR REPLACE FUNCTION public.contribute_marble(
    p_amount   INT DEFAULT 1,
    p_world_id BIGINT DEFAULT NULL
)
RETURNS TABLE (
    out_level          INT,
    out_marble_count   INT,
    out_required_count INT,
    out_completed      BOOLEAN,
    out_vessel_id      BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v          public.vessels;
    v_id       BIGINT;
    v_level    INT;
    v_required INT;
    v_new      INT;
    v_done     BOOLEAN := FALSE;
BEGIN
    -- Clamp: stops a modified client claiming 10^6 marbles in a single call.
    IF p_amount IS NULL OR p_amount < 1 THEN p_amount := 1; END IF;
    IF p_amount > 50 THEN p_amount := 50; END IF;

    v := public.current_vessel(p_world_id);
    v_id := v.id; v_level := v.level; v_required := v.required_count;

    UPDATE public.vessels vv
       SET marble_count = vv.marble_count + p_amount,
           updated_at   = NOW()
     WHERE vv.id = v_id
       AND vv.completed_at IS NULL
    RETURNING vv.marble_count INTO v_new;

    IF v_new IS NULL THEN
        -- Completed between our read and write. Retry once against whatever is
        -- open now, refreshing level/required too -- 0002 refreshed those, and
        -- omitting them would report the previous level's numbers.
        v := public.open_vessel(v.world_id);
        v_id := v.id; v_level := v.level; v_required := v.required_count;

        UPDATE public.vessels vv
           SET marble_count = vv.marble_count + p_amount,
               updated_at   = NOW()
         WHERE vv.id = v_id
           AND vv.completed_at IS NULL
        RETURNING vv.marble_count INTO v_new;
    END IF;

    INSERT INTO public.contributions (vessel_id, user_id, amount)
    VALUES (v_id, auth.uid(), p_amount);

    IF v_new >= v_required THEN
        UPDATE public.vessels vv
           SET completed_at = NOW()
         WHERE vv.id = v_id
           AND vv.completed_at IS NULL;

        -- Only the caller that actually flipped completed_at settles and opens
        -- the next generation, so concurrent finishers do not double-settle.
        IF FOUND THEN
            v_done := TRUE;
            PERFORM public.settle_guesses(v_id);
            PERFORM public.open_vessel(v.world_id);
        END IF;
    END IF;

    RETURN QUERY SELECT v_level, v_new, v_required, v_done, v_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 13. Read RPCs for the client
-- ---------------------------------------------------------------------------
-- The ladder to show before a level, plus whether this player already guessed.
CREATE OR REPLACE FUNCTION public.guess_options(p_world_id BIGINT DEFAULT NULL)
RETURNS TABLE (
    out_level        INT,
    out_bucket_index INT,
    out_bucket_min   INT,
    out_bucket_max   INT,
    out_already      BOOLEAN,
    out_open         BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v       public.vessels;
    v_prev  INT;
    v_has   BOOLEAN;
BEGIN
    v := public.current_vessel(p_world_id);

    IF v.level < 2 THEN
        RETURN;  -- level 1 has no anchor, so it is not guessable
    END IF;

    SELECT vv.required_count INTO v_prev
      FROM public.vessels vv
     WHERE vv.world_id = v.world_id AND vv.level = v.level - 1;
    IF v_prev IS NULL THEN
        v_prev := public.required_for_level(v.level - 1);
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.guesses g
         WHERE g.vessel_id = v.id AND g.user_id = auth.uid()
    ) INTO v_has;

    RETURN QUERY
    SELECT v.level, b.bucket_index, b.bucket_min, b.bucket_max, v_has,
           (v.marble_count = 0)
      FROM public.guess_buckets(v.level, v_prev) b;
END;
$$;

-- The reveal. Deliberately refuses to disclose required_count until the vessel
-- is complete: returning it earlier would hand the client the answer it is
-- supposed to be guessing.
CREATE OR REPLACE FUNCTION public.guess_result(p_vessel_id BIGINT)
RETURNS TABLE (
    out_revealed   BOOLEAN,
    out_actual     INT,
    out_guessed    INT,
    out_actual_idx INT,
    out_awarded    INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v       public.vessels;
    v_prev  INT;
    v_gi    INT;
    v_aw    INT;
BEGIN
    SELECT * INTO v FROM public.vessels vv WHERE vv.id = p_vessel_id;
    IF NOT FOUND OR v.completed_at IS NULL THEN
        RETURN QUERY SELECT FALSE, NULL::INT, NULL::INT, NULL::INT, NULL::INT;
        RETURN;
    END IF;

    SELECT g.bucket_index, g.awarded INTO v_gi, v_aw
      FROM public.guesses g
     WHERE g.vessel_id = p_vessel_id AND g.user_id = auth.uid();

    SELECT vv.required_count INTO v_prev
      FROM public.vessels vv
     WHERE vv.world_id = v.world_id AND vv.level = v.level - 1;
    IF v_prev IS NULL AND v.level >= 2 THEN
        v_prev := public.required_for_level(v.level - 1);
    END IF;

    RETURN QUERY SELECT
        TRUE,
        v.required_count,
        v_gi,
        CASE WHEN v_prev IS NULL THEN NULL
             ELSE public.bucket_index_for(v.level, v_prev, v.required_count) END,
        v_aw;
END;
$$;

CREATE OR REPLACE FUNCTION public.my_tokens()
RETURNS INT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (SELECT pt.balance FROM public.player_tokens pt
          WHERE pt.user_id = auth.uid()), 0)::INT;
$$;

-- Opt-in public vessel list for the browse UI.
CREATE OR REPLACE FUNCTION public.public_worlds(p_limit INT DEFAULT 20)
RETURNS TABLE (
    out_share_code   TEXT,
    out_display_name TEXT,
    out_level        INT,
    out_marble_count INT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT w.share_code, w.display_name, v.level, v.marble_count
      FROM public.worlds w
      JOIN public.vessels v
        ON v.world_id = w.id AND v.completed_at IS NULL
     WHERE w.is_public
     ORDER BY v.level DESC, v.marble_count DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
$$;

-- ---------------------------------------------------------------------------
-- 14. Grants. Note NO grant on settle_guesses or new_jitter: settlement is an
--     internal step of contribute_marble(), and an exposed new_jitter() would
--     let a client sample the RNG.
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.current_vessel(BIGINT)          TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.contribute_marble(INT, BIGINT)  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_vessel(BIGINT)             TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_world(TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_world(TEXT)                TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_guess(INT, BIGINT)       TO authenticated;
GRANT EXECUTE ON FUNCTION public.guess_options(BIGINT)           TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guess_result(BIGINT)            TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guess_buckets(INT, INT)         TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bucket_index_for(INT, INT, INT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reward_for_distance(INT)        TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_tokens()                     TO authenticated;
GRANT EXECUTE ON FUNCTION public.public_worlds(INT)              TO anon, authenticated;

REVOKE ALL ON FUNCTION public.settle_guesses(BIGINT) FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.new_jitter()           FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 15. Realtime for the new table set.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.worlds;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
