/**
 * HUD SHOP ENTRY POINTS — the token pill and the SKINS button.
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * The skin economy was fully built server-side (purchase_skin, claim_free_skin,
 * select_world_skin) and the SkinShop component was complete and tested — but the
 * only way in was DROP screen -> roster -> SKINS, two taps deep inside "who
 * contributed to this vessel". Ledger evidence: owned=3, tokens_spent=0. Every
 * entitlement was a free auto-claimed seed; no skin had ever been bought,
 * because effectively nobody could find the shop.
 *
 * The token pill made this worse by being a dead affordance: it displayed a
 * balance, which invites a tap, and silently ignored one (a plain <View>).
 *
 * WHAT IS PINNED HERE
 *   1. The pill OPENS the shop (it is a real control, not decoration).
 *   2. SKINS is reachable from the HUD directly, not only via the roster.
 *   3. Both meet the 48dp minimum touch target — the pill was ~20dp tall
 *      (paddingVertical 4 + 12px text), well under the floor tests/touchTargets
 *      enforces everywhere else.
 *   4. The pill is still ABSENT when the balance is unknown. A tappable "◈ 0"
 *      when offline would read as "your tokens are gone".
 *
 * These are source-level assertions in the style of tests/touchTargets.test.ts:
 * app/index.tsx mounts a full R3F Canvas and a physics driver, so rendering it in
 * jsdom is not viable. Behaviour of the shop itself is covered by
 * src/components/SkinShop.test.tsx.
 */

import {
  MIN_TOUCH_TARGET,
  TOKEN_PILL_MIN_HEIGHT,
  TOKEN_PILL_PADDING_H,
  SKINS_BTN_MIN_HEIGHT,
} from '../src/ui/touchTargets';

// require() to match tests/touchTargets.test.ts — esModuleInterop is off.
const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');

const INDEX = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'index.tsx'),
  'utf8',
);

/**
 * Capture a whole <TouchableOpacity ...> open tag by testID.
 *
 * Scans BACKWARD from the testID: props are written in arbitrary order and in
 * app/index.tsx `testID` is the LAST prop, so a forward-only match from the
 * testID never sees onPress/accessibilityLabel. A forward-only regex here gave
 * two false failures against correct code.
 */
const elementWith = (testId: string): string => {
  const at = INDEX.indexOf(`testID="${testId}"`);
  if (at < 0) throw new Error(`testID="${testId}" not found in app/index.tsx`);
  const open = INDEX.lastIndexOf('<TouchableOpacity', at);
  if (open < 0) throw new Error(`no <TouchableOpacity wrapping ${testId}`);
  return INDEX.slice(open, INDEX.indexOf('>', at) + 1);
};

/** Grab a StyleSheet block body by key, e.g. `tokenPill: { ... }`. */
const styleBlock = (name: string): string => {
  const m = INDEX.match(new RegExp(`\\n  ${name}:\\s*\\{([\\s\\S]*?)\\n  \\},`));
  if (!m) throw new Error(`style block '${name}' not found in app/index.tsx`);
  return m[1];
};

describe('token pill is a real control', () => {
  it('is a TouchableOpacity, not a bare View', () => {
    // The regression this replaces: `<View style={styles.tokenPill}>` with no
    // onPress. A displayed balance that ignores taps is a broken affordance.
    const block = INDEX.match(
      /testID="token-pill"[\s\S]{0,400}?<\/TouchableOpacity>/,
    );
    expect(block).not.toBeNull();
  });

  it('opens the skin shop when pressed', () => {
    // openShop() rather than setShopOpen(true): it also resolves the owner token
    // and MUST be the single entry point, or WEAR silently fails.
    expect(elementWith('token-pill')).toMatch(/onPress=\{\(\) => void openShop\(\)\}/);
  });

  it('carries an accessibility label from the catalogue, not a literal', () => {
    // Ten locales ship; a hard-coded English label is a localization regression.
    // The label interpolates the balance so a screen reader announces the number
    // AND that the control is actionable -- "◈ 120" alone conveys neither.
    expect(elementWith('token-pill')).toMatch(
      /accessibilityLabel=\{t\('hud\.shopA11y', \{ n: tokens \}\)\}/,
    );
  });

  it('is still omitted entirely when the balance is unknown', () => {
    // null-vs-0 discipline: a false zero looks like tokens were lost, and a
    // tappable false zero invites the player to go looking for them.
    expect(INDEX).toMatch(/tokens !== null && \(/);
  });
});

describe('shop entry points meet the touch-target floor', () => {
  it('sizes the token pill from the shared constant', () => {
    // Was paddingVertical: 4 around 12px text ~= 20dp, less than half the floor.
    const block = styleBlock('tokenPill');
    expect(block).toContain('minHeight: TOKEN_PILL_MIN_HEIGHT');
    expect(block).toContain('paddingHorizontal: TOKEN_PILL_PADDING_H');
  });

  it('sizes the HUD skins button from the shared constant', () => {
    const block = styleBlock('skinsBtn');
    expect(block).toContain('minHeight: SKINS_BTN_MIN_HEIGHT');
  });

  it('keeps both constants at or above the 48dp minimum', () => {
    expect(TOKEN_PILL_MIN_HEIGHT).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(SKINS_BTN_MIN_HEIGHT).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });

  it('keeps the pill wide enough to read a 4-digit balance', () => {
    // Tokens are earn-only at 50/day, so balances reach 4 digits in ~3 weeks.
    expect(TOKEN_PILL_PADDING_H).toBeGreaterThanOrEqual(12);
  });
});

describe('SKINS is promoted out of the roster', () => {
  it('mounts SkinShop from the HUD', () => {
    expect(INDEX).toMatch(/<SkinShop/);
    expect(INDEX).toMatch(/import \{ SkinShop \}/);
  });

  it('has a dedicated HUD skins button', () => {
    expect(INDEX).toMatch(/testID="skins-btn"/);
  });

  it('uses the pre-existing hud.skinsA11y catalogue key', () => {
    // Already present in all 10 catalogs and previously unused — evidence a
    // HUD-level entry point was the original intent.
    expect(elementWith('skins-btn')).toMatch(/t\('hud\.skinsA11y'\)/);
  });

  it('resolves the owner token so WEAR works from the HUD path', () => {
    // select_world_skin is owner-token gated. Opening the shop without
    // resolving it would render a shop where every WEAR silently fails —
    // the roster path resolves it via loadOwnerToken(info.shareCode).
    expect(INDEX).toMatch(/loadOwnerToken/);
  });
});
