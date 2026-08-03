-- ============================================================================
-- 0008: bind ad rewards to a SERVER-ISSUED nonce
-- ============================================================================
-- THE HOLE IN 0006
-- ----------------
-- grant_ad_reward(p_user_id, ...) took the beneficiary from the SSV callback's
-- `user_id` query param. That param originates from
-- `setServerSideVerificationOptions({ userId })`, which executes on the
-- player's device. It is attacker-controlled. Two exploits:
--
--   1. Name any beneficiary -- credit an alt account, or a victim.
--   2. Defeat the daily cap outright. The cap is counted per user_id
--      (ad_grants_today(p_user_id)). A fresh uuid per view always reads
--      "0 grants today", so MAX_ADS_PER_DAY = 5 becomes unbounded. Tokens are
--      purchasable with real money, so this is a financial control, not
--      balance tuning.
--
-- THE FIX
-- -------
-- A single-use reward TICKET. The client calls open_ad_reward_ticket(), which
-- is pinned to auth.uid() and mints a random nonce server-side. The client
-- passes the nonce as the SSV userId. The callback carries the nonce, and
-- grant_ad_reward() RESOLVES the user from the ticket table -- it no longer
-- accepts a user id from the caller at all.
--
-- WHY THE OLD SIGNATURE IS DROPPED, NOT KEPT
-- ------------------------------------------
-- Leaving grant_ad_reward(UUID, TEXT, TEXT, TEXT) in place would leave the
-- vulnerable path callable by service_role, so a stale deploy of the Edge
-- Function would silently keep using it. Overloads make that failure mode
-- invisible. It is dropped so a stale function errors loudly instead.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Reward tickets. One row per "player is about to watch an ad".
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ad_reward_tickets (
    -- The nonce IS the primary key: it is what arrives in the callback.
    nonce       TEXT PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Set when an SSV callback consumes it. Single-use: a consumed ticket
    -- cannot be replayed for a second grant even before it expires.
    consumed_at TIMESTAMPTZ,
    CONSTRAINT ad_reward_ticket_nonce_shape
        -- Mirrors NONCE_PREFIX + NONCE_BYTES*2 in src/ads/ssvIdentity.ts.
        -- Enforced in the schema so a malformed nonce can never be stored and
        -- then fail to match at redemption time.
        CHECK (nonce ~ '^rw_[0-9a-f]{64}$')
);

COMMENT ON TABLE public.ad_reward_tickets IS
    'Server-issued single-use nonces binding an SSV callback to auth.uid(). '
    'The client never chooses the reward beneficiary.';

-- Redemption looks up unconsumed tickets; expiry sweeps by age.
CREATE INDEX IF NOT EXISTS ad_reward_tickets_user_idx
    ON public.ad_reward_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ad_reward_tickets_open_idx
    ON public.ad_reward_tickets (created_at)
    WHERE consumed_at IS NULL;

ALTER TABLE public.ad_reward_tickets ENABLE ROW LEVEL SECURITY;
-- No policy at all: clients have no business reading the nonce->user mapping,
-- and enumerating open nonces would let one player redeem another's ticket.
-- Access is exclusively via the two SECURITY DEFINER functions below.

REVOKE ALL ON public.ad_reward_tickets FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Ticket lifetime. Long enough to watch an ad and for Google to call back,
--    short enough that a leaked nonce is near-worthless.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ad_ticket_ttl()
RETURNS INTERVAL LANGUAGE sql IMMUTABLE AS $$ SELECT INTERVAL '2 hours' $$;

COMMENT ON FUNCTION public.ad_ticket_ttl() IS
    'Reward ticket validity window. Google SSV callbacks normally arrive in '
    'seconds; 2h absorbs retries and clock skew without leaving nonces useful.';

