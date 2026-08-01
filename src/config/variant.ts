/**
 * Build variant.
 *
 * ============================================================================
 * THE VARIABLE MUST BE `EXPO_PUBLIC_`-PREFIXED
 * ============================================================================
 * `babel-preset-expo`'s inline-env-vars plugin substitutes `process.env.X` at
 * bundle time ONLY when X starts with `EXPO_PUBLIC_` (see
 * node_modules/babel-preset-expo/build/inline-env-vars.js). Anything else is left
 * as a live `process.env` lookup.
 *
 * This was originally written as `process.env.APP_VARIANT`, which meant:
 *   - no inlining, so no dead-stripping — the guarded JSX shipped in every build
 *   - `process.env` is a near-empty shim in React Native, so the lookup returned
 *     undefined ON DEVICE
 *   - the old fallback then resolved to 'preview', making IS_PREVIEW TRUE IN
 *     PRODUCTION
 *
 * Both consequences shipped: the debug level-skip rail (a cheat vector against a
 * server-authoritative shared count) was live in production, and the HUD printed
 * the fill TARGET — the exact number the guessing mechanic pays tokens to guess
 * and which the server deliberately withholds and jitters.
 *
 * Verified by exporting a production bundle and grepping for the gated OTA
 * string; see tests/variantInlining.test.ts.
 *
 * ============================================================================
 * IT MUST FAIL CLOSED
 * ============================================================================
 * An unset or unrecognised variant now resolves to PRODUCTION. The old default
 * was 'preview', on the reasoning that a local `expo start` should get debug
 * affordances — but that put the safe case and the failure case on the same
 * branch, so a misconfigured build silently became a debug build.
 *
 * The asymmetry is stark: guessing "preview" wrong ships cheat controls and leaks
 * the answer to a monetised mechanic; guessing "production" wrong costs a
 * developer a +/- button until they set the variable. `eas.json` sets it
 * explicitly for development and preview, and `.env` can set it locally.
 *
 * See docs/PRODUCT_DECISIONS.md §5.
 */

export type AppVariant = 'development' | 'preview' | 'production';

/**
 * MUST be read as a literal `process.env.EXPO_PUBLIC_APP_VARIANT` member
 * expression. Destructuring it or building the key dynamically defeats the babel
 * plugin, which only rewrites static member access.
 */
const RAW = process.env.EXPO_PUBLIC_APP_VARIANT;

export const APP_VARIANT: AppVariant =
  RAW === 'development' || RAW === 'preview' ? RAW : 'production';

export const IS_PRODUCTION = APP_VARIANT === 'production';

/**
 * True when preview-only affordances (debug level +/- buttons, the OTA version
 * string, the fill-target readout) should be compiled in.
 */
export const IS_PREVIEW = !IS_PRODUCTION;
