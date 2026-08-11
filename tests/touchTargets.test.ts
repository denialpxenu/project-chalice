/**
 * TOUCH TARGET GUARD
 * ------------------
 * Reported 2026-08-11: "the buttons on the main vessel screen should be
 * slightly bigger for ease of use."
 *
 * The measured cause: every HUD control was styled at or below the 48dp
 * platform minimum (gear 36, zoom rail 44, debug rail 40) while the player is
 * expected to hit them one-handed with marbles in motion. Nothing in the suite
 * looked at control geometry, so the sizes were free to drift.
 *
 * This test asserts two independent things, because either alone is a false
 * green:
 *
 *   1. The METRICS in `src/ui/touchTargets.ts` satisfy the platform floor.
 *      Cheap, but only proves the constants are sane.
 *   2. `app/index.tsx` actually CONSUMES those metrics rather than carrying
 *      its own literals. Without this, someone edits the StyleSheet, the
 *      constants stay correct, and the guard passes while the shipped UI
 *      regresses. Source-text assertion is ugly but it is the only way to
 *      reach a StyleSheet literal from Jest.
 */

import {
  MIN_TOUCH_TARGET,
  GEAR_BTN_SIZE,
  ICON_BTN_SIZE,
  SMALL_BTN_SIZE,
  SPAWN_BTN_PADDING_H,
  SPAWN_BTN_PADDING_V,
  SPAWN_BTN_FONT_SIZE,
  SPAWN_SUB_LABEL_FONT_SIZE,
  LEVEL_PILL_PADDING_V,
  LEVEL_VALUE_FONT_SIZE,
  textControlHeight,
} from '../src/ui/touchTargets';

const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');

const screenSource = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'index.tsx'),
  'utf8',
);

describe('touch target metrics meet the platform floor', () => {
  it('the floor itself is at least Material 48dp and Apple 44pt', () => {
    expect(MIN_TOUCH_TARGET).toBeGreaterThanOrEqual(48);
  });

  it.each([
    ['settings gear', GEAR_BTN_SIZE],
    ['zoom rail button', ICON_BTN_SIZE],
    ['debug level button', SMALL_BTN_SIZE],
  ])('%s is at least the floor', (_label, size) => {
    expect(size).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });

  it('the DROP button is the largest control on screen', () => {
    // Two stacked text rows inside the same padding box.
    const dropHeight = textControlHeight(
      SPAWN_BTN_FONT_SIZE,
      SPAWN_BTN_PADDING_V,
      Math.round(SPAWN_SUB_LABEL_FONT_SIZE * 1.2) + 2, // sub-label + marginTop
    );
    expect(dropHeight).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(dropHeight).toBeGreaterThan(ICON_BTN_SIZE);
    // Wide enough that the thumb does not need horizontal precision.
    expect(SPAWN_BTN_PADDING_H).toBeGreaterThanOrEqual(32);
  });

  it('the level pill is tappable — it opens the roster', () => {
    expect(
      textControlHeight(LEVEL_VALUE_FONT_SIZE, LEVEL_PILL_PADDING_V),
    ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });

  it('growth is incremental, not a redesign — nothing balloons past 64dp', () => {
    // "Slightly bigger" was the request. A control over 64dp is eating the
    // 3D scene, which is the actual product.
    for (const size of [GEAR_BTN_SIZE, ICON_BTN_SIZE, SMALL_BTN_SIZE]) {
      expect(size).toBeLessThanOrEqual(64);
    }
  });
});

describe('the vessel screen consumes the metrics instead of hardcoding sizes', () => {
  it('imports from src/ui/touchTargets', () => {
    expect(screenSource).toMatch(/from '\.\.\/src\/ui\/touchTargets'/);
  });

  it.each([
    ['gearBtn', 'GEAR_BTN_SIZE'],
    ['iconBtn', 'ICON_BTN_SIZE'],
    ['smallBtn', 'SMALL_BTN_SIZE'],
  ])('%s sizes itself from %s', (styleName, constName) => {
    const block = screenSource.match(
      new RegExp(`${styleName}:\\s*\\{[^}]*\\}`),
    );
    expect(block).not.toBeNull();
    const text = block![0];
    expect(text).toContain(`width: ${constName}`);
    expect(text).toContain(`height: ${constName}`);
    // No leftover numeric literal for the dimensions.
    expect(text).not.toMatch(/(width|height):\s*\d+/);
  });

  it('spawnBtn padding comes from the metrics', () => {
    const block = screenSource.match(/spawnBtn:\s*\{[\s\S]*?\n  \}/);
    expect(block).not.toBeNull();
    expect(block![0]).toContain('paddingHorizontal: SPAWN_BTN_PADDING_H');
    expect(block![0]).toContain('paddingVertical: SPAWN_BTN_PADDING_V');
  });
});
