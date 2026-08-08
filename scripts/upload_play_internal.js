#!/usr/bin/env node
/**
 * Upload an AAB to the Play internal testing track via androidpublisher v3.
 * Usage: node scripts/upload_play_internal.js /path/to/app.aab
 * Auth: .secrets/play-service-account.json (JWT -> access token, no deps).
 */
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

const PKG = 'com.onyxmoon.marblesgenerations';
const KEY_PATH = path.join(__dirname, '..', '.secrets', 'play-service-account.json');
const aabPath = process.argv[2];
if (!aabPath || !fs.existsSync(aabPath)) {
  console.error('usage: upload_play_internal.js <aab>');
  process.exit(1);
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

async function getToken() {
  const key = JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: key.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const sig = b64url(signer.sign(key.private_key));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${header}.${claims}.${sig}`,
  });
  const j = await res.json();
  if (!j.access_token) throw new Error('token failure: ' + JSON.stringify(j));
  return j.access_token;
}

async function api(token, method, url, body, contentType) {
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(contentType ? { 'content-type': contentType } : {}),
    },
    body,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${text.slice(0, 500)}`);
  return json;
}

(async () => {
  const token = await getToken();
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;

  const edit = await api(token, 'POST', `${base}/edits`);
  console.log('edit opened:', edit.id);

  const bundle = await api(
    token,
    'POST',
    `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PKG}/edits/${edit.id}/bundles?uploadType=media`,
    fs.readFileSync(aabPath),
    'application/octet-stream'
  );
  console.log('bundle uploaded: versionCode', bundle.versionCode, 'sha256', bundle.sha256);

  const track = await api(
    token,
    'PUT',
    `${base}/edits/${edit.id}/tracks/internal`,
    JSON.stringify({
      track: 'internal',
      releases: [
        {
          versionCodes: [String(bundle.versionCode)],
          status: 'completed',
        },
      ],
    }),
    'application/json'
  );
  console.log('track set:', JSON.stringify(track));

  const commit = await api(token, 'POST', `${base}/edits/${edit.id}:commit`);
  console.log('edit committed:', commit.id);
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
