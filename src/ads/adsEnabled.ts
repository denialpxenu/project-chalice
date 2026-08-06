/**
 * ADS MASTER SWITCH + DEFERRED-PROBE POLICY.
 *
 * ============================================================================
 * WHY THIS EXISTS — THIRD GREY SCREEN ON THE ENTRY PATHS (2026-08-06)
 * ============================================================================
 * Commit 33cedac fixed a grey screen by moving `ensureConsent()` (which presents
 * a native UMP activity) out of the game screen's mount effect. That was a real
 * cause but not the whole one: the SAME mount effect still called
 * `isAdsAvailable()`, and that function's entire job is to
 * `require('react-native-google-mobile-ads')`.
 *
 * On Android that require resolves the TurboModule/native package for the Google
 * Mobile Ads SDK on the JS thread, at the exact moment `expo-gl` is handing a
 * surface to the renderer. So the native touch that raced the GL surface was
 * never removed — only the dialog on top of it was. Begin, create and join all
 * mount `GameScreen`, which is why all three fail identically, again.
 *
 * Two mechanisms here, deliberately separate:
 *
 *  1. `ADS_ENABLED` — a build-time kill switch. Set
 *     `EXPO_PUBLIC_ADS_ENABLED=false` and NOTHING in src/ads ever touches the
 *     native module. This is what makes the diagnosis provable instead of
 *     argued: one OTA with ads off, and if the entry paths work, the ads module
 *     is the cause.
 *
 *  2. `ADS_PROBE_DELAY_MS` — when ads ARE enabled, the availability probe is
 *     deferred until well after the first frame. The module is not needed until
 *     the player taps WATCH, which cannot happen before level 2, so there is no
 *     value in resolving it during mount.
 *
 * ============================================================================
 * THE VARIABLE MUST BE `EXPO_PUBLIC_`-PREFIXED
 * ============================================================================
 * `babel-preset-expo` only inlines `process.env.X` when X starts with
 * `EXPO_PUBLIC_`; anything else stays a live lookup against React Native's
 * near-empty `process.env` shim and resolves to undefined ON DEVICE. That exact
 * mistake already shipped twice (see src/config/variant.ts and
 * src/ads/rewardedAd.ts). Read as a static member expression — destructuring or
 * a computed key defeats the plugin.
 *
 * FAILS OPEN, ON PURPOSE — the opposite of `variant.ts`
 * ----------------------------------------------------
 * An unset value means ads are ENABLED. Ads are revenue; silently shipping a
 * production build with monetisation switched off because an env var was missing
 * is a worse outcome than the thing this guards. Only the literal string
 * `'false'` disables. `variant.ts` fails closed because guessing wrong there
 * leaks a paid mechanic's answer; guessing wrong here costs money we can see in
 * the dashboard within a day.
 */

const RAW_ENABLED = process.env.EXPO_PUBLIC_ADS_ENABLED;

/** False ONLY when explicitly set to 'false'. Unset => enabled. */
export const ADS_ENABLED = RAW_ENABLED !== 'false';

/**
 * How long after entering the game screen before the native ads module may be
 * required.
 *
 * 4s is not a guess at how long the GL surface takes — it is chosen to be far
 * beyond it. The first cadence level that can carry an offer is level 2, which
 * takes a player at least a full vessel to reach, so nothing observable is lost
 * by being generous. Shortening this to "just after mount" is what caused the
 * bug; if you are tempted to tune it down, don't.
 */
export const ADS_PROBE_DELAY_MS = 4_000;

/**
 * Whether the ads native module may be touched at all.
 *
 * Every entry point in src/ads that calls `require()` must consult this FIRST,
 * so the kill switch is a single check rather than a convention. Callers that
 * skip it reintroduce the crash class the switch exists to eliminate.
 */
export const adsModuleAllowed = (): boolean => ADS_ENABLED;
