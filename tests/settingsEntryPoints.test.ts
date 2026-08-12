/**
 * SETTINGS-MENU ENTRY POINTS — skins moved in, language collapsed to a button.
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * Pre-launch cosmetics, but each has a real failure mode:
 *
 *  1. SKINS moves off the HUD and into Settings. The HUD button is REMOVED, not
 *     duplicated — two entry points to one modal is how `otherModalVisible`
 *     bookkeeping drifts, and stacked sheets swallow each other's presses on
 *     Android.
 *  2. The language list (11 rows in a bounded ScrollView) collapses to a single
 *     button that opens a picker. The privacy link shares that row instead of
 *     owning a full one.
 *
 * The trap in (2): collapsing a radio LIST into a button loses the selected
 * state unless the button DISPLAYS it. A "Language ›" button that doesn't say
 * which language is active is strictly worse than the list it replaced, and the
 * current selection can be "System default", which is not a locale.
 *
 * Source-level assertions: app/index.tsx mounts a full R3F Canvas and a physics
 * driver, so rendering it in jsdom is not viable. SettingsMenu itself is rendered
 * in tests/settingsMenu.test.tsx.
 */

const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');

const read = (...p: string[]) =>
  fs.readFileSync(path.resolve(__dirname, '..', ...p), 'utf8');

const INDEX = read('app', 'index.tsx');
const SETTINGS = read('src', 'components', 'SettingsMenu.tsx');
const EN = read('src', 'i18n', 'catalogs', 'en-US.ts');

describe('SKINS lives in Settings, not the HUD', () => {
  it('no longer renders a skins button on the HUD', () => {
    expect(INDEX).not.toMatch(/testID="skins-btn"/);
  });

  it('drops the now-unused HUD skins style block', () => {
    // A dangling style is how dead UI comes back: the next person sees the style
    // and re-adds the button.
    expect(INDEX).not.toMatch(/\n  skinsBtn:/);
  });

  it('exposes a skins entry point inside the settings sheet', () => {
    expect(SETTINGS).toMatch(/testID="settings-skins"/);
  });

  it('opens the shop through a callback, not its own modal state', () => {
    // SettingsMenu must NOT own the SkinShop. openShop() in app/index.tsx also
    // resolves the owner token, and select_world_skin is owner-token gated — a
    // second mount path would render a shop where every WEAR silently fails.
    expect(SETTINGS).toMatch(/onOpenSkins/);
    expect(SETTINGS).not.toMatch(/<SkinShop/);
  });

  it('still routes the HUD token pill to the shop', () => {
    // The pill keeps its direct route: it displays a balance, which invites a
    // tap, and burying it behind Settings would restore the dead affordance.
    expect(INDEX).toMatch(/testID="token-pill"/);
  });

  it('closes settings before opening the shop', () => {
    // Two stacked modals swallow each other's presses on Android. The gear sheet
    // must stand down rather than relying on z-order.
    expect(INDEX).toMatch(/onOpenSkins=\{/);
    const handler = INDEX.slice(
      INDEX.indexOf('onOpenSkins={'),
      INDEX.indexOf('onOpenSkins={') + 220,
    );
    expect(handler).toMatch(/setSettingsOpen\(false\)/);
  });
});

describe('language collapses to a button', () => {
  it('no longer renders the always-visible language list', () => {
    expect(SETTINGS).not.toMatch(/testID="settings-language-list"/);
  });

  it('has a language button that opens the picker', () => {
    expect(SETTINGS).toMatch(/testID="settings-language-btn"/);
  });

  it('shows the CURRENT selection on the button', () => {
    /**
     * The whole cost of collapsing a radio list is that the selected value stops
     * being visible. The button must render it — and it must handle the
     * `override === null` case, which is "System default", not a locale.
     */
    expect(SETTINGS).toMatch(/LOCALE_LABELS\[/);
    expect(SETTINGS).toMatch(/override === null/);
  });

  it('still names every language in its own language', () => {
    // A player looking for their language recognises "Русский", not the current
    // UI's word for "Russian". LOCALE_LABELS is never translated.
    expect(SETTINGS).toMatch(/LOCALE_LABELS\[l\]/);
  });

  it('keeps the picker rows as radios for screen readers', () => {
    expect(SETTINGS).toMatch(/accessibilityRole="radio"/);
    expect(SETTINGS).toMatch(/accessibilityState=\{\{ selected:/);
  });
});

describe('language and privacy share one row', () => {
  it('puts them in a shared row container', () => {
    expect(SETTINGS).toMatch(/styles\.compactRow/);
  });

  it('makes privacy the smaller of the two', () => {
    // "next to a privacy button that is smaller instead of taking a whole row" —
    // language carries a value and needs the width; privacy is a fixed label.
    expect(SETTINGS).toMatch(/\n  privacyBtn:/);
    expect(SETTINGS).toMatch(/flex: 1/);
  });

  it('keeps both above the 48dp touch floor', () => {
    // Shrinking a control to fit a row is exactly how touch targets get lost.
    expect(SETTINGS).toMatch(/MIN_TOUCH_TARGET/);
  });

  it('keeps the privacy control a link for accessibility', () => {
    expect(SETTINGS).toMatch(/accessibilityRole="link"/);
  });
});

describe('i18n parity for the new keys', () => {
  const NEW_KEYS = ['settings.skins', 'settings.languageBack'];
  const CATALOGS = [
    'de-DE', 'en-US', 'es-419', 'fr-FR', 'hi-IN',
    'id', 'ja-JP', 'ko-KR', 'pt-BR', 'ru-RU',
  ];

  it('declares the new keys in the source-of-truth catalogue', () => {
    for (const k of NEW_KEYS) expect(EN).toContain(`'${k}'`);
  });

  it('has them in all ten catalogs', () => {
    // Adding to en-US alone fails the parity test; batch the string work.
    for (const c of CATALOGS) {
      const src = read('src', 'i18n', 'catalogs', `${c}.ts`);
      for (const k of NEW_KEYS) {
        expect(src).toContain(`'${k}'`);
      }
    }
  });
});
