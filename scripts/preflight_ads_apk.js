#!/usr/bin/env node
/**
 * PREFLIGHT AN APK FOR THE AD PATH — before spending time on a device.
 *
 * WHY THIS EXISTS
 * ---------------
 * On 2026-08-11 an operator grepped logcat for the AdMob test-device lines from
 * Expo Go and got nothing. Expo Go has no native ads module, so that test could
 * never have passed — but nothing told them that, and the manual checks they'd
 * reach for BOTH lie:
 *
 *   1. `unzip` is not installed in this WSL image, so `unzip -l | grep gms/ads`
 *      returns 0 matches for every APK, present or not.
 *   2. AndroidManifest.xml in a built APK is BINARY XML with UTF-16 strings, so
 *      `strings | grep ca-app-pub` finds no ad ids even when they are there.
 *
 * Both produce a confident FALSE NEGATIVE. This script asks the binary properly.
 *
 * Usage:
 *   node scripts/preflight_ads_apk.js /tmp/mu_preview.apk
 *
 * Exit code 0 = this APK can serve ads. 1 = it cannot (or is not an APK).
 */

const fs = require('fs');
const zlib = require('zlib');

const apkPath = process.argv[2];
if (!apkPath) {
  console.error('usage: node scripts/preflight_ads_apk.js <path-to.apk>');
  process.exit(2);
}
if (!fs.existsSync(apkPath)) {
  console.error(`no such file: ${apkPath}`);
  process.exit(2);
}

/**
 * Minimal zip reader. Deliberately dependency-free: adding a native zip/apk
 * library to this repo's package.json would slow every EAS Build install, and
 * this script must run in an environment where `unzip` is missing.
 */
const readZipEntries = (buf) => {
  // End of central directory: scan backwards for the signature.
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66_000; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip/apk (no end-of-central-directory)');

  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = [];

  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('latin1');

    entries.push({ name, method, compSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
};

const readEntry = (buf, e) => {
  // Local header: name/extra lengths can differ from the central directory.
  const nameLen = buf.readUInt16LE(e.localOff + 26);
  const extraLen = buf.readUInt16LE(e.localOff + 28);
  const start = e.localOff + 30 + nameLen + extraLen;
  const raw = buf.slice(start, start + e.compSize);
  if (e.method === 0) return raw;
  if (e.method === 8) return zlib.inflateRawSync(raw);
  throw new Error(`unsupported compression method ${e.method} for ${e.name}`);
};

const buf = fs.readFileSync(apkPath);
const entries = readZipEntries(buf);

const findings = {};

// --- Native GMA SDK: lives in the dex, not as file paths ---
let gmaRefs = 0;
let rewardedRefs = 0;
let testDeviceApi = 0;
for (const e of entries.filter((x) => x.name.endsWith('.dex'))) {
  const dex = readEntry(buf, e);
  gmaRefs += dex.toString('latin1').split('com/google/android/gms/ads').length - 1;
  rewardedRefs += dex.toString('latin1').split('RewardedAd').length - 1;
  testDeviceApi += dex.toString('latin1').split('setTestDeviceIds').length - 1;
}
findings.gmaClassRefs = gmaRefs;
findings.rewardedAdRefs = rewardedRefs;
findings.setTestDeviceIdsRefs = testDeviceApi;

// --- Manifest: UTF-16, NOT ascii. This is the trap. ---
const manEntry = entries.find((e) => e.name === 'AndroidManifest.xml');
if (!manEntry) {
  console.error('no AndroidManifest.xml — is this really an APK?');
  process.exit(1);
}
const man16 = readEntry(buf, manEntry).toString('utf16le');
const appIds = Array.from(new Set(man16.match(/ca-app-pub-[0-9]+~[0-9]+/g) || []));
findings.admobAppIds = appIds;
findings.adIdPermission = man16.includes('com.google.android.gms.permission.AD_ID');
findings.applicationIdMetaKey = man16.includes('com.google.android.gms.ads.APPLICATION_ID');

// --- JS bundle: our own code + which unit ids + which OTA tag shipped ---
const bundleEntry = entries.find((e) => e.name.endsWith('index.android.bundle'));
if (bundleEntry) {
  const js = readEntry(buf, bundleEntry).toString('latin1');
  findings.bundleBytes = js.length;
  findings.hasTestDeviceModeLogging = js.includes('TEST DEVICE MODE');
  findings.embeddedOtaTag = (js.match(/v\d+\.\d+\.\d+\+[a-z]+/g) || [])[0] || null;
  const units = Array.from(new Set(js.match(/ca-app-pub-[0-9]+\/[0-9]+/g) || []));
  const SAMPLE_PUBLISHER = 'ca-app-pub-3940256099942544';
  findings.usesSampleAdUnits = units.some((u) => u.startsWith(SAMPLE_PUBLISHER));
  findings.usesRealAdUnits = units.some((u) => !u.startsWith(SAMPLE_PUBLISHER));
  findings.hasTestDeviceIdBaked = /EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS/.test(js)
    ? 'referenced (unset ids inline as undefined)'
    : 'inlined or absent';
  const hexIds = Array.from(new Set(js.match(/\b[0-9A-F]{32}\b/g) || []));
  findings.candidate32HexIds = hexIds.slice(0, 4);
}

console.log(`\n=== ad-path preflight: ${apkPath} ===`);
for (const [k, v] of Object.entries(findings)) {
  console.log(`  ${k.padEnd(26)} ${JSON.stringify(v)}`);
}

const canServeAds = gmaRefs > 0 && appIds.length > 0;
console.log('');
if (!canServeAds) {
  console.log('VERDICT: this binary CANNOT serve ads.');
  console.log('  No GMA classes and/or no AdMob app id in the manifest.');
  console.log('  Expo Go and pre-ads builds look like this. Do not debug logcat.');
  process.exit(1);
}

console.log('VERDICT: this binary CAN serve ads.');
if (findings.usesRealAdUnits) {
  console.log('  ⚠️  REAL ad units present — every watch is a LIVE, BILLABLE');
  console.log('      impression. Do NOT tap WATCH until Google\'s own');
  console.log('      "This request is sent from a test device." line is confirmed.');
} else if (findings.usesSampleAdUnits) {
  console.log('  Sample (test) ad units only — always fill, cannot bill.');
  console.log('  Safe to tap WATCH to harvest the device id.');
}
console.log('');
console.log('Next: launch it, tap WATCH at an offer level (>=2), then');
console.log('  "$ADB" logcat -d | grep -iE "setTestDeviceIds|TEST DEVICE MODE"');
process.exit(0);
