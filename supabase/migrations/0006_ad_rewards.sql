-- ============================================================================
-- 0006: rewarded-ad token grants, server-authoritative
-- ============================================================================
-- WHAT THIS IS FOR
-- ----------------
-- docs/PRODUCT_DECISIONS.md §4 is explicit: ad-reward grants are verified via
-- AdMob SERVER-SIDE VERIFICATION (SSV), never on the client's word. The flow is:
--
--   1. Client shows a rewarded ad (react-native-google-mobile-ads) with a
--      custom_data / user_id it does NOT choose freely -- see §"nonce" below.
--   2. Google calls our SSV endpoint (a Supabase Edge Function) with a signed
--      query string. The Edge Function verifies the RSA-SHA256 signature
--      against Google's rotating public keys.
--   3. ONLY THEN does it call grant_ad_reward() below as service_role.
--
-- The client never touches this function. A client that could call it could
-- mint currency, and tokens are purchasable with real money, so that is a
-- financial control, not a game-balance nicety.
--
-- WHY THE CAP LIVES HERE AND NOT IN THE APP
-- -----------------------------------------
-- src/ads/adPolicy.ts has MAX_ADS_PER_DAY = 5 and it is a UI GATE only: it
-- stops the app burning an impression it will not be paid for. It is stored in
-- AsyncStorage, which a reinstall clears and a rooted device edits, so it caps
-- nothing. This function re-counts the day's grants from the ledger and is the
-- only cap that exists. The duplication is deliberate; if you change one,
-- change both.
--
-- UTC DAY, NOT LOCAL
-- ------------------
-- The window is UTC to match adPolicy.utcDayKey(). A device-local day is
-- farmable by changing the timezone. The client agreeing with the server also
-- means the button is never offered for a view the server will then refuse,
-- which would read to the player as a stolen reward.
--
-- LESSON FROM 0004 APPLIED
-- ------------------------
-- Postgres grants EXECUTE to PUBLIC on every new function. A SECURITY DEFINER
-- function that writes player_tokens MUST therefore be revoked FROM PUBLIC
-- explicitly -- "REVOKE ... FROM anon" is a no-op against an inherited PUBLIC
-- grant. That mistake shipped once already. Revoke from PUBLIC first, then
-- re-grant service_role, or the revoke strips service_role too.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Reward ledger. One row per honoured SSV callback.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ad_reward_grants (
    id          BIGSERIAL PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    -- AdMob's transaction_id from the SSV callback. UNIQUE is the entire
    -- replay defence: Google retries callbacks on non-2xx, and a retried
    -- callback must not pay twice. Idempotency is enforced by the database,
    -- not by application logic that can race with itself.
    transaction_id TEXT NOT NULL,
    amount      INT  NOT NULL,
    -- Kept for forensics: which ad unit, and what the client claimed. Never
    -- trusted for the grant decision itself.
    ad_unit_id  TEXT,
    custom_data TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ad_reward_grants_txn_unique UNIQUE (transaction_id),
    CONSTRAINT ad_reward_amount_sane CHECK (amount > 0 AND amount <= 100)
);

COMMENT ON TABLE public.ad_reward_grants IS
    'One row per honoured AdMob SSV callback. transaction_id UNIQUE prevents replay.';

-- The daily-cap count filters by user and a timestamp range on every call.
CREATE INDEX IF NOT EXISTS ad_reward_grants_user_day_idx
    ON public.ad_reward_grants (user_id, created_at DESC);

ALTER TABLE public.ad_reward_grants ENABLE ROW LEVEL SECURITY;

