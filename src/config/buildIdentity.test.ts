/**
 * BUILD IDENTITY reads.
 *
 * The value being read (`extra.applicationId`) was computed by app.config.js and
 * documented as "surfaced in the debug HUD" while NOTHING read it. These tests
 * exist because a computed-but-unread value is indistinguishable from a wrong
 * one — and the whole purpose of the suffixed applicationId is that a tester has
 * TWO builds installed and must be able to tell them apart.
 */

/**
 * Install a fake `expo-constants` exposing a chosen `extra`.
 *
 * MUST use doMock rather than mutating the imported Constants object:
 * `jest.resetModules()` gives the module under test a FRESH copy of
 * expo-constants, which discards any mutation made to the previously-imported
 * instance. That harness bug initially failed every positive case while the
 * module was correct — worth keeping in mind, because the symptom (only the
 * "value present" cases fail) looks exactly like a broken reader.
 */
const load = (extra: unknown) => {
  jest.resetModules();
  jest.doMock('expo-constants', () => ({
    __esModule: true,
    default: { expoConfig: extra === undefined ? undefined : { extra } },
  }));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('./buildIdentity');
};

/** Sentinel for "expoConfig itself is absent", distinct from "extra is empty". */
const NO_CONFIG = undefined;

describe('applicationId', () => {
  it('reads the id emitted by app.config.js', () => {
    expect(
      load({ applicationId: 'com.onyxmoon.marblesgenerations.preview' }).applicationId(),
    ).toBe('com.onyxmoon.marblesgenerations.preview');
  });

  it('returns null rather than guessing when the value is missing', () => {
    /**
     * "Could not determine the package" and "the package is production" are
     * different statements. Coercing the first into the second sends a tester to
     * check the wrong app, which is the exact confusion this module exists to
     * remove.
     */
    expect(load({}).applicationId()).toBeNull();
  });

  it('returns null for a non-string or empty value', () => {
    for (const v of [42, null, '', {}, []]) {
      expect(load({ applicationId: v }).applicationId()).toBeNull();
    }
  });

  it('never throws when expoConfig is absent entirely', () => {
    // This renders on the launch path. A throw here would take down the game
    // screen in order to report which build took down the game screen.
    expect(() => load(NO_CONFIG).applicationId()).not.toThrow();
    expect(load(NO_CONFIG).applicationId()).toBeNull();
  });
});

describe('buildIdLabel', () => {
  it('labels a preview build', () => {
    expect(
      load({ applicationId: 'com.onyxmoon.marblesgenerations.preview' }).buildIdLabel(),
    ).toBe('PREVIEW');
  });

  it('labels a dev build distinctly', () => {
    expect(
      load({ applicationId: 'com.onyxmoon.marblesgenerations.dev' }).buildIdLabel(),
    ).toBe('DEV');
  });

  it('is NULL for the bare production id', () => {
    /**
     * Nothing to disambiguate on the build players actually install, so the HUD
     * prints no line. Showing "PRODUCTION" there would be noise on the one
     * build that must stay clean.
     */
    expect(
      load({ applicationId: 'com.onyxmoon.marblesgenerations' }).buildIdLabel(),
    ).toBeNull();
  });

  it('does not label an unknown suffix', () => {
    // A suffix app.config.js cannot emit means something else changed the id;
    // claiming to recognise it would be a false reassurance.
    expect(
      load({ applicationId: 'com.onyxmoon.marblesgenerations.staging' }).buildIdLabel(),
    ).toBeNull();
  });

  it('is not fooled by the suffix appearing mid-string', () => {
    // Must anchor to the END. `.preview.something` is not a preview build.
    const m = load({ applicationId: 'com.onyxmoon.marblesgenerations.preview.x' });
    expect(m.buildIdLabel()).toBeNull();
    expect(m.isSuffixedBuild()).toBe(false);
  });
});

describe('isSuffixedBuild', () => {
  it.each([
    ['com.onyxmoon.marblesgenerations.preview', true],
    ['com.onyxmoon.marblesgenerations.dev', true],
    ['com.onyxmoon.marblesgenerations', false],
  ])('%s -> %s', (id, expected) => {
    expect(load({ applicationId: id }).isSuffixedBuild()).toBe(expected);
  });

  it('is false when the id is unreadable', () => {
    expect(load({}).isSuffixedBuild()).toBe(false);
  });
});

describe('adsUsingTestIds', () => {
  it('passes the boolean through', () => {
    expect(load({ adsUsingTestIds: false }).adsUsingTestIds()).toBe(false);
    expect(load({ adsUsingTestIds: true }).adsUsingTestIds()).toBe(true);
  });

  it('returns null for a missing value rather than defaulting to true', () => {
    /**
     * Defaulting to `true` would render "test ads" on a build serving REAL ads —
     * the reassuring direction, and therefore the dangerous one. null renders no
     * claim at all.
     */
    expect(load({}).adsUsingTestIds()).toBeNull();
  });
});
