/**
 * RED-first: the non-nonce rejection log must identify WHICH failure it is.
 *
 * WHY THIS TEST EXISTS
 * --------------------
 * 2026-08-12. The Edge Function logged, five times, for five real completed ad
 * views with verified signatures:
 *
 *   [admob-ssv] rejecting non-nonce user_id (stale client build?) { length: 17 }
 *
 * That message asserted a cause ("stale client build") that was FALSE — the
 * installed bundle was current and byte-verified — and it omitted the one datum
 * that separates the live hypotheses. We send `rw_` + 64 hex = 67 chars. 17
 * arrived. Three very different faults produce that:
 *
 *   1. AdMob TRUNCATED our nonce      -> value starts with 'rw_'
 *   2. Console "User ID" field is set  -> a constant, byte-identical every call,
 *                                         and NOT starting with 'rw_'
 *   3. A genuinely stale client        -> a bare uuid (36 chars, has dashes)
 *
 * Logging only the length cannot tell these apart, so the log actively misled
 * the diagnosis for hours while naming a cause that had already been excluded.
 *
 * A diagnostic that ASSERTS a cause it has not established is worse than one
 * that reports the facts, because it terminates the search at the wrong place.
 *
 * SAFETY: a 17-char value is not a usable reward credential (the real nonce is
 * 67 chars and single-use), and the prefix is the whole diagnostic value. Log a
 * short prefix plus length — never the full string, since a legitimate 67-char
 * nonce IS a bearer credential and these logs get pasted into chat threads.
 */

const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');

const FN = fs.readFileSync(
  path.resolve(__dirname, '..', 'supabase', 'functions', 'admob-ssv', 'index.ts'),
  'utf8',
);

/** The rejection branch: from the shape test to the terminal() return. */
const branch = (): string => {
  const at = FN.indexOf('rejecting malformed user_id');
  if (at < 0) throw new Error('malformed-user_id rejection log not found');
  const start = FN.lastIndexOf('if (', at);
  const end = FN.indexOf("terminal('invalid_ticket')", at);
  return FN.slice(start, end);
};

describe('non-nonce rejection is self-diagnosing', () => {
  it('logs a PREFIX of the received value, not just its length', () => {
    // The prefix is what separates truncation from a console override.
    const b = branch();
    expect(b).toMatch(/prefix|slice\(0,/);
  });

  it('never logs the full user_id', () => {
    /**
     * A well-formed nonce is a bearer credential. This branch only fires for
     * malformed values, but the guard must be structural — a future edit that
     * moves this line must not start dumping whole nonces.
     */
    const b = branch();
    expect(b).not.toMatch(/nonce,\s*$|user_id:\s*nonce|value:\s*nonce\b/m);
  });

  it('reports whether the value carries our nonce prefix', () => {
    // startsWith('rw_') === true means AdMob truncated OUR value.
    // false means the value never came from us at all.
    const b = branch();
    expect(b).toMatch(/startsWith\(/);
  });

  it('no longer asserts "stale client build" as the cause', () => {
    /**
     * The regression this pins. The message named one cause out of three, that
     * cause was already disproven, and it was read as confirmation. State the
     * observation; enumerate causes only if each is distinguishable from the
     * data being logged.
     *
     * Scoped to the console.warn STRING, not the file: the comment above the
     * branch quotes the old wording deliberately, to record why it changed.
     */
    expect(branch()).not.toMatch(/console\.warn\([^)]*stale client build/);
  });

  it('still refuses to grant on this path', () => {
    // The rejection itself was CORRECT: trusting a 17-char user_id would credit
    // whatever the console dictated instead of the player who watched. Only the
    // explanation was wrong. This must remain a terminal, non-granting path.
    expect(FN).toMatch(/terminal\('invalid_ticket'\)/);
  });
});
