// Pushes every locale's store listing to Play in ONE edit.
//
// Source of truth is the markdown: docs/STORE_LISTING.md for en-US and
// docs/store-listings/<locale>.md for the other nine. Each file's three fenced
// blocks are, in order, title / short / full. tests/storeListing.test.ts enforces
// that shape and Play's limits, so this script validates and then trusts it.
//
// ONE EDIT FOR ALL TEN LOCALES, deliberately: a Play edit is a transaction. Ten
// separate edits can leave the listing half-translated if #6 fails, and a
// half-translated listing is live and visible. One edit either commits whole or
// changes nothing.
//
// Usage:
//   node scripts/push_play_listings.js            # dry run: stage, then discard
//   node scripts/push_play_listings.js --commit   # actually publish
//
// KNOWN 403: a service account provisioned as Release manager can open an edit
// and stage listings, then fail at :commit with PERMISSION_DENIED. Store listing
// text is "store presence", a different Play permission from releases. Grant
// "Edit store listing, pricing & distribution" in Play Console -> Users and
// permissions. The dry run costs nothing, so always run it first.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const COMMIT = process.argv.includes('--commit');
const PKG = 'com.onyxmoon.marblesgenerations';
const SA_PATH = './.secrets/play-service-account.json';

// Must match src/i18n/locales.ts. These are Play Console locale codes.
const LOCALES = [
  'en-US',
  'hi-IN',
  'es-419',
  'pt-BR',
  'id',
  'ru-RU',
  'ja-JP',
  'de-DE',
  'fr-FR',
  'ko-KR',
];

const LIMITS = { title: 30, shortDescription: 80, fullDescription: 4000 };

const listingPath = (locale) =>
  locale === 'en-US'
    ? path.join('docs', 'STORE_LISTING.md')
    : path.join('docs', 'store-listings', `${locale}.md`);

/** Codepoints, not UTF-16 units — CJK/Devanagari must not be over-counted. */
const len = (s) => Array.from(s).length;

function readListing(locale) {
  const p = listingPath(locale);
  if (!fs.existsSync(p)) throw new Error(`${locale}: missing ${p}`);
  const raw = fs.readFileSync(p, 'utf8');
  const blocks = [...raw.matchAll(/```\n([\s\S]*?)```/g)].map((m) =>
    m[1].replace(/\n+$/, ''),
  );
  if (blocks.length !== 3) {
    throw new Error(`${locale}: expected 3 fenced blocks in ${p}, got ${blocks.length}`);
  }
  const [title, shortDescription, fullDescription] = blocks;
  const listing = { language: locale, title, shortDescription, fullDescription };
  for (const [field, limit] of Object.entries(LIMITS)) {
    const n = len(listing[field]);
    if (n === 0) throw new Error(`${locale}: ${field} is empty`);
    if (n > limit) {
      throw new Error(`${locale}: ${field} is ${n} chars, limit ${limit}`);
    }
  }
  if (title !== 'Marble Universe') {
    // The listing title must match the app's display name in every language.
    throw new Error(`${locale}: title must be the untranslated brand, got "${title}"`);
  }
  return listing;
}

function b64(o) {
  return Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString(
    'base64url',
  );
}

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64({ alg: 'RS256', typ: 'JWT' });
  const claims = b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const jwt = `${header}.${claims}.${signer.sign(sa.private_key, 'base64url')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body:
      'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' +
      encodeURIComponent(jwt),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error(`token exchange failed: ${JSON.stringify(j)}`);
  return j.access_token;
}

(async () => {
  // Validate EVERY locale before opening an edit. Failing after the edit is open
  // leaves a dangling edit on the app.
  const listings = LOCALES.map(readListing);
  for (const l of listings) {
    console.log(
      `${l.language.padEnd(7)} title ${len(l.title)}/30  short ${String(
        len(l.shortDescription),
      ).padStart(2)}/80  full ${String(len(l.fullDescription)).padStart(4)}/4000`,
    );
  }
  console.log(`\n${listings.length} locales validated.\n`);

  const sa = JSON.parse(fs.readFileSync(SA_PATH, 'utf8'));
  const token = await accessToken(sa);
  const H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;

  const edit = await (await fetch(`${base}/edits`, { method: 'POST', headers: H })).json();
  if (!edit.id) throw new Error(`could not open edit: ${JSON.stringify(edit)}`);
  console.log(`edit ${edit.id} opened`);

  const discard = async () => {
    await fetch(`${base}/edits/${edit.id}`, { method: 'DELETE', headers: H });
  };

  try {
    for (const l of listings) {
      const res = await fetch(
        `${base}/edits/${edit.id}/listings/${encodeURIComponent(l.language)}`,
        { method: 'PUT', headers: H, body: JSON.stringify(l) },
      );
      const body = await res.json();
      if (!res.ok) {
        throw new Error(
          `${l.language}: PUT failed ${res.status} ${JSON.stringify(body)}`,
        );
      }
      console.log(`  staged ${l.language}`);
    }

    if (!COMMIT) {
      await discard();
      console.log('\nDRY RUN — edit discarded, Play unchanged. Re-run with --commit');
      return;
    }

    const res = await fetch(`${base}/edits/${edit.id}:commit`, {
      method: 'POST',
      headers: H,
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(
        `commit failed ${res.status} ${JSON.stringify(body)}\n` +
          'If this is 403 PERMISSION_DENIED, the service account has release\n' +
          'permission but not store-presence permission. Grant "Edit store\n' +
          'listing, pricing & distribution" in Play Console -> Users and permissions.',
      );
    }
    console.log(`\nCOMMITTED — ${listings.length} locales live on Play.`);
  } catch (e) {
    // Never leave a dangling edit behind on failure.
    await discard().catch(() => {});
    throw e;
  }
})().catch((e) => {
  console.error(`\nFAILED: ${e.message}`);
  process.exit(1);
});
