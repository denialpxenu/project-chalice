/**
 * Build variant.
 *
 * `APP_VARIANT` is set per-profile in eas.json (development / preview /
 * production). Metro inlines `process.env.APP_VARIANT` at bundle time, so a
 * `IS_PREVIEW` guard around JSX causes the guarded tree to be DEAD-STRIPPED from
 * the production bundle rather than merely hidden at runtime.
 *
 * That distinction is the whole point. The debug level-skip buttons drive a
 * client-side level override against a shared, server-authoritative fill count.
 * A control that is present-but-hidden is a cheat vector reachable by anyone who
 * inspects the bundle; a control that was never compiled in is not.
 *
 * Default when unset: PREVIEW. An unset variant means a local `expo start`, and
 * a developer needs the debug affordances. Production builds always set it
 * explicitly via eas.json, so this default can never silently ship.
 *
 * See docs/PRODUCT_DECISIONS.md §5.
 */

export type AppVariant = 'development' | 'preview' | 'production';

export const APP_VARIANT: AppVariant =
  (process.env.APP_VARIANT as AppVariant | undefined) ?? 'preview';

export const IS_PRODUCTION = APP_VARIANT === 'production';

/**
 * True when preview-only affordances (debug level +/- buttons, the OTA version
 * string) should be compiled in.
 */
export const IS_PREVIEW = !IS_PRODUCTION;
