/**
 * ANONYMOUS IDENTITY MUST BE STABLE — one device, one user.
 *
 * FIELD INCIDENT 2026-08-11
 * -------------------------
 * 43 anonymous users existed for a single device. Tokens credited correctly every
 * time, but to users that could never be signed into again:
 *
 *   wallets       0482f3c9 (50 tok)  2b40dfc4 (70 tok)
 *   tickets       b49914f3  ae90a86b  19dbad8e  a07ef35f
 *   entitlements  b49914f3  51d03307  f4416b7f
 *
 * ZERO overlap between the three sets. The "120 tokens" reported for days was a
 * SUM across two abandoned wallets, not anybody's balance. This also invalidated
 * the entire AdMob SSV investigation: each watch minted a ticket under a
 * different user, so no callback could ever land in the session that watched.
 *
 * TWO SEPARATE DEFECTS, both pinned here.
 *
 * 1. NO SINGLE-FLIGHT GUARD. ensureAnonSession() has three concurrent callers
 *    (store.connect, worldActions x2). Each awaits getSession(), all see no
 *    session, and each calls signInAnonymously() -- minting N users and keeping
 *    only the last. Evidence: 4 user pairs created <30s apart (18.6s, 9.2s...).
 *
 * 2. NO DURABILITY DIAGNOSTIC. Session persistence is fully implemented
 *    (sessionStore.ts chunks into SecureStore) but nothing observable says
 *    whether it WORKED at runtime. The only signal was a one-shot warning at
 *    client construction, which says the module loaded -- not that the session
 *    round-tripped. Same lesson as ADLIFECYCLE: an unobservable success path is
 *    indistinguishable from a broken one, and it cost days here.
 */

import { AUTH_TAG, authIdentityLine, sameUser } from './authDiagnostics';

describe('AUTH_TAG', () => {
  it('is a greppable token with no regex metacharacters', () => {
    expect(AUTH_TAG).toBe('AUTHIDENTITY');
    expect(AUTH_TAG).toMatch(/^[A-Z]+$/);
  });
});

describe('authIdentityLine', () => {
  it('reports a RESTORED session distinctly from a fresh sign-in', () => {
    // The single most diagnostic fact at launch. "restored" means persistence
    // works; "created" on every launch is the 43-user bug in progress.
    expect(authIdentityLine({ userId: 'abcdef12-1111', origin: 'restored', durable: true }))
      .toMatch(/origin=restored/);
    expect(authIdentityLine({ userId: 'abcdef12-1111', origin: 'created', durable: true }))
      .toMatch(/origin=created/);
  });

  it('reports whether storage is durable', () => {
    // durable=false predicts identity loss on the NEXT restart, before any
    // tokens have been stranded.
    expect(authIdentityLine({ userId: 'a', origin: 'created', durable: false }))
      .toMatch(/durable=false/);
  });

  it('fingerprints the user id instead of logging it whole', () => {
    // A user id is not a credential, but log screenshots get pasted into chats
    // and 8 chars is plenty to correlate against the wallets table.
    const line = authIdentityLine({
      userId: 'b49914f3-d11c-4ddf-837f-77a91c7b73dc',
      origin: 'restored',
      durable: true,
    });
    expect(line).toContain('user=b49914f3');
    expect(line).not.toContain('77a91c7b73dc');
  });

  it('is a single line carrying the tag', () => {
    const line = authIdentityLine({ userId: 'x', origin: 'created', durable: true });
    expect(line).toContain(AUTH_TAG);
    expect(line).not.toMatch(/\n/);
  });

  it('never throws on junk input', () => {
    for (const junk of [null, undefined, {}, 'str', 42] as never[]) {
      expect(() => authIdentityLine(junk)).not.toThrow();
    }
  });
});

describe('sameUser', () => {
  it('detects an identity CHANGE across launches', () => {
    // The check that would have caught this on day one.
    expect(sameUser('a07ef35f-1', 'a07ef35f-1')).toBe(true);
    expect(sameUser('a07ef35f-1', 'b49914f3-2')).toBe(false);
  });

  it('treats null as unknown, not as a change', () => {
    // A failed read must not be reported as "your identity changed" -- that
    // would cry wolf on every offline launch.
    expect(sameUser(null, 'x')).toBe(true);
    expect(sameUser('x', null)).toBe(true);
  });
});
