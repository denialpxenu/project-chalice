/**
 * BUILD IDENTITY — which app is this, actually?
 *
 * ============================================================================
 * WHY THIS EXISTS
 * ============================================================================
 * Non-production variants get a SUFFIXED applicationId (see app.config.js) so a
 * sideloaded preview build and the Play build can coexist on one device without
 * INSTALL_FAILED_UPDATE_INCOMPATIBLE. Coexistence is the whole point — which
 * means a tester will have TWO Marble Universe icons installed at once.
 *
 * That creates a new failure mode: a bug reported against the wrong build. "It
 * still crashes" is unanswerable when nobody knows whether the running app is
 * `...marblesgenerations` or `...marblesgenerations.preview`, and the two carry
 * different bundles, different signing keys and different OTA channels.
 *
 * app.config.js already computes `extra.applicationId` and its comment claimed
 * it was "surfaced in the debug HUD". It was not — nothing read it. This module
 * closes that gap, because a value that is computed but never displayed is
 * indistinguishable from one that is wrong.
 *
 * READ FROM `expo-constants`, NOT FROM process.env
 * -----------------------------------------------
 * The suffix is decided at PREBUILD time by app.config.js and baked into the
 * native manifest. Re-deriving it in JS from EXPO_PUBLIC_APP_VARIANT would be a
 * second implementation of the same rule, free to disagree with the manifest —
 * and the disagreement would appear exactly when the HUD is being trusted to
 * settle which build is running. `extra` is emitted by the same config pass that
 * set the package name, so it cannot drift.
 *
 * NEVER THROWS
 * ------------
 * This renders inside the HUD on the launch path. `expo-constants` is a native
 * module, so every read is defensive: an unreadable value degrades to null and
 * the HUD line is simply omitted. A crash here would take down the game screen
 * to tell someone which build crashed the game screen.
 */

import Constants from 'expo-constants';

/** Suffixes app.config.js may append. Mirrors ID_SUFFIX there. */
const KNOWN_SUFFIXES = ['.dev', '.preview'] as const;

type ExtraLike = {
  applicationId?: unknown;
  adsUsingTestIds?: unknown;
};

/**
 * `expoConfig` is the modern field; `manifest2`/`manifest` are older shapes and
 * are absent in some runtimes. Checked in order rather than assuming one, since
 * an OTA bundle can land on a binary built by a different SDK minor.
 */
const readExtra = (): ExtraLike => {
  try {
    const c = Constants as unknown as {
      expoConfig?: { extra?: ExtraLike };
      manifest?: { extra?: ExtraLike };
    };
    return c?.expoConfig?.extra ?? c?.manifest?.extra ?? {};
  } catch {
    return {};
  }
};

/**
 * The running build's applicationId, or null when unreadable.
 *
 * null is deliberately NOT coerced to a guess. "I could not determine the
 * package" and "the package is the production one" are different statements, and
 * printing the latter when we mean the former is how a tester is sent to check
 * the wrong app.
 */
export const applicationId = (): string | null => {
  const raw = readExtra().applicationId;
  return typeof raw === 'string' && raw.length > 0 ? raw : null;
};

/** True when this build carries a non-production (suffixed) applicationId. */
export const isSuffixedBuild = (): boolean => {
  const id = applicationId();
  if (id === null) return false;
  return KNOWN_SUFFIXES.some((s) => id.endsWith(s));
};

/**
 * Short HUD label, or null when nothing useful can be said.
 *
 * Shows only the SUFFIX (`preview` / `dev`), not the whole reverse-DNS id: the
 * full string is 40+ characters, would wrap the HUD, and every character before
 * the suffix is identical between the builds being distinguished. For a bare
 * production id there is nothing to disambiguate, so it returns null rather
 * than printing noise on the build players actually get.
 */
export const buildIdLabel = (): string | null => {
  const id = applicationId();
  if (id === null) return null;
  for (const s of KNOWN_SUFFIXES) {
    if (id.endsWith(s)) return s.slice(1).toUpperCase();
  }
  return null;
};

/**
 * True when a build is serving TEST ad ids.
 *
 * Surfaced beside the build id because the two are read together: "preview +
 * test ids" is the expected safe state, whereas "production + test ids" is a
 * misconfiguration losing revenue, and "preview + real ids" is a click-fraud
 * risk. Reading them from one place makes that judgement possible at a glance.
 */
export const adsUsingTestIds = (): boolean | null => {
  const raw = readExtra().adsUsingTestIds;
  return typeof raw === 'boolean' ? raw : null;
};
