/**
 * HUD text formatting for the fill readout.
 *
 * ============================================================================
 * WHY THE TARGET IS HIDDEN IN PRODUCTION
 * ============================================================================
 * The pre-level guessing mechanic asks the player to guess how many marbles the
 * vessel needs. The server goes to real lengths to keep that number secret:
 * `guess_result()` refuses to return `required_count` until the vessel completes,
 * and the target carries a per-vessel ±12% jitter specifically so it cannot be
 * derived from the level number.
 *
 * The HUD was printing `28/127` — the exact answer, in the same session, for
 * tokens that are also sold for money. Removing the target closes that.
 *
 * The CURRENT count stays: the marbles are visibly in the vessel and the count is
 * readable by any client from the shared row, so showing it discloses nothing.
 * Removing it as well would leave a solo player with no feedback at all, which is
 * the failure mode docs/BACKLOG.md B1 warned about.
 *
 * Preview builds keep the full `current/required` readout. It is the diagnostic
 * that exposed the level-7 `96/127` level-vs-target mismatch and the
 * reconcile/body-cap divergence; losing it would make similar bugs much harder to
 * find. Since preview is also where guesses can be trivially cheated via the
 * debug level rail, the disclosure costs nothing there.
 */

import { t } from '../i18n';

export type FillLike = {
  current: number;
  required: number;
  online: boolean;
};

/**
 * The text after the level number in the HUD pill.
 *
 * Deliberately contains no '/', no 'of', and no percentage in production: any of
 * those would either state the target or make it recoverable in one division.
 */
export const hudFillText = (fill: FillLike, isPreview: boolean): string =>
  isPreview
    ? `· ${fill.current}/${fill.required}`
    : t('hud.fillCount', { count: fill.current });

/**
 * Sub-label under the DROP button.
 *
 * The old "N sent" tally counted THIS DEVICE's taps, which in a shared vessel is
 * both meaningless and easy to misread as the vessel's contents. It survives only
 * offline, where it is the sole progress signal available.
 */
export const spawnSubLabel = (fill: FillLike, totalSpawned: number): string =>
  fill.online ? t('hud.sharedVessel') : t('hud.sent', { count: totalSpawned });
