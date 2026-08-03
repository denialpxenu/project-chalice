-- 0007_ad_reward_grants_harden.sql
--
-- 0006 created public.ad_reward_grants and enabled RLS with a single SELECT
-- policy. Writes are therefore already denied to clients — RLS with no INSERT
-- policy is deny-by-default.
--
-- BUT the underlying table GRANTs are wide open:
--   anon=arwdDxtm, authenticated=arwdDxtm
-- because Supabase ships `GRANT ALL ON ALL TABLES IN SCHEMA public` defaults.
-- That means RLS is the ONLY thing standing between a client and forging token
-- grants. One future `CREATE POLICY ... FOR ALL USING (true)`, one `ALTER TABLE
-- ... DISABLE ROW LEVEL SECURITY` during debugging, and the ledger is writable
-- by anyone holding the anon key — which is shipped in the app binary.
--
-- Defense in depth: revoke the write grants outright. The SSV Edge Function
-- uses service_role and goes through grant_ad_reward() (SECURITY DEFINER), so
-- nothing legitimate needs client-side write access.
--
-- Idempotent: REVOKE on an absent privilege is a no-op.

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.ad_reward_grants FROM anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.ad_reward_grants FROM authenticated;

-- SELECT stays: the "own ad grants are readable" policy scopes it to
-- user_id = auth.uid(), which is how the client shows reward history.
GRANT SELECT ON public.ad_reward_grants TO anon, authenticated;

-- Belt and braces: the implicit PUBLIC grant on functions is the exact bug
-- 0004 was written to fix. 0006's ACL is already clean
-- ({postgres=X,service_role=X}) but re-assert it so a future CREATE OR REPLACE
-- cannot silently reintroduce PUBLIC execute on the token-minting path.
REVOKE ALL ON FUNCTION public.grant_ad_reward(uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_ad_reward(uuid, text, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.grant_ad_reward(uuid, text, text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.grant_ad_reward(uuid, text, text, text) TO service_role;
