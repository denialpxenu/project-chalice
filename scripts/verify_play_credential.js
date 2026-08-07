#!/usr/bin/env node
/**
 * Verify the Play Developer API service-account credential WITHOUT uploading.
 *
 * ============================================================================
 * WHY THIS SCRIPT EXISTS — `eas submit --dry-run` DOES NOT EXIST
 * ============================================================================
 * docs/PLAY_SERVICE_ACCOUNT.md used to instruct running:
 *
 *     eas submit --platform android --profile production --dry-run
 *
 * There is no such flag on `eas submit` (verified against eas-cli 21.7.0 --help;
 * the flags are --id, --latest, --path, --url, --non-interactive, --wait...).
 * It fails with `Nonexistent flag: --dry-run`, which tells you NOTHING about the
 * credential — the CLI rejects the command line before it ever authenticates.
 *
 * Worse, the real `eas submit` is not a safe verification step either: the only
 * way it exercises the credential is by actually submitting a build. There is no
 * no-op mode. So a "did my service account work?" check has to bypass EAS and
 * talk to Google directly, which is what this does.
 *
 * WHAT IT ACTUALLY PROVES
 * -----------------------
 *  1. The JSON is a service-account key and is structurally complete.
 *  2. The private key can sign a JWT that Google's OAuth endpoint ACCEPTS
 *     (catches a revoked/deleted key, a mangled newline in private_key, and
 *     clock skew — all of which surface as invalid_grant).
 *  3. The resulting token has androidpublisher scope AND the service account has
 *     been granted access to THIS package in Play Console — by opening an edit
 *     against the real package name, then immediately deleting it.
 *
 * An "edit" is the Play API's transaction handle. Creating and deleting one is
 * the lightest operation that touches package-level permission, and it uploads
 * nothing and changes nothing. This is the closest honest equivalent of a dry
 * run.
 *
 * ============================================================================
 * THE FIRST RELEASE STILL CANNOT BE AUTOMATED
 * ============================================================================
 * A PASS here does NOT mean `eas submit` will work for release #1. Google
 * requires the first AAB for a package to be uploaded through the console by
 * hand; the API cannot create the initial release. This script passing and
 * `eas submit` failing on release #1 is EXPECTED — see §7 of the doc.
 *
 * Uses only Node stdlib crypto + fetch. No deps, so it cannot rot.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEY_PATH =
  process.env.PLAY_SERVICE_ACCOUNT_PATH ??
  path.join(__dirname, '..', '.secrets', 'play-service-account.json');

/** Read the package name from app.json so it cannot drift from the build. */
const packageName = (() => {
  try {
    const appJson = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'),
    );
    return appJson?.expo?.android?.package ?? null;
  } catch {
    return null;
  }
})();

const b64url = (buf) =>
  Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const fail = (msg, detail) => {
  console.error(`\nFAIL: ${msg}`);
  if (detail) console.error(String(detail).slice(0, 900));
  process.exit(1);
};

