#!/usr/bin/env node
/**
 * promote_internal.js — take the newest uploaded bundle on the internal track
 * from `draft` to `completed`, so testers actually receive it.
 *
 * WHY THIS EXISTS
 * ---------------
 * `eas submit` prints "Submitted your app to Google Play Store!" and "All done!"
 * — and on 2026-08-11 that was true while the release sat at
 * `status: draft`, meaning **no tester device could see it**. eas.json pins
 * `releaseStatus: "draft"` deliberately (a safe default: nothing auto-ships),
 * so the upload succeeding and the build being installable are two different
 * facts, and only the second one gets a device testing anything.
 *
 * A draft release is invisible to the internal track's testers. There is no
 * error anywhere; you just wait for an update that never arrives.
 *
 * This does the smallest possible mutation: read the internal track, find the
 * highest versionCode present as a bundle, and write ONE release with
 * status=completed for it. Everything else on the track is replaced, which is
 * intentional — leftover draft releases are exactly what caused the confusion.
 *
 * Usage:
 *   node scripts/promote_internal.js            # dry run, prints the plan
 *   node scripts/promote_internal.js --commit   # actually promote
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const PKG = 'com.onyxmoon.marblesgenerations';
const KEY_PATH = path.resolve(__dirname, '..', '.secrets', 'play-service-account.json');
const COMMIT = process.argv.includes('--commit');

if (!fs.existsSync(KEY_PATH)) {
  console.error(`missing service account key at ${KEY_PATH}`);
  process.exit(2);
}
const sa = JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'));

const b64url = (b) =>
  Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Service-account JWT -> OAuth access token for androidpublisher. */
const getToken = () =>
  new Promise((resolve, reject) => {
    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/androidpublisher',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      }),
    );
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${claims}`);
    const jwt = `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
    const body = `grant_type=${encodeURIComponent(
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
    )}&assertion=${jwt}`;

    const req = https.request(
      {
        hostname: 'oauth2.googleapis.com',
        path: '/token',
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => {
          try {
            const j = JSON.parse(d);
            j.access_token ? resolve(j.access_token) : reject(new Error(d));
          } catch (e) {
            reject(new Error(d));
          }
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });

const api = (token, method, p, payload) =>
  new Promise((resolve, reject) => {
    const data = payload ? JSON.stringify(payload) : null;
    const req = https.request(
      {
        hostname: 'androidpublisher.googleapis.com',
        path: `/androidpublisher/v3/applications/${PKG}${p}`,
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        },
      },
      (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () =>
          resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null }),
        );
      },
    );
    req.on('error', reject);
    req.end(data);
  });

(async () => {
  const token = await getToken();

  const edit = await api(token, 'POST', '/edits');
  if (edit.status !== 200) throw new Error(`edits.insert ${edit.status}: ${JSON.stringify(edit.body)}`);
  const id = edit.body.id;

  // Always discard the edit on the way out, success or failure -- a dangling
  // edit blocks later ones.
  const cleanup = async () => {
    await api(token, 'DELETE', `/edits/${id}`).catch(() => {});
  };

  try {
    const bundles = await api(token, 'GET', `/edits/${id}/bundles`);
    const codes = (bundles.body?.bundles || []).map((b) => b.versionCode).sort((a, b) => a - b);
    if (codes.length === 0) throw new Error('no bundles uploaded at all');
    const target = codes[codes.length - 1];

    const track = await api(token, 'GET', `/edits/${id}/tracks/internal`);
    console.log('current internal releases:');
    for (const r of track.body?.releases || []) {
      console.log(`  status=${r.status} name=${r.name || '-'} versionCodes=${JSON.stringify(r.versionCodes || null)}`);
    }
    console.log(`\nuploaded bundles: ${JSON.stringify(codes)}`);
    console.log(`target          : versionCode ${target} -> status "completed"`);

    const already = (track.body?.releases || []).some(
      (r) => r.status === 'completed' && (r.versionCodes || []).includes(String(target)),
    );
    if (already) {
      console.log(`\nversionCode ${target} is ALREADY completed on internal. Nothing to do.`);
      await cleanup();
      return;
    }

    if (!COMMIT) {
      console.log('\nDRY RUN. Re-run with --commit to apply.');
      await cleanup();
      return;
    }

    /**
     * The release NAME must come from app.json, never a literal.
     *
     * This was hardcoded '0.1.0' and would have relabelled a 1.0.0 build as
     * 0.1.0 on the track -- Play shows this string to testers and it is what the
     * release is called forever. A version bump in app.json has to propagate
     * here or the two disagree silently, with the wrong one winning.
     */
    const releaseName = require('../app.json').expo.version;

    const put = await api(token, 'PUT', `/edits/${id}/tracks/internal`, {
      track: 'internal',
      releases: [
        {
          name: releaseName,
          versionCodes: [String(target)],
          status: 'completed',
        },
      ],
    });
    if (put.status !== 200) throw new Error(`tracks.update ${put.status}: ${JSON.stringify(put.body)}`);

    const commit = await api(token, 'POST', `/edits/${id}:commit`);
    if (commit.status !== 200) {
      // Release-manager rights can stage but not always commit; say which it is.
      throw new Error(
        `edits.commit ${commit.status}: ${JSON.stringify(commit.body)}\n` +
          'If this is 403 PERMISSION_DENIED, the service account lacks release ' +
          'permission on this track (see docs/PLAY_SERVICE_ACCOUNT.md).',
      );
    }
    console.log(`\nCOMMITTED: internal track now serves versionCode ${target} as "completed".`);
    console.log('Testers receive it after Play processes the release (usually minutes).');
  } catch (e) {
    await cleanup();
    console.error(`\nFAILED: ${e.message}`);
    process.exit(1);
  }
})();
