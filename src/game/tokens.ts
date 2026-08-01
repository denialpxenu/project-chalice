/**
 * Token wallet — client-side MIRROR of a server-authoritative balance.
 *
 * ============================================================================
 * THIS IS NOT THE SOURCE OF TRUTH
 * ============================================================================
 * Tokens are purchasable with real money and spend on skins, which makes the
 * balance a financial record. Per docs/PRODUCT_DECISIONS.md §4, entitlements and
 * currency live server-side behind a SECURITY DEFINER RPC with RLS, never in
 * device storage. A wallet a client can write is a wallet a client can forge.
 *
 * So this module deliberately does NOT implement earning or spending. It holds a
 * read-through cache of the server balance so the HUD can render a number without
 * a round-trip on every frame, plus the pure arithmetic used to PREVIEW a
 * transaction in the UI before the server confirms it.
 *
 * The `pending` field exists because a guess reward is awarded at level
 * completion while the player may be offline. Rewards accumulate locally, are
 * flushed to the server when a session is available, and are reconciled against
 * the authoritative balance — the same monotonic-merge discipline used for the
 * shared vessel count in src/net/sync.ts.
 *
 * Persisting `pending` locally is a deliberate, bounded trust decision: the worst
 * case is a player fabricating rewards for levels they did not complete. The
 * server therefore validates each flushed reward against the vessel's recorded
 * guess and actual count, and MAX_PENDING caps how much can accrue before a flush
 * is required. Do not raise that cap to "fix" an offline edge case.
 */

/** Hard ceiling on unflushed local rewards. */
export const MAX_PENDING = 500;

export type WalletSnapshot = {
  /** Last known server-confirmed balance. */
  confirmed: number;
  /** Locally earned, not yet acknowledged by the server. */
  pending: number;
};

export const EMPTY_WALLET: WalletSnapshot = { confirmed: 0, pending: 0 };

/**
 * Balance to display: confirmed plus pending.
 *
 * Showing only the confirmed balance would make an offline reward look lost;
 * showing pending separately in the HUD is noise. The distinction matters only at
 * spend time — see `canAfford`.
 */
export const displayBalance = (w: WalletSnapshot): number =>
  Math.max(0, w.confirmed + w.pending);

/**
 * Whether a purchase may be attempted.
 *
 * Spending is gated on the CONFIRMED balance only. Allowing a spend against
 * pending rewards would let an offline player buy a skin with tokens the server
 * may reject, producing a purchase that has to be clawed back — a far worse
 * experience than being told to reconnect.
 */
export const canAfford = (w: WalletSnapshot, price: number): boolean =>
  Number.isFinite(price) && price >= 0 && w.confirmed >= price;

/**
 * Record a locally earned reward, saturating at MAX_PENDING.
 * Returns a new snapshot; never mutates.
 */
export const addPending = (
  w: WalletSnapshot,
  amount: number,
): WalletSnapshot => {
  if (!Number.isFinite(amount) || amount <= 0) return w;
  return {
    confirmed: w.confirmed,
    pending: Math.min(MAX_PENDING, w.pending + Math.floor(amount)),
  };
};

/**
 * Apply an authoritative server balance.
 *
 * `flushedAmount` is the pending total the server just accepted; it is subtracted
 * rather than zeroing `pending`, because a reward may have been earned between
 * the flush request and its reply. Zeroing would silently discard it.
 */
export const applyServerBalance = (
  w: WalletSnapshot,
  serverConfirmed: number,
  flushedAmount = 0,
): WalletSnapshot => {
  const confirmed = Number.isFinite(serverConfirmed)
    ? Math.max(0, Math.floor(serverConfirmed))
    : w.confirmed;
  return {
    confirmed,
    pending: Math.max(0, w.pending - Math.max(0, Math.floor(flushedAmount))),
  };
};

/** True when there is local reward state worth sending to the server. */
export const needsFlush = (w: WalletSnapshot): boolean => w.pending > 0;

/** True when local rewards have saturated and further earning would be lost. */
export const isPendingSaturated = (w: WalletSnapshot): boolean =>
  w.pending >= MAX_PENDING;
