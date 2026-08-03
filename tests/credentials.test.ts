/**
 * Build-time guard: a preview/production build MUST carry Supabase credentials.
 *
 * WHY THIS EXISTS
 * ---------------
 * Build fba6c4e6 shipped the entire multiplayer stack but NO credentials, so it
 * silently ran in solo mode — indistinguishable at a glance from the
 * single-player build. Cause: `.env` is gitignored (correctly), and EAS Build
 * archives from git, so the file was simply absent on the builder. Metro then
 * inlined `process.env.EXPO_PUBLIC_SUPABASE_URL` as undefined.
 *
 * Credentials now live in EAS env vars (`eas env:list --environment preview`).
 * This test fails the build pipeline if they are missing when it matters, so a
 * silently-solo APK can never ship again.
 *
 * Local runs are exempt: developers work offline and `npm test` must not require
 * secrets. The check is enforced when EAS_BUILD_PROFILE is preview/production.
 */

const CREDENTIAL_VARS = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
] as const;

const profile = process.env.EAS_BUILD_PROFILE ?? process.env.APP_VARIANT ?? 'local';
const enforced = profile === 'preview' || profile === 'production';

describe('multiplayer credentials', () => {
  if (!enforced) {
    it(`is not enforced for the "${profile}" profile (solo/offline dev is valid)`, () => {
      expect(enforced).toBe(false);
    });
    return;
  }

  for (const name of CREDENTIAL_VARS) {
    it(`${name} is present for the "${profile}" build`, () => {
      const value = process.env[name];
      expect(typeof value).toBe('string');
      expect((value ?? '').length).toBeGreaterThan(0);
    });
  }

  it('the URL points at a Supabase host', () => {
    expect(process.env.EXPO_PUBLIC_SUPABASE_URL).toMatch(/^https:\/\/[a-z0-9]+\.supabase\.(co|in)$/);
  });

  it('the key is a client-safe key, never a service_role/secret key', () => {
    /**
     * Shipping service_role in a client bundle would grant every installed copy
     * full database write access, bypassing RLS entirely.
     *
     * TWO KEY FORMATS ARE VALID, and this project has now used both:
     *
     *   1. LEGACY JWT  — `eyJ...` with a `role` claim. Must be role=anon.
     *   2. NEW-STYLE   — `sb_publishable_...` (client-safe) vs
     *                    `sb_secret_...` (server-only).
     *
     * The legacy JWTs on this project were DISABLED during a credential
     * rotation, which 401'd every installed build until the EAS env vars were
     * moved to the publishable key. The original version of this test asserted
     * a JWT payload unconditionally, so after that migration it would have
     * FAILED THE BUILD on a perfectly good key — a guard that blocks the fix is
     * worse than no guard.
     */
    const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
    expect(key.length).toBeGreaterThan(0);

    // Never a secret, in either format.
    expect(key).not.toMatch(/^sb_secret_/);

    if (key.startsWith('sb_')) {
      expect(key).toMatch(/^sb_publishable_/);
      return;
    }

    // Legacy JWT: decode and require role=anon.
    const [, payload] = key.split('.');
    expect(payload).toBeTruthy();
    const decoded = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
    expect(decoded.role).toBe('anon');
  });
});
