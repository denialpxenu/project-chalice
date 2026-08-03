/**
 * The SSV user_id must NOT be client-chosen.
 *
 * THE HOLE THIS CLOSES
 * --------------------
 * AdMob's SSV callback carries whatever `userId` the client passed to
 * `setServerSideVerificationOptions({ userId })`. That call happens in the app,
 * on the player's device, in a process they control. A patched APK can set it to
 * ANY value. Two consequences, both financial:
 *
 *   1. Credit another account. Set userId to a victim's uuid and the tokens land
 *      in their wallet -- or, far more usefully, set it to your OWN alt account
 *      and farm.
 *   2. Defeat the daily cap entirely. grant_ad_reward()'s cap is counted
 *      per-user_id (`ad_grants_today(p_user_id)`). A fresh uuid per view has
 *      zero grants today, so every view is under the cap. MAX_ADS_PER_DAY = 5
 *      becomes unbounded, and tokens are purchasable with real money.
 *
 * The fix is a SERVER-ISSUED NONCE: the client asks the server to open a reward
 * ticket, the server mints a random id bound to auth.uid(), and the client
 * passes THAT as the SSV userId. The nonce is unguessable and already tied to a
 * verified session, so the client never names the beneficiary.
 *
 * These tests pin the invariant at the boundary where it is checkable: the
 * client module must never pass a caller-supplied user id, and the redemption
 * path must resolve the beneficiary from the nonce rather than the callback.
 */

import { ssvUserIdFor, assertNonceShape, NONCE_BYTES } from './ssvIdentity';

describe('SSV identity binding', () => {
  it('rejects anything that is not a server-issued nonce', () => {
    // A raw uuid is exactly what an attacker would supply: it is well-formed,
    // so shape validation alone must not be what distinguishes it. We require
    // the server's prefix, which a client cannot mint because the random half
    // is generated and stored server-side.
    expect(() => assertNonceShape('11111111-2222-3333-4444-555555555555')).toThrow(
      /not a server-issued/i,
    );
    expect(() => assertNonceShape('')).toThrow();
    expect(() => assertNonceShape(undefined as unknown as string)).toThrow();
  });

  it('accepts a well-formed server nonce', () => {
    const good = `rw_${'a'.repeat(NONCE_BYTES * 2)}`;
    expect(() => assertNonceShape(good)).not.toThrow();
  });

  it('rejects a nonce with a non-hex body', () => {
    // Guards against a caller stuffing a uuid or an email behind the prefix.
    expect(() => assertNonceShape(`rw_${'z'.repeat(NONCE_BYTES * 2)}`)).toThrow(/hex/i);
  });

  it('rejects a truncated nonce', () => {
    // A short nonce is brute-forceable; length is a security property here.
    expect(() => assertNonceShape('rw_abcd')).toThrow(/length/i);
  });

  it('ssvUserIdFor passes the nonce through unchanged', () => {
    // It must be the EXACT string the server stored -- any normalisation
    // (casing, trimming) would make the server-side lookup miss and silently
    // drop every reward.
    const nonce = `rw_${'0123456789abcdef'.repeat(NONCE_BYTES * 2 / 16)}`;
    expect(ssvUserIdFor(nonce)).toBe(nonce);
  });

  it('ssvUserIdFor refuses a raw user id', () => {
    // The regression that matters: if someone "simplifies" this back to
    // passing session.user.id, this test fails.
    expect(() => ssvUserIdFor('11111111-2222-3333-4444-555555555555')).toThrow(
      /not a server-issued/i,
    );
  });
});

describe('rewardedAd module does not choose the beneficiary', () => {
  it('never derives the SSV id from a session or user object', () => {
    // Static assertion: the ad module may PASS THROUGH an ssvUserId supplied by
    // the caller (which rewardedFlow obtains from the server and validates via
    // ssvUserIdFor), but it must never source that value from a session/user
    // object itself. Grepping is crude, but it is the only way to catch a future
    // edit that reintroduces client-chosen identity without going through
    // ssvIdentity.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs') as typeof import('fs');
    const src = fs.readFileSync(require.resolve('./rewardedAd.ts'), 'utf8');

    // Strip comments: the header legitimately discusses user identity.
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

    // No reading identity off a session/user/auth object.
    expect(code).not.toMatch(/\buser\.id\b/);
    expect(code).not.toMatch(/\bsession\b/);
    expect(code).not.toMatch(/getUser|auth\./);

    // Every `userId:` must be fed by the caller-supplied ssvUserId and nothing
    // else. This is the assertion that actually pins the invariant.
    // Array.from rather than spread: tsconfig target predates downlevelIteration.
    const userIdAssignments = Array.from(
      code.matchAll(/userId\s*:\s*([A-Za-z0-9_.?]+)/g),
    ).map((m) => m[1]);
    expect(userIdAssignments.length).toBeGreaterThan(0);
    for (const rhs of userIdAssignments) {
      expect(rhs).toMatch(/ssvUserId/);
    }
  });
});
