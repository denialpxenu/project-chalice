/**
 * Guard: the Supabase key must be a CURRENTLY VALID key format.
 *
 * ============================================================================
 * WHY THIS TEST EXISTS — A REAL OUTAGE, 2026-08-03
 * ============================================================================
 * Supabase DISABLED this project's legacy `eyJ...` JWT API keys at
 * 05:03 UTC on 2026-08-03. Every request carrying one began returning:
 *
 *   HTTP 401 {"message":"Legacy API keys are disabled"}
 *
 * The EAS environments had already been migrated to `sb_publishable_...`, but
 * the LOCAL `.env` still held the dead legacy JWT. `eas update` bundles on the
 * developer's machine, so Metro inlined the LOCAL value — publishing an OTA
 * that could not reach the backend at all. Symptoms on device:
 *
 *   - "Begin" crashed (the store's connect() path hit 401s)
 *   - "New Vessel" -> CREATE VESSEL showed "Could not reserve a code. Try again."
 *
 * Neither looked like a credentials problem, and the full 704-test suite was
 * green throughout, because nothing asserted the key FORMAT.
 *
 * ============================================================================
 * WHY IT ASSERTS A DENY-LIST, NOT AN ALLOW-LIST
 * ============================================================================
 * `tests/credentials.test.ts` deliberately accepts BOTH key formats, because a
 * credential guard must never block its own remediation — pinning to one format
 * would fail the very build that migrates away from it.
 *
 * That reasoning is still right, so this test does not narrow it. It bans the
 * ONE value now known to be dead. A format guard would have to be rewritten at
 * the next migration; a specific-dead-credential guard never blocks a fix, and
 * can simply be extended if another key is retired.
 */

const DEAD_LEGACY_KEY_SIGNATURE = 'hCGimralgOwMYV9R3';

describe('supabase key is not a retired credential', () => {
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

  it('does not use the legacy JWT disabled on 2026-08-03', () => {
    /**
     * Matched on the signature segment rather than the whole token so the dead
     * credential is not reproduced in full in the repo.
     */
    expect(key).not.toContain(DEAD_LEGACY_KEY_SIGNATURE);
  });

  it('is not a legacy HS256 JWT at all when a key is configured', () => {
    /**
     * Runs only when a key is present: offline/solo development is valid with
     * no credentials, and this must not turn that into a failure.
     *
     * Legacy anon keys were HS256 JWTs, and this project's have been retired.
     * Any `eyJhbGciOiJIUzI1NiI` prefix is therefore now a dead key, not merely
     * an older-but-working format.
     */
    if (key.length === 0) return;
    expect(key.startsWith('eyJhbGciOiJIUzI1NiI')).toBe(false);
  });

  it('never ships a secret key to the client', () => {
    // Unchanged intent from credentials.test.ts, restated because this file is
    // the one that runs on every bundle-affecting change.
    expect(key).not.toMatch(/^sb_secret_/);
  });
});
