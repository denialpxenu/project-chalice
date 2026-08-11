/**
 * HUD TOUCH TARGET METRICS
 * ------------------------
 * Single source of truth for the size of every tappable control on the main
 * vessel screen. These live here, not inline in `app/index.tsx`'s StyleSheet,
 * for one reason: a StyleSheet literal cannot be asserted on without parsing
 * source text, so the sizes silently drifted below the platform minimum and
 * nothing failed.
 *
 * WHY 48
 * ------
 * Material Design and the Android accessibility scanner both require a
 * MINIMUM 48x48dp touch target; Apple's HIG says 44x44pt. 48 satisfies both,
 * so it is the floor for anything the player is expected to hit while marbles
 * are moving and their thumb is already on the glass.
 *
 * Prior values (2026-08-11, reported as hard to hit): gear 36, zoom 44,
 * debug rail 40. All at or under the floor. Do not shrink these back to
 * "look tighter" — `tests/touchTargets.test.ts` fails closed if you do.
 *
 * NOTE ON THE DROP BUTTON
 * -----------------------
 * `spawnBtn` has no explicit height; it is padding + text. Its effective
 * height is therefore asserted from the same numbers used to style it, which
 * is why the label font size and both paddings are exported.
 */

/** Platform floor: max(Material 48dp, Apple HIG 44pt). */
export const MIN_TOUCH_TARGET = 48;

/** Settings gear, top right. */
export const GEAR_BTN_SIZE = 48;

/** Zoom +/- rail, right edge. */
export const ICON_BTN_SIZE = 52;

/** Debug level-skip rail. Preview-only, but still finger-operated. */
export const SMALL_BTN_SIZE = 48;

/** DROP button — the primary action, deliberately the largest. */
export const SPAWN_BTN_PADDING_H = 40;
export const SPAWN_BTN_PADDING_V = 18;
export const SPAWN_BTN_FONT_SIZE = 18;
export const SPAWN_SUB_LABEL_FONT_SIZE = 10;

/** Level pill — doubles as the roster button, so it is a touch target too. */
export const LEVEL_PILL_PADDING_H = 18;
export const LEVEL_PILL_PADDING_V = 14;
export const LEVEL_VALUE_FONT_SIZE = 22;

/**
 * Approximate rendered height of a text-sized control.
 * React Native line height defaults to ~1.2x font size on both platforms.
 */
export const textControlHeight = (
  fontSize: number,
  paddingVertical: number,
  extraContentHeight = 0,
): number => Math.round(fontSize * 1.2) + paddingVertical * 2 + extraContentHeight;
