#!/usr/bin/env node
/**
 * Decode Kotlin metadata versions out of published play-services-ads AARs.
 *
 * WHY THIS EXISTS
 * ---------------
 * EAS Build failed with:
 *
 *   Task :react-native-google-mobile-ads:compileReleaseKotlin FAILED
 *   e: play-services-ads-25.4.0-api.jar!/META-INF/....kotlin_module
 *      Module was compiled with an incompatible version of Kotlin.
 *      The binary version of its metadata is 2.3.0, expected version is 2.1.0.
 *
 * Release notes do not state which Kotlin each ads SDK was built with, and
 * guessing costs a 4-minute remote build per attempt. This reads the answer
 * directly out of the artifacts so the compatibility ceiling is a measurement
 * rather than an assumption.
 *
 * USAGE
 *   node scripts/check_kotlin_metadata.js                  # default sweep
 *   node scripts/check_kotlin_metadata.js 24.6.0 25.4.0    # specific versions
 *
 * Requires network access to dl.google.com. No dependencies: uses Node's own
 * zlib to inflate ZIP entries, because `unzip` is NOT installed in this WSL
 * image (which is what made the first three debugging attempts silently report
 * "no classes.jar" and waste time).
 *
 * FILE FORMAT NOTES
 * -----------------
 * A `.kotlin_module` begins with a big-endian uint32 COUNT followed by COUNT
 * big-endian uint32s: the metadata version. It is NOT a protobuf varint
 * sequence -- decoding it as varints yields plausible-looking garbage, which is
 * a trap worth documenting.
 */

const https = require('https');
const zlib = require('zlib');

const EXPO_KOTLIN = [2, 1, 0];

const DEFAULT_VERSIONS = [
  '24.4.0',
  '24.6.0',
  '24.9.0',
  '25.0.0',
  '25.2.0',
  '25.4.0',
];

const url = (v) =>
  `https://dl.google.com/dl/android/maven2/com/google/android/gms/play-services-ads/${v}/play-services-ads-${v}.aar`;

const get = (u) =>
  new Promise((resolve, reject) => {
    https
      .get(u, (res) => {
        if (res.statusCode === 302 || res.statusCode === 301) {
          return get(res.headers.location).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      })
      .on('error', reject);
  });

/**
 * Minimal ZIP reader: walks the End-of-Central-Directory record backwards.
 *
 * Deliberately not using a library. This script has to run in an environment
 * with no `unzip` binary and no dev dependencies installed, since the whole
 * point is diagnosing a broken dependency tree.
 */
function readZip(buf) {
  // Locate EOCD (0x06054b50), scanning back over the max comment length.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip (no EOCD)');

  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);

  const entries = new Map();
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);

    // Local header: name/extra lengths can differ from the central record.
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);

    entries.set(name, () =>
      method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw),
    );

    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

const lte = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return true;
};

async function inspect(version) {
  const aarBuf = await get(url(version));
  const aar = readZip(aarBuf);

  const jarName = [...aar.keys()].find((k) => k.endsWith('classes.jar'));
  if (!jarName) return { version, error: 'no classes.jar' };

  const jar = readZip(aar.get(jarName)());
  const mods = [...jar.keys()].filter((k) => k.endsWith('.kotlin_module'));
  if (mods.length === 0) {
    return { version, modules: 0, versions: [], compatible: true };
  }

  const seen = new Set();
  for (const m of mods) {
    const d = jar.get(m)();
    if (d.length < 8) continue;
    const cnt = d.readUInt32BE(0);
    if (cnt < 1 || cnt > 8 || d.length < 4 + 4 * cnt) continue;
    const nums = [];
    for (let i = 0; i < cnt; i += 1) nums.push(d.readUInt32BE(4 + i * 4));
    seen.add(nums.join('.'));
  }

  const versions = [...seen].sort();
  const worst = versions
    .map((v) => v.split('.').map(Number))
    .reduce((a, b) => (lte(a, b) ? b : a), [0, 0, 0]);

  return {
    version,
    modules: mods.length,
    versions,
    compatible: lte(worst, EXPO_KOTLIN),
  };
}

(async () => {
  const versions = process.argv.slice(2);
  const list = versions.length ? versions : DEFAULT_VERSIONS;

  console.log(
    `Expo toolchain accepts Kotlin metadata <= ${EXPO_KOTLIN.join('.')}\n`,
  );

  for (const v of list) {
    try {
      const r = await inspect(v);
      if (r.error) {
        console.log(`play-services-ads ${v.padEnd(8)} ${r.error}`);
        continue;
      }
      const verdict = r.compatible ? 'COMPATIBLE' : 'FAILS BUILD';
      console.log(
        `play-services-ads ${v.padEnd(8)} modules=${String(r.modules).padStart(3)} ` +
          `metadata=${JSON.stringify(r.versions)} -> ${verdict}`,
      );
    } catch (e) {
      console.log(`play-services-ads ${v.padEnd(8)} ERROR ${e.message}`);
    }
  }
})();
