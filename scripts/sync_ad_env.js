#!/usr/bin/env node
/**
 * Sync the AdMob ad-unit vars from the EAS `production` environment into local
 * `.env`, and set the variant so `rewardedUnitId()` resolves the REAL unit.
 *
 * WHY A SCRIPT AND NOT COPY-PASTE
 * -------------------------------
 * `eas update` bundles LOCALLY from `.env`; only `eas build` reads the EAS
 * environment. So the ad unit must exist in BOTH places or every OTA ships
 * Google's sample unit — which has no SSV config and can never pay. That was the
 * actual cause of 15 minted tickets with zero callbacks on 2026-08-12.
 *
 * The ids are long digit runs, and automated phone-number/secret redaction
 * mangles those when they pass through tool output or a chat thread. A mangled
 * id reads as a mismatch that does not exist. So this script moves the values
 * without ever printing them, and reports only derived facts (length, sha256
 * prefix, provenance booleans).
 *
 * Usage: node scripts/sync_ad_env.js [--commit]
 */
const { execFileSync } = require('child_process');
const { readFileSync, writeFileSync, copyFileSync, existsSync } = require('fs');
const crypto = require('crypto');

const COMMIT = process.argv.includes('--commit');
const ENV_PATH = '.env';

const WANT = [
  'EXPO_PUBLIC_ADMOB_ANDROID_APP_ID',
  'EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID',
];

const fp = (v) =>
  `len=${v.length} sha256[8]=${crypto.createHash('sha256').update(v).digest('hex').slice(0, 8)}`;

// --- read the EAS production environment -------------------------------------
let listing;
try {
  listing = execFileSync(
    'npx',
    ['eas-cli@21', 'env:list', '--environment', 'production'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  );
} catch (e) {
  console.error('FATAL could not read EAS env:', e.message);
  process.exit(1);
}

const fromEas = new Map();
for (const line of listing.split('\n')) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m) fromEas.set(m[1], m[2].trim());
}

const missing = WANT.filter((k) => !fromEas.get(k));
if (missing.length) {
  console.error(
    'FATAL these are not set in the EAS production environment:\n  ' +
      missing.join('\n  ') +
      '\nSet them there first; this script only mirrors, it does not invent ids.',
  );
  process.exit(1);
}

// Sanity-check the SHAPES without printing values. App ids use `~`, unit ids use
// `/` — mixing them is the classic error, and a wrong app id is a launch CRASH
// because the native SDK reads it from the manifest during init.
const appId = fromEas.get('EXPO_PUBLIC_ADMOB_ANDROID_APP_ID');
const unitId = fromEas.get('EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID');
if (!/^ca-app-pub-\d{16}~\d{10}$/.test(appId)) {
  console.error('FATAL app id has wrong shape (expected ca-app-pub-<16>~<10>)');
  process.exit(1);
}
if (!/^ca-app-pub-\d{16}\/\d{10}$/.test(unitId)) {
  console.error('FATAL unit id has wrong shape (expected ca-app-pub-<16>/<10>)');
  process.exit(1);
}
// Google's sample publisher. Mirroring this would reproduce the very bug.
if (appId.includes('3940256099942544') || unitId.includes('3940256099942544')) {
  console.error("FATAL EAS holds Google's SAMPLE ids — those can never pay.");
  process.exit(1);
}

const current = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : '';

const upsert = (text, key, value) => {
  const re = new RegExp(`^${key}=.*$`, 'm');
  return re.test(text) ? text.replace(re, `${key}=${value}`) : text;
};

let next = current;

// 1. The variant. rewardedUnitId() requires production AND a unit id; either
//    missing yields the sample unit.
if (/^EXPO_PUBLIC_APP_VARIANT=/m.test(next)) {
  next = upsert(next, 'EXPO_PUBLIC_APP_VARIANT', 'production');
} else {
  next += '\nEXPO_PUBLIC_APP_VARIANT=production\n';
}

// 2. The ad ids, appended with a comment explaining why they must live here.
if (!/EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID=/.test(next)) {
  next +=
    '\n# REAL AdMob ids. Required HERE (not only in the EAS environment) because\n' +
    '# `eas update` bundles locally from .env. Without these, rewardedUnitId()\n' +
    "# falls back to Google's SAMPLE unit, which has no SSV configuration and\n" +
    '# therefore CANNOT EVER pay a token — 2026-08-12, 15 tickets / 0 callbacks.\n' +
    '# Test-device ids above keep these impressions non-billable.\n';
  for (const k of WANT) next += `${k}=${fromEas.get(k)}\n`;
} else {
  for (const k of WANT) next = upsert(next, k, fromEas.get(k));
}

console.log('app id   :', fp(appId), '(shape ok, not sample)');
console.log('unit id  :', fp(unitId), '(shape ok, not sample)');
console.log('variant  : production');
console.log('mode     :', COMMIT ? 'WRITING .env' : 'DRY RUN');

if (!COMMIT) {
  console.log('\nDRY RUN — .env untouched. Re-run with --commit.');
  process.exit(0);
}

copyFileSync(ENV_PATH, `${ENV_PATH}.bak`);
writeFileSync(ENV_PATH, next);

// Read back. Never trust a write.
const after = readFileSync(ENV_PATH, 'utf8');
const ok =
  after.includes(`EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID=${unitId}`) &&
  after.includes(`EXPO_PUBLIC_ADMOB_ANDROID_APP_ID=${appId}`) &&
  /^EXPO_PUBLIC_APP_VARIANT=production$/m.test(after);
console.log(ok ? '\nOK .env updated and verified by readback' : '\nFAILED readback');
process.exit(ok ? 0 : 1);
