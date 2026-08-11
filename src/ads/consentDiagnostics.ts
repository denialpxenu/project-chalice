/**
 * Classify a UMP (consent) failure so the log line names its own cause.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * `ensureConsent()` fails closed: any thrown error switches ads off for the
 * session. That is correct, but it made two very different situations produce
 * the same output:
 *
 *   1. The AdMob ACCOUNT has no privacy message configured for the app. The
 *      binary is fine. No rebuild, OTA, or env-var change can ever fix it.
 *   2. A transient network failure. Retrying works.
 *
 * In the field, (1) was misread as (2)-or-worse: the SDK helpfully echoes the
 * app id it received, which reads like an id mismatch and sent a whole session
 * into byte-verifying an app id that was already correct. The id in that message
 * is NOT an accusation — the SDK prints it on every publisher-config failure.
 *
 * So the classifier's job is narrow and specific: say ACCOUNT-SIDE out loud, and
 * say that rebuilding will not help.
 *
 * Pure, dependency-free, and NEVER THROWS — it runs inside a catch block, where
 * a throw would upgrade a diagnosable ad outage into a crash.
 */

export type ConsentFailureKind =
  | 'PUBLISHER_MISCONFIGURED'
  | 'NETWORK'
  | 'UNKNOWN';

export type ConsentFailure = {
  kind: ConsentFailureKind;
  /** True only for causes that a later attempt could plausibly clear. */
  retryable: boolean;
  /**
   * Stated explicitly because it is the expensive wrong turn. A publisher
   * misconfiguration is invisible to the binary; rebuilding burns a build slot
   * and changes nothing.
   */
  rebuildWouldHelp: boolean;
  /** The app id the SDK reported receiving, when it echoed one. */
  receivedAppId: string | null;
  /** Human-actionable next step, naming the SYSTEM to change. */
  remedy: string;
  /** Single-line, log-safe summary. */
  summary: string;
};

/** Defensive read: `e` is `unknown` from a catch clause. */
const readString = (o: unknown, key: string): string => {
  if (!o || typeof o !== 'object') return '';
  const v = (o as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : '';
};

/**
 * Collect every place the SDK might have stashed the text. react-native-google
 * -mobile-ads surfaces the same failure as `message`, as `userInfo.message`,
 * and sometimes only as `code`, depending on version and platform.
 */
const gatherText = (e: unknown): string => {
  if (typeof e === 'string') return e;
  const parts = [
    readString(e, 'message'),
    readString(e, 'code'),
    readString(readString(e, 'userInfo') ? null : (e as never), 'x'),
  ];
  if (e && typeof e === 'object') {
    const ui = (e as Record<string, unknown>).userInfo;
    if (ui && typeof ui === 'object') {
      parts.push(readString(ui, 'message'), readString(ui, 'code'));
    }
  }
  return parts.filter(Boolean).join(' | ');
};

const APP_ID_RE = /`?(ca-app-pub-\d+~\d+)`?/;

/**
 * Matched on the distinctive phrases rather than on `consent-update-failed`
 * alone: that code also covers genuine network failures, so keying off it would
 * mislabel a blip as an account problem and vice versa.
 */
const MISCONFIG_MARKERS = [
  'publisher misconfiguration',
  "publisher's account configuration",
  'configured form',
  'invalid app id',
];

const NETWORK_MARKERS = ['network', 'timeout', 'timed out', 'offline', 'unreachable'];

export const classifyConsentFailure = (e: unknown): ConsentFailure => {
  const text = gatherText(e);
  const hay = text.toLowerCase();
  const receivedAppId = text.match(APP_ID_RE)?.[1] ?? null;

  const misconfigured = MISCONFIG_MARKERS.some((m) => hay.includes(m));
  const network = !misconfigured && NETWORK_MARKERS.some((m) => hay.includes(m));

  const kind: ConsentFailureKind = misconfigured
    ? 'PUBLISHER_MISCONFIGURED'
    : network
      ? 'NETWORK'
      : 'UNKNOWN';

  const remedy = misconfigured
    ? 'ACCOUNT-SIDE: in the AdMob console open Privacy & messaging and publish a ' +
      'GDPR (and IDFA, for iOS) privacy message for this app, then link the app. ' +
      'The binary is not at fault — the echoed app id is printed on every ' +
      'publisher-config failure and does NOT imply a mismatch. Rebuilding cannot fix this. ' +
      'See docs/TEST_DEVICE_SETUP.md.'
    : network
      ? 'Transient: retry with connectivity. Ads stay off this session (fail-closed).'
      : 'Unrecognised consent failure. Capture the full logcat line before rebuilding.';

  return {
    kind,
    retryable: network,
    rebuildWouldHelp: false,
    receivedAppId,
    remedy,
    summary:
      `[ads] consent ${kind}` +
      (receivedAppId ? ` receivedAppId=${receivedAppId}` : '') +
      ` retryable=${network} rebuildWouldHelp=false`,
  };
};
