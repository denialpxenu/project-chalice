/**
 * A UMP failure must NAME ITS CAUSE.
 *
 * Field incident: on the first production build with real ad units, consent
 * failed with `code: 'consent-update-failed'` and the message "Failed to read
 * publisher's account configuration; ... lack of configured form(s)". Ads went
 * silently off (correctly — adConsent fails closed), but the only signal was a
 * generic "[ads] consent request failed" line. That is indistinguishable from a
 * network blip, and the app id echoed in the message made it look like a
 * misconfigured build. Hours went to verifying an app id that was already
 * byte-correct.
 *
 * The distinction that matters:
 *   - PUBLISHER_MISCONFIGURED -> nothing to fix in the app. Fix the AdMob
 *     account (create a GDPR/IDFA message). Rebuilding CANNOT help.
 *   - transient/other -> retryable, may be network.
 *
 * classifyConsentFailure() exists so the log line states which, and so the
 * runbook can be pointed at from the device output.
 */

import { classifyConsentFailure } from './consentDiagnostics';

const publisherMisconfig = {
  code: 'consent-update-failed',
  message:
    "Publisher misconfiguration: Failed to read publisher's account configuration; " +
    'this could be caused by an invalid app ID or lack of configured form(s). ' +
    'Verify that your app ID is correct and that you have configured one or more ' +
    'forms for this application, then try again. Received app ID: ' +
    '`ca-app-pub-1170305607044043~9999999999`.',
};

describe('classifyConsentFailure', () => {
  it('identifies a publisher misconfiguration as ACCOUNT-side', () => {
    const c = classifyConsentFailure(publisherMisconfig);
    expect(c.kind).toBe('PUBLISHER_MISCONFIGURED');
    // The single most costly wrong conclusion is "rebuild the app".
    expect(c.rebuildWouldHelp).toBe(false);
    expect(c.retryable).toBe(false);
  });

  it('extracts the app id the SDK actually received', () => {
    // Comparing this against the configured id is what proves the build is
    // innocent, so it must be machine-readable, not buried in prose.
    expect(classifyConsentFailure(publisherMisconfig).receivedAppId).toBe(
      'ca-app-pub-1170305607044043~9999999999',
    );
  });

  it('names the fix as creating a UMP message, not editing the app', () => {
    const { remedy } = classifyConsentFailure(publisherMisconfig);
    expect(remedy).toMatch(/privacy|message|form/i);
    expect(remedy).toMatch(/AdMob/i);
  });

  it('treats a network error as retryable and NOT account-side', () => {
    const c = classifyConsentFailure({ code: 'network-error', message: 'timeout' });
    expect(c.kind).not.toBe('PUBLISHER_MISCONFIGURED');
    expect(c.retryable).toBe(true);
  });

  it('never throws on junk input', () => {
    // This runs inside a catch block. A classifier that throws would replace a
    // diagnosable ad failure with an unhandled crash.
    for (const junk of [null, undefined, 'str', 42, {}, [], new Error('x')]) {
      expect(() => classifyConsentFailure(junk)).not.toThrow();
    }
    expect(classifyConsentFailure(null).kind).toBe('UNKNOWN');
  });

  it('detects misconfiguration from the message alone when code is absent', () => {
    // Some SDK versions surface only userInfo.message.
    const c = classifyConsentFailure({ message: publisherMisconfig.message });
    expect(c.kind).toBe('PUBLISHER_MISCONFIGURED');
  });

  it('produces a one-line summary naming the cause', () => {
    const line = classifyConsentFailure(publisherMisconfig).summary;
    expect(line).toMatch(/PUBLISHER_MISCONFIGURED/);
    expect(line).not.toMatch(/\n/);
  });
});
