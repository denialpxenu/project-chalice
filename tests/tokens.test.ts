import {
  displayBalance,
  canAfford,
  addPending,
  applyServerBalance,
  needsFlush,
  isPendingSaturated,
  EMPTY_WALLET,
  MAX_PENDING,
  type WalletSnapshot,
} from '../src/game/tokens';

const w = (confirmed: number, pending = 0): WalletSnapshot => ({
  confirmed,
  pending,
});

describe('display balance', () => {
  it('starts empty', () => {
    expect(displayBalance(EMPTY_WALLET)).toBe(0);
  });

  it('includes pending so an offline reward does not look lost', () => {
    expect(displayBalance(w(100, 50))).toBe(150);
  });

  it('never renders negative', () => {
    expect(displayBalance(w(-10, 0))).toBe(0);
  });
});

describe('spending is gated on CONFIRMED balance only', () => {
  it('allows a purchase within the confirmed balance', () => {
    expect(canAfford(w(100), 100)).toBe(true);
    expect(canAfford(w(100), 99)).toBe(true);
  });

  it('rejects a purchase above the confirmed balance', () => {
    expect(canAfford(w(100), 101)).toBe(false);
  });

  it('does NOT let pending rewards fund a purchase', () => {
    /**
     * Spending against unconfirmed rewards would let an offline player buy a
     * skin with tokens the server may reject, forcing a clawback. Being told to
     * reconnect is a much better failure than losing a purchase after the fact.
     */
    expect(canAfford(w(0, 500), 100)).toBe(false);
    expect(displayBalance(w(0, 500))).toBe(500); // still shown to the player
  });

  it('rejects nonsensical prices', () => {
    expect(canAfford(w(100), -1)).toBe(false);
    expect(canAfford(w(100), NaN)).toBe(false);
    expect(canAfford(w(100), Infinity)).toBe(false);
  });

  it('allows a free item', () => {
    expect(canAfford(w(0), 0)).toBe(true);
  });
});

describe('pending rewards', () => {
  it('accumulates', () => {
    let s = EMPTY_WALLET;
    s = addPending(s, 50);
    s = addPending(s, 20);
    expect(s.pending).toBe(70);
  });

  it('leaves confirmed untouched', () => {
    expect(addPending(w(100, 0), 50).confirmed).toBe(100);
  });

  it('never mutates the input', () => {
    const before = w(10, 10);
    addPending(before, 5);
    expect(before).toEqual({ confirmed: 10, pending: 10 });
  });

  it('ignores zero, negative and non-finite amounts', () => {
    const s = w(0, 10);
    expect(addPending(s, 0)).toBe(s);
    expect(addPending(s, -5)).toBe(s);
    expect(addPending(s, NaN)).toBe(s);
    expect(addPending(s, Infinity).pending).toBeLessThanOrEqual(MAX_PENDING);
  });

  it('floors fractional rewards rather than storing a fraction', () => {
    expect(addPending(EMPTY_WALLET, 7.9).pending).toBe(7);
  });

  it('saturates at MAX_PENDING', () => {
    /**
     * The cap bounds how much a player could fabricate while offline. The server
     * still validates each flushed reward against the vessel's recorded guess
     * and actual count. Do not raise this to paper over an offline edge case.
     */
    const s = addPending(w(0, MAX_PENDING - 10), 999);
    expect(s.pending).toBe(MAX_PENDING);
    expect(isPendingSaturated(s)).toBe(true);
  });
});

describe('server reconciliation', () => {
  it('adopts the authoritative balance', () => {
    expect(applyServerBalance(w(50, 30), 200, 30).confirmed).toBe(200);
  });

  it('subtracts only the flushed amount, not all pending', () => {
    /**
     * A reward can be earned between the flush request and its reply. Zeroing
     * `pending` on reply would silently discard it — the player would complete a
     * level, earn tokens, and watch them vanish.
     */
    const s = applyServerBalance(w(0, 80), 50, 50);
    expect(s.pending).toBe(30);
  });

  it('clears pending when everything was flushed', () => {
    const s = applyServerBalance(w(0, 50), 50, 50);
    expect(s.pending).toBe(0);
    expect(needsFlush(s)).toBe(false);
  });

  it('never drives pending negative', () => {
    expect(applyServerBalance(w(0, 10), 100, 999).pending).toBe(0);
  });

  it('keeps the last known balance when the server value is unusable', () => {
    // A failed parse must not zero a paying customer's balance.
    expect(applyServerBalance(w(500, 0), NaN).confirmed).toBe(500);
    expect(applyServerBalance(w(500, 0), Infinity).confirmed).toBe(500);
  });

  it('floors a negative server balance to zero rather than showing debt', () => {
    expect(applyServerBalance(w(100, 0), -50).confirmed).toBe(0);
  });

  it('is idempotent when replayed with the same payload', () => {
    // Realtime can deliver duplicates; a double-apply must not double-subtract.
    const once = applyServerBalance(w(0, 50), 100, 50);
    const twice = applyServerBalance(once, 100, 0);
    expect(twice).toEqual(once);
  });
});

describe('flush signalling', () => {
  it('reports nothing to flush when empty', () => {
    expect(needsFlush(EMPTY_WALLET)).toBe(false);
  });

  it('reports a flush is needed once a reward lands', () => {
    expect(needsFlush(addPending(EMPTY_WALLET, 1))).toBe(true);
  });
});
