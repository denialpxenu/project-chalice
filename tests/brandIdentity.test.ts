/**
 * Brand identity guards.
 *
 * Two names coexist in this project and they are NOT interchangeable:
 *
 *   - Public display name: "Marble Universe"  -> what users and reviewers see.
 *   - Identity slugs: `marbles-generations` / `com.onyxmoon.marblesgenerations`
 *     -> permanent. The package is immutable once published to Play; the Expo
 *     slug binds to the EAS project and OTA channels.
 *
 * The failure this file exists to prevent: the store-asset generator baked the
 * OLD wordmark ("Marbles / Generations") into the feature graphic and icon that
 * get uploaded to Play. `app.json` was already correct, so nothing caught it —
 * the wrong brand was only present in generated PNGs and in prose telling the
 * operator what to type into the console.
 *
 * So we assert BOTH directions: the display name must be current, and the
 * identity slugs must NOT be "fixed" by a well-meaning rename.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const DISPLAY_NAME = 'Marble Universe';
const PACKAGE = 'com.onyxmoon.marblesgenerations';
const SLUG = 'marbles-generations';

/** The retired public brand, as it would appear in human-readable text. */
const RETIRED_WORDMARK = /Marbles\s+Generations|'Generations'|"Generations"/;

describe('public display name', () => {
  it('app.json uses the current brand', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.name).toBe(DISPLAY_NAME);
  });

  it('store-asset generator draws the current wordmark, not the retired one', () => {
    const src = read('scripts/gen_store_assets.js');
    // These strings are drawn with fillText onto the feature graphic + icon
    // that are uploaded to Play. A stale wordmark here ships the wrong brand
    // even when app.json is correct.
    expect(src).toContain("fillText('Marble'");
    expect(src).toContain("fillText('Universe'");
    expect(src).not.toMatch(RETIRED_WORDMARK);
  });
});

describe('immutable identity (must NOT be renamed)', () => {
  it('android package is unchanged', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.android.package).toBe(PACKAGE);
  });

  it('expo slug is unchanged', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.slug).toBe(SLUG);
  });
});
