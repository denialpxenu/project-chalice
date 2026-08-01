-- ============================================================================
-- 0004: revoke PUBLIC execute on privileged functions
-- ============================================================================
-- BUG FOUND BY POST-APPLY VERIFICATION
-- ------------------------------------
-- 0003 ended with:
--
--     REVOKE ALL ON FUNCTION public.settle_guesses(BIGINT) FROM anon, authenticated;
--     REVOKE ALL ON FUNCTION public.new_jitter()           FROM anon, authenticated;
--
-- Those were NO-OPS, and verification caught it:
--
--     has_function_privilege('anon', 'public.settle_guesses(bigint)', 'EXECUTE')
--       -> TRUE
--
-- Postgres grants EXECUTE to the PSEUDO-ROLE `PUBLIC` on every newly created
-- function by default. `anon` therefore never held a *direct* grant to revoke --
-- it inherited access through PUBLIC. The ACL made this explicit:
--
--     {=X/postgres, postgres=X/postgres, service_role=X/postgres}
--      ^^^ the empty grantee before "=X" IS PUBLIC
--
-- WHY IT MATTERS
-- --------------
-- Both functions were meant to be internal:
--
--   settle_guesses(vessel_id) is SECURITY DEFINER and writes player_tokens.
--     Callable by anon, it mints tokens. It is idempotent per guess row
--     (`awarded IS NULL`), which limits the damage, but it also lets a caller
--     force settlement of a vessel at a chosen moment.
--
--   new_jitter() exposes the RNG that hides the fill target. A client able to
--     call it repeatedly can characterise the distribution, and since it is the
--     only thing standing between a published lookup table and a guaranteed
--     max-payout guess, that undermines the whole mechanic -- and tokens are
--     purchasable, so this is an economy exploit.
--
-- THE FIX
-- -------
-- Revoke from PUBLIC explicitly. Note the ORDER: revoke from PUBLIC first, then
-- re-grant to the roles that legitimately need it, otherwise the revoke strips
-- service_role too.
--
-- LESSON FOR FUTURE MIGRATIONS
-- ----------------------------
-- "REVOKE ... FROM anon" does NOT make a function private. Any new
-- SECURITY DEFINER function that should not be client-callable needs
-- REVOKE ALL ... FROM PUBLIC, and a has_function_privilege() assertion in
-- scripts/verify_*.js. Do not assume a revoke worked -- verify it.
-- ============================================================================

REVOKE ALL ON FUNCTION public.settle_guesses(BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.new_jitter()           FROM PUBLIC;

-- Belt and braces: also drop any direct grants, in case a later migration adds one.
REVOKE ALL ON FUNCTION public.settle_guesses(BIGINT) FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.new_jitter()           FROM anon, authenticated;

-- service_role (used by trusted server-side jobs) keeps access. contribute_marble()
-- calls settle_guesses() internally and runs as SECURITY DEFINER owned by postgres,
-- so it is unaffected by these revokes.
GRANT EXECUTE ON FUNCTION public.settle_guesses(BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.new_jitter()           TO service_role;