const main = async () => {
  // ---- 1. the key file -----------------------------------------------------
  if (!fs.existsSync(KEY_PATH)) {
    fail(`no key at ${KEY_PATH}`, 'Set PLAY_SERVICE_ACCOUNT_PATH or place the file there.');
  }

  let key;
  try {
    key = JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'));
  } catch (e) {
    fail('key file is not valid JSON', e.message);
  }

  console.log('credential');
  console.log('  type    ', key.type);
  console.log('  email   ', key.client_email);
  console.log('  project ', key.project_id);
  console.log('  has key ', !!key.private_key);

  if (key.type !== 'service_account') {
    fail(`type is '${key.type}', expected 'service_account'`,
      'An OAuth client ID or an API key will not work here.');
  }
  for (const f of ['client_email', 'private_key', 'token_uri']) {
    if (!key[f]) fail(`key is missing '${f}'`);
  }
  /**
   * A private_key whose newlines were flattened to the literal characters \n is
   * a common breakage when the key is passed through an env var or a JSON
   * re-encode. crypto would fail later with an opaque error, so name it here.
   */
  if (!key.private_key.includes('\n')) {
    fail('private_key contains no real newlines',
      'It was probably stored with escaped \\n. Restore the original file.');
  }
  if (!packageName) fail('could not read expo.android.package from app.json');
  console.log('  package ', packageName);

  // ---- 2. sign a JWT and exchange it for an access token -------------------
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: key.token_uri,
    iat: now,
    exp: now + 3600,
  };
  const signingInput = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify(claim),
  )}`;

  let assertion;
  try {
    const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), key.private_key);
    assertion = `${signingInput}.${b64url(sig)}`;
  } catch (e) {
    fail('could not sign with private_key', e.message);
  }

  console.log('\nexchanging JWT for an access token...');
  const tokenRes = await fetch(key.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const tokenBody = await tokenRes.json().catch(() => ({}));

  if (!tokenRes.ok || !tokenBody.access_token) {
    const err = tokenBody.error ?? `HTTP ${tokenRes.status}`;
    const hint =
      err === 'invalid_grant'
        ? 'The key was deleted/revoked in Cloud Console, or this machine\'s clock is skewed.'
        : err === 'invalid_scope'
          ? 'The androidpublisher API is not enabled on the Cloud project.'
          : JSON.stringify(tokenBody);
    fail(`token exchange rejected: ${err}`, hint);
  }
  console.log('  OK — token acquired, androidpublisher scope granted');

  // ---- 3. prove package-level permission via an edit ----------------------
  console.log(`\nopening an edit against ${packageName}...`);
  const editRes = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/edits`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenBody.access_token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    },
  );
  const editBody = await editRes.json().catch(() => ({}));

  if (!editRes.ok) {
    const msg = editBody?.error?.message ?? `HTTP ${editRes.status}`;
    /**
     * A 403 has THREE very different causes and they need different actions.
     * Google returns all of them as 403, so branch on the MESSAGE, not the code.
     * Reporting "grant permissions in Play Console" for a disabled API sends you
     * to the wrong console entirely — which is exactly what happened on the
     * first real run of this script.
     */
    let hint;
    if (/has not been used in project|is disabled/i.test(msg)) {
      const proj = key.project_id;
      hint =
        'The Android Publisher API is NOT ENABLED on the Cloud project.\n' +
        'This is a GOOGLE CLOUD CONSOLE problem, not a Play Console one — no\n' +
        'amount of Play permission granting will fix it. Enable it:\n' +
        `  https://console.cloud.google.com/apis/library/androidpublisher.googleapis.com?project=${proj}\n` +
        'or: gcloud services enable androidpublisher.googleapis.com --project ' + proj + '\n' +
        'Then wait a few minutes for propagation and re-run this script.';
    } else if (editRes.status === 403) {
      hint =
        'AUTH WORKED but this service account lacks access to this package.\n' +
        'Play Console -> Users and permissions -> invite ' + key.client_email + '\n' +
        'and grant release-to-testing-track on this app. Propagation is not instant.';
    } else {
      hint = {
        401: 'Token rejected at the API. Re-run; if it persists the key is bad.',
        404: 'No app record for ' + packageName + ' in Play Console. Create the app first.',
      }[editRes.status];
    }
    fail(`edits.insert failed: ${msg}`, hint);
  }

  console.log(`  OK — edit ${editBody.id} created; permission on this package confirmed`);

  // Clean up. An abandoned edit is harmless and expires on its own, but leaving
  // them behind makes the console's edit list noisy and confuses later debugging.
  const del = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/edits/${editBody.id}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    },
  );
  console.log(
    del.ok || del.status === 204
      ? '  edit deleted — nothing was uploaded or changed'
      : `  WARNING: could not delete edit ${editBody.id} (harmless; it expires)`,
  );

  console.log('\nPASS — the service account can talk to Play for this package.');
  console.log(
    'NOTE: release #1 must still be uploaded MANUALLY via Play Console.\n' +
      '      The API cannot create the first release for a package, so\n' +
      '      `eas submit` failing on the first submission is expected.',
  );
};

main().catch((e) => fail('unexpected error', e?.stack ?? e));