-- ---------------------------------------------------------------------------
-- 3. Open a ticket. Pinned to auth.uid() -- takes NO user argument, which is
--    the entire point.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_ad_reward_ticket()
RETURNS TABLE (
    out_nonce     TEXT,
    out_remaining INT,
    out_reason    TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid    UUID := auth.uid();
    v_cap    INT  := public.max_ads_per_day();
    v_today  INT;
    v_nonce  TEXT;
BEGIN
    -- No session, no ticket. anon (the pre-login API identity) has no uid.
    IF v_uid IS NULL THEN
        RETURN QUERY SELECT NULL::TEXT, 0, 'unauthenticated'::TEXT;
        RETURN;
    END IF;

    -- Refuse up front when the player is already capped, so we do not hand out
    -- a ticket for an impression we will not pay. The authoritative cap check
    -- still happens at redemption -- this one is a courtesy that keeps the UI
    -- honest.
    v_today := public.ad_grants_today(v_uid);
    IF v_today >= v_cap THEN
        RETURN QUERY SELECT NULL::TEXT, 0, 'capped'::TEXT;
        RETURN;
    END IF;

    -- 32 bytes of hex, matching NONCE_BYTES in src/ads/ssvIdentity.ts.
    --
    -- gen_random_uuid() rather than pgcrypto's gen_random_bytes(): pgcrypto
    -- lives in the `extensions` schema on Supabase, and this function is
    -- `SET search_path = public`, so gen_random_bytes() is not resolvable here.
    -- Schema-qualifying it would couple the migration to where the extension
    -- happens to be installed. gen_random_uuid() is Postgres CORE (13+) and
    -- always resolvable.
    --
    -- Two v4 uuids = 2 x 122 bits of CSPRNG entropy, hex-encoded to exactly 64
    -- chars after stripping dashes. Far beyond brute-force range for a value
    -- that also expires in 2 hours and is single-use.
    v_nonce := 'rw_'
        || replace(gen_random_uuid()::TEXT, '-', '')
        || replace(gen_random_uuid()::TEXT, '-', '');

    INSERT INTO public.ad_reward_tickets (nonce, user_id)
    VALUES (v_nonce, v_uid);

    -- Opportunistic GC. Cheap (partial index) and avoids needing a cron job for
    -- a table that would otherwise grow without bound.
    DELETE FROM public.ad_reward_tickets t
     WHERE t.created_at < NOW() - (public.ad_ticket_ttl() * 12);

    RETURN QUERY SELECT v_nonce, GREATEST(v_cap - v_today, 0), 'ok'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.open_ad_reward_ticket() FROM PUBLIC;
-- Supabase anonymous sign-ins get the `authenticated` role; the `anon` role has
-- no uid and would always hit the 'unauthenticated' branch. See 0006 §6.
GRANT EXECUTE ON FUNCTION public.open_ad_reward_ticket() TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Redeem. Resolves the beneficiary from the NONCE.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.grant_ad_reward(UUID, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.grant_ad_reward(
    p_nonce          TEXT,
    p_transaction_id TEXT,
    p_ad_unit_id     TEXT DEFAULT NULL,
    p_custom_data    TEXT DEFAULT NULL
)
RETURNS TABLE (
    -- `out_` prefix throughout: a RETURNS TABLE OUT param named after a real
    -- column stays in scope for the whole body and raises 42702. Bitten before.
    out_granted   BOOLEAN,
    out_amount    INT,
    out_balance   INT,
    out_remaining INT,
    out_reason    TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_amount   INT := public.ad_reward_tokens();
    v_cap      INT := public.max_ads_per_day();
    v_uid      UUID;
    v_today    INT;
    v_balance  INT;
    v_inserted BIGINT;
BEGIN
    IF p_nonce IS NULL OR p_transaction_id IS NULL
       OR length(trim(p_transaction_id)) = 0 THEN
        RETURN QUERY SELECT FALSE, 0, 0, 0, 'bad_request'::TEXT;
        RETURN;
    END IF;

    -- Serialise on the NONCE before touching it, so two concurrent callbacks
    -- for the same ticket cannot both see it unconsumed.
    PERFORM pg_advisory_xact_lock(hashtext('ad_ticket:' || p_nonce));

    -- Resolve the beneficiary. FOR UPDATE so the consume below is atomic with
    -- this read.
    SELECT t.user_id INTO v_uid
      FROM public.ad_reward_tickets t
     WHERE t.nonce = p_nonce
       AND t.consumed_at IS NULL
       AND t.created_at > NOW() - public.ad_ticket_ttl()
       FOR UPDATE;

    IF v_uid IS NULL THEN
        -- Unknown, expired, or already-consumed ticket. Terminal: the Edge
        -- Function returns 200 for this so Google stops retrying. A forged
        -- nonce lands here, which is the point.
        RETURN QUERY SELECT FALSE, 0, 0, 0, 'invalid_ticket'::TEXT;
        RETURN;
    END IF;

    -- Replay check on the AdMob transaction, independent of the ticket.
    -- Idempotent-success, not an error: Google retries until 2xx.
    IF EXISTS (SELECT 1 FROM public.ad_reward_grants g
                WHERE g.transaction_id = p_transaction_id) THEN
        SELECT COALESCE(pt.balance, 0) INTO v_balance
          FROM public.player_tokens pt WHERE pt.user_id = v_uid;
        v_today := public.ad_grants_today(v_uid);
        RETURN QUERY SELECT FALSE, 0, COALESCE(v_balance, 0),
                            GREATEST(v_cap - v_today, 0), 'duplicate'::TEXT;
        RETURN;
    END IF;

    -- Cap is now counted against the RESOLVED user, so it is real.
    v_today := public.ad_grants_today(v_uid);
    IF v_today >= v_cap THEN
        -- Consume the ticket anyway: it was spent on a view we will not pay,
        -- and leaving it open invites retry loops.
        UPDATE public.ad_reward_tickets
           SET consumed_at = NOW() WHERE nonce = p_nonce;
        SELECT COALESCE(pt.balance, 0) INTO v_balance
          FROM public.player_tokens pt WHERE pt.user_id = v_uid;
        RETURN QUERY SELECT FALSE, 0, COALESCE(v_balance, 0), 0, 'capped'::TEXT;
        RETURN;
    END IF;

    -- Single-use: burn the ticket in the same transaction as the grant.
    UPDATE public.ad_reward_tickets
       SET consumed_at = NOW() WHERE nonce = p_nonce;

    -- Ledger first: the UNIQUE constraint on transaction_id is what decides
    -- whether payment happens. ON CONFLICT DO NOTHING closes the last race.
    INSERT INTO public.ad_reward_grants
        (user_id, transaction_id, amount, ad_unit_id, custom_data)
    VALUES (v_uid, p_transaction_id, v_amount, p_ad_unit_id, p_custom_data)
    ON CONFLICT (transaction_id) DO NOTHING
    RETURNING id INTO v_inserted;

    IF v_inserted IS NULL THEN
        SELECT COALESCE(pt.balance, 0) INTO v_balance
          FROM public.player_tokens pt WHERE pt.user_id = v_uid;
        RETURN QUERY SELECT FALSE, 0, COALESCE(v_balance, 0),
                            GREATEST(v_cap - v_today, 0), 'duplicate'::TEXT;
        RETURN;
    END IF;

    -- Then move the balance. Inside ON CONFLICT ... DO UPDATE the right-hand
    -- side uses the BARE table name; `public.player_tokens.balance` is a syntax
    -- error there.
    INSERT INTO public.player_tokens (user_id, balance, earned_total)
    VALUES (v_uid, v_amount, v_amount)
    ON CONFLICT (user_id) DO UPDATE
        SET balance      = player_tokens.balance + v_amount,
            earned_total = player_tokens.earned_total + v_amount,
            updated_at   = NOW()
    RETURNING balance INTO v_balance;

    RETURN QUERY SELECT TRUE, v_amount, v_balance,
                        GREATEST(v_cap - (v_today + 1), 0), 'granted'::TEXT;
END;
$$;

-- See the 0004 lesson: REVOKE FROM PUBLIC first, then re-grant service_role,
-- or the revoke strips service_role too.
REVOKE ALL ON FUNCTION public.grant_ad_reward(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_ad_reward(TEXT, TEXT, TEXT, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_ad_reward(TEXT, TEXT, TEXT, TEXT) TO service_role;
