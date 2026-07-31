-- ============================================================================
-- 0002: fix "column reference level is ambiguous" in contribute_marble()
-- ============================================================================
-- BUG
-- ---
-- contribute_marble() used `RETURNS TABLE (level INT, marble_count INT, ...)`.
-- In plpgsql those OUT parameters are in scope for the WHOLE function body, so
-- `ON CONFLICT (level)` and other bare column references became ambiguous
-- between the OUT parameter and vessels.level:
--
--     ERROR 42702: column reference "level" is ambiguous
--     It could refer to either a PL/pgSQL variable or a table column.
--
-- This only fired on the COMPLETION path (the INSERT ... ON CONFLICT that opens
-- the next generation), which is why small contributions succeeded and the bug
-- would have surfaced only when a level was actually filled.
--
-- FIX
-- ---
-- Prefix the OUT parameters with out_ so they can never collide with a column
-- name, and qualify every column reference. The returned JSON keys are derived
-- from the OUT parameter names, so the client maps them explicitly.
-- ============================================================================

DROP FUNCTION IF EXISTS public.contribute_marble(INT);

CREATE OR REPLACE FUNCTION public.contribute_marble(p_amount INT DEFAULT 1)
RETURNS TABLE (
    out_level          INT,
    out_marble_count   INT,
    out_required_count INT,
    out_completed      BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id       BIGINT;
    v_level    INT;
    v_required INT;
    v_new      INT;
    v_done     BOOLEAN := FALSE;
BEGIN
    -- Clamp: stops a modified client claiming 10^6 marbles in a single call.
    IF p_amount IS NULL OR p_amount < 1 THEN
        p_amount := 1;
    END IF;
    IF p_amount > 50 THEN
        p_amount := 50;
    END IF;

    -- Active generation = lowest level not yet completed. Created if absent.
    SELECT v.id, v.level, v.required_count
      INTO v_id, v_level, v_required
      FROM public.vessels v
     WHERE v.completed_at IS NULL
     ORDER BY v.level ASC
     LIMIT 1;

    IF v_id IS NULL THEN
        SELECT COALESCE(MAX(v.level), 0) + 1 INTO v_level FROM public.vessels v;
        INSERT INTO public.vessels (level, required_count)
        VALUES (v_level, public.required_for_level(v_level))
        ON CONFLICT (level) DO NOTHING;

        SELECT v.id, v.level, v.required_count
          INTO v_id, v_level, v_required
          FROM public.vessels v
         WHERE v.completed_at IS NULL
         ORDER BY v.level ASC
         LIMIT 1;
    END IF;

    -- Atomic increment. The row lock taken by UPDATE ... RETURNING is what makes
    -- simultaneous contributions from many players safe.
    UPDATE public.vessels v
       SET marble_count = v.marble_count + p_amount,
           updated_at   = NOW()
     WHERE v.id = v_id
       AND v.completed_at IS NULL
    RETURNING v.marble_count INTO v_new;

    IF v_new IS NULL THEN
        -- Generation was completed between our SELECT and UPDATE. Retry once
        -- against whatever is now open.
        SELECT v.id, v.level, v.required_count
          INTO v_id, v_level, v_required
          FROM public.vessels v
         WHERE v.completed_at IS NULL
         ORDER BY v.level ASC
         LIMIT 1;

        UPDATE public.vessels v
           SET marble_count = v.marble_count + p_amount,
               updated_at   = NOW()
         WHERE v.id = v_id
           AND v.completed_at IS NULL
        RETURNING v.marble_count INTO v_new;
    END IF;

    INSERT INTO public.contributions (vessel_id, user_id, amount)
    VALUES (v_id, auth.uid(), p_amount);

    -- Seal this generation and open the next.
    IF v_new >= v_required THEN
        UPDATE public.vessels v
           SET completed_at = NOW()
         WHERE v.id = v_id
           AND v.completed_at IS NULL;

        v_done := TRUE;

        INSERT INTO public.vessels (level, required_count)
        VALUES (v_level + 1, public.required_for_level(v_level + 1))
        ON CONFLICT (level) DO NOTHING;
    END IF;

    RETURN QUERY SELECT v_level, v_new, v_required, v_done;
END;
$$;

GRANT EXECUTE ON FUNCTION public.contribute_marble(INT) TO anon, authenticated;

-- Same latent hazard in current_vessel(): it returns SETOF vessels so there are
-- no OUT scalars, but qualify defensively for consistency.
CREATE OR REPLACE FUNCTION public.current_vessel()
RETURNS public.vessels
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v      public.vessels;
    v_next INT;
BEGIN
    SELECT * INTO v
      FROM public.vessels vv
     WHERE vv.completed_at IS NULL
     ORDER BY vv.level ASC
     LIMIT 1;

    IF FOUND THEN
        RETURN v;
    END IF;

    SELECT COALESCE(MAX(vv.level), 0) + 1 INTO v_next FROM public.vessels vv;

    INSERT INTO public.vessels (level, required_count)
    VALUES (v_next, public.required_for_level(v_next))
    ON CONFLICT (level) DO NOTHING;

    SELECT * INTO v
      FROM public.vessels vv
     WHERE vv.completed_at IS NULL
     ORDER BY vv.level ASC
     LIMIT 1;

    RETURN v;
END;
$$;

GRANT EXECUTE ON FUNCTION public.current_vessel() TO anon, authenticated;