-- Readable so the app can reconcile its local tally against the truth after a
-- reinstall. No INSERT/UPDATE/DELETE policy: writes go through the RPC only.
DROP POLICY IF EXISTS "own ad grants are readable" ON public.ad_reward_grants;
CREATE POLICY "own ad grants are readable"
    ON public.ad_reward_grants FOR SELECT
    USING (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 2. Economy constants, mirrored from src/ads/adPolicy.ts.
--    IMMUTABLE so the planner can inline them; they are compile-time constants
--    in every meaningful sense.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ad_reward_tokens()
RETURNS INT LANGUAGE sql IMMUTABLE AS $$ SELECT 10 $$;

CREATE OR REPLACE FUNCTION public.max_ads_per_day()
RETURNS INT LANGUAGE sql IMMUTABLE AS $$ SELECT 5 $$;

COMMENT ON FUNCTION public.ad_reward_tokens() IS
    'Tokens per rewarded view. Mirrors AD_REWARD_TOKENS in src/ads/adPolicy.ts.';
COMMENT ON FUNCTION public.max_ads_per_day() IS
    'Rewarded views per UTC day. Mirrors MAX_ADS_PER_DAY in src/ads/adPolicy.ts.';

-- ---------------------------------------------------------------------------
-- 3. Grants honoured for a user in the current UTC day.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ad_grants_today(p_user_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COUNT(*)::INT
      FROM public.ad_reward_grants g
     WHERE g.user_id = p_user_id
       -- Half-open range on a sargable column so the index is usable.
       -- date_trunc('day', created_at) = ... would force a full scan.
       AND g.created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')
       AND g.created_at <  date_trunc('day', NOW() AT TIME ZONE 'UTC')
                            + INTERVAL '1 day';
$$;

-- ---------------------------------------------------------------------------
-- 4. The grant itself. service_role ONLY, called from the SSV Edge Function.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.grant_ad_reward(
    p_user_id        UUID,
    p_transaction_id TEXT,
    p_ad_unit_id     TEXT DEFAULT NULL,
    p_custom_data    TEXT DEFAULT NULL
)
RETURNS TABLE (
    -- `out_` prefix throughout. A RETURNS TABLE OUT param named after a real
    -- column stays in scope for the whole body and raises 42702 (ambiguous
    -- reference) -- this has bitten this schema before.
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
    v_amount    INT := public.ad_reward_tokens();
    v_cap       INT := public.max_ads_per_day();
    v_today     INT;
    v_balance   INT;
    v_inserted  BIGINT;
BEGIN
    IF p_user_id IS NULL OR p_transaction_id IS NULL
       OR length(trim(p_transaction_id)) = 0 THEN
        RETURN QUERY SELECT FALSE, 0, 0, 0, 'bad_request'::TEXT;
        RETURN;
    END IF;

    -- Serialise concurrent callbacks for THIS user only. Without it, two
    -- retries arriving together both read count=4 and both insert, paying 6
    -- views for a cap of 5. A transaction-scoped advisory lock is cheaper than
    -- SERIALIZABLE and does not block other users.
    PERFORM pg_advisory_xact_lock(hashtext('ad_reward:' || p_user_id::TEXT));

    -- Replay check FIRST, and it must be idempotent-success rather than an
    -- error: Google retries until it gets a 2xx, so a duplicate has to return
    -- OK or the endpoint would 500 forever on an already-paid transaction.
    IF EXISTS (SELECT 1 FROM public.ad_reward_grants g
                WHERE g.transaction_id = p_transaction_id) THEN
        SELECT COALESCE(pt.balance, 0) INTO v_balance
          FROM public.player_tokens pt WHERE pt.user_id = p_user_id;
        v_today := public.ad_grants_today(p_user_id);
        RETURN QUERY SELECT FALSE, 0, COALESCE(v_balance, 0),
                            GREATEST(v_cap - v_today, 0), 'duplicate'::TEXT;
        RETURN;
    END IF;

    v_today := public.ad_grants_today(p_user_id);
    IF v_today >= v_cap THEN
        SELECT COALESCE(pt.balance, 0) INTO v_balance
          FROM public.player_tokens pt WHERE pt.user_id = p_user_id;
        RETURN QUERY SELECT FALSE, 0, COALESCE(v_balance, 0), 0, 'capped'::TEXT;
        RETURN;
    END IF;

    -- Ledger row first, so the UNIQUE constraint is the thing that decides
    -- whether payment happens. ON CONFLICT DO NOTHING closes the last race: if
    -- a concurrent transaction inserted the same txn between our check and
    -- here, we get no row back and pay nothing.
    INSERT INTO public.ad_reward_grants
        (user_id, transaction_id, amount, ad_unit_id, custom_data)
    VALUES (p_user_id, p_transaction_id, v_amount, p_ad_unit_id, p_custom_data)
    ON CONFLICT (transaction_id) DO NOTHING
    RETURNING id INTO v_inserted;

    IF v_inserted IS NULL THEN
        SELECT COALESCE(pt.balance, 0) INTO v_balance
          FROM public.player_tokens pt WHERE pt.user_id = p_user_id;
        RETURN QUERY SELECT FALSE, 0, COALESCE(v_balance, 0),
                            GREATEST(v_cap - v_today, 0), 'duplicate'::TEXT;
        RETURN;
    END IF;

    -- Then move the balance. Same UPSERT shape as settle_guesses(): inside
    -- ON CONFLICT ... DO UPDATE the right-hand side uses the BARE table name.
    -- `public.player_tokens.balance` there is a syntax error.
    INSERT INTO public.player_tokens (user_id, balance, earned_total)
    VALUES (p_user_id, v_amount, v_amount)
    ON CONFLICT (user_id) DO UPDATE
        SET balance      = player_tokens.balance + v_amount,
            earned_total = player_tokens.earned_total + v_amount,
            updated_at   = NOW()
    RETURNING balance INTO v_balance;

    RETURN QUERY SELECT TRUE, v_amount, v_balance,
                        GREATEST(v_cap - (v_today + 1), 0), 'granted'::TEXT;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Client-readable quota, so the watch button reflects the SERVER's count
--    rather than a local tally a reinstall wiped.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_ad_quota()
RETURNS TABLE (
    out_used      INT,
    out_cap       INT,
    out_remaining INT,
    out_reward    INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT used,
           public.max_ads_per_day(),
           GREATEST(public.max_ads_per_day() - used, 0),
           public.ad_reward_tokens()
      FROM (SELECT COALESCE(public.ad_grants_today(auth.uid()), 0) AS used) s;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants. See the 0004 lesson: REVOKE FROM PUBLIC first, then re-grant.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.grant_ad_reward(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_ad_reward(UUID, TEXT, TEXT, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_ad_reward(UUID, TEXT, TEXT, TEXT) TO service_role;

-- ad_grants_today takes an arbitrary user_id, so a client call would leak
-- another player's ad activity. Internal + service_role only; clients use
-- my_ad_quota(), which is pinned to auth.uid().
REVOKE ALL ON FUNCTION public.ad_grants_today(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ad_grants_today(UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ad_grants_today(UUID) TO service_role;

-- authenticated only: an anonymous session still has a uid, and anon users are
-- allowed to earn, so anon IS included here deliberately -- Supabase anonymous
-- sign-ins are issued the `authenticated` role, not `anon`. The `anon` role is
-- the pre-login API key identity and has no uid, so it would always read 0.
GRANT EXECUTE ON FUNCTION public.my_ad_quota() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ad_reward_tokens() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.max_ads_per_day() TO anon, authenticated;
