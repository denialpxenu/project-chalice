#!/usr/bin/env node
/**
 * Verify the AdMob SSV signature logic in supabase/functions/admob-ssv/index.ts
 * WITHOUT deploying it.
 *
 * WHY
 * ---
 * That function cannot be unit-tested by Jest: it is Deno, imports from https://
 * URLs, and uses `Deno.serve`. But its crypto is the single most failure-prone
 * part of the whole ads feature, and every mistake in it presents identically --
 * as a bare "invalid signature" with no diagnostic. Deploying and then poking it
 * with real AdMob traffic is a terrible feedback loop.
 *
 * So this script reimplements the exact same steps against a locally generated
 * P-256 keypair and asserts they round-trip, including the failure cases that
 * must be rejected. If this passes, the signature path is sound and any
 * remaining problem is deployment/config, not crypto.
 *
 * USAGE
 *   node scripts/verify_ssv_logic.js
 *
 * WHAT IS DELIBERATELY NOT COVERED
 * --------------------------------
 * Google's real key server, and whether AdMob's actual query-string ordering
 * matches what we slice. The first needs network + a real key_id; the second can
 * only be confirmed with a genuine callback. Both are noted in the deploy steps.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  PASS  ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail ? ' -- ' + detail : ''}`);
  }
};

// ---------------------------------------------------------------------------
// The exact helpers from the Edge Function, transcribed. If you change them
// there, change them here -- that duplication is the price of the runtime split.
// ---------------------------------------------------------------------------

const b64urlToBytes = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = Buffer.from(b64 + pad, 'base64');
  return new Uint8Array(bin);
};

const derToRaw = (der) => {
  let i = 0;
  if (der[i++] !== 0x30) throw new Error('bad DER: no SEQUENCE');
  if (der[i] & 0x80) i += 1 + (der[i] & 0x7f);
  else i += 1;

  const readInt = () => {
    if (der[i++] !== 0x02) throw new Error('bad DER: no INTEGER');
    const len = der[i++];
    let v = der.slice(i, i + len);
    i += len;
    while (v.length > 32 && v[0] === 0x00) v = v.slice(1);
    const p = new Uint8Array(32);
    p.set(v, 32 - v.length);
    return p;
  };

  const r = readInt();
  const s = readInt();
  const out = new Uint8Array(64);
  out.set(r, 0);
  out.set(s, 32);
  return out;
};

/** Payload extraction, as the handler does it: raw slice up to &signature=. */
const payloadOf = (rawQuery) => {
  const at = rawQuery.indexOf('&signature=');
  if (at < 0) return null;
  return rawQuery.slice(0, at);
};

(async () => {
  console.log('AdMob SSV logic verification\n');

  // -- 1. derToRaw across every DER length P-256 produces -------------------
  console.log('derToRaw vs node ieee-p1363:');
  {
    let pass = 0;
    const lengths = new Set();
    for (let n = 0; n < 1500; n += 1) {
      const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
      });
      const msg = Buffer.from('payload-' + n);
      const der = crypto.sign('sha256', msg, privateKey);
      lengths.add(der.length);
      const raw = Buffer.from(derToRaw(new Uint8Array(der)));
      if (
        raw.length === 64 &&
        crypto.verify(
          'sha256',
          msg,
          { key: publicKey, dsaEncoding: 'ieee-p1363' },
          raw,
        )
      ) {
        pass += 1;
      }
    }
    check(`1500/1500 signatures convert and verify (got ${pass})`, pass === 1500);
    // 69-72 are the four lengths that occur, driven by whether r/s need a
    // leading 0x00 and whether they have stripped leading zeros.
    check(
      `exercised DER lengths ${[...lengths].sort().join(',')}`,
      [...lengths].length >= 3,
      'expected at least 3 distinct DER lengths',
    );
  }

  // -- 2. WebCrypto round trip, exactly as the handler verifies -------------
  console.log('\nWebCrypto verify (handler path):');
  {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const spki = publicKey.export({ type: 'spki', format: 'der' });
    const key = await crypto.webcrypto.subtle.importKey(
      'spki',
      spki,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );

    const query =
      'ad_network=5450213213286189855&ad_unit=1234567890&reward_amount=10' +
      '&reward_item=tokens&timestamp=1785685885843&transaction_id=abc123' +
      '&user_id=11111111-2222-3333-4444-555555555555';
    const der = crypto.sign('sha256', Buffer.from(query), privateKey);
    const sigB64Url = Buffer.from(der)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const raw = `${query}&signature=${sigB64Url}&key_id=3335741209`;
    const payload = payloadOf(raw);

    check('payload slice equals the signed bytes', payload === query);

    const ok = await crypto.webcrypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      derToRaw(b64urlToBytes(sigB64Url)),
      new TextEncoder().encode(payload),
    );
    check('valid signature accepted', ok === true);

    // Raw DER must NOT verify -- this is the trap the conversion exists for.
    const okDer = await crypto.webcrypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      b64urlToBytes(sigB64Url),
      new TextEncoder().encode(payload),
    );
    check('un-converted DER rejected (proves conversion is required)', okDer === false);

    // Tampered reward amount must fail. This is the actual attack.
    const tampered = payload.replace('reward_amount=10', 'reward_amount=99');
    const okTamper = await crypto.webcrypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      derToRaw(b64urlToBytes(sigB64Url)),
      new TextEncoder().encode(tampered),
    );
    check('tampered reward_amount rejected', okTamper === false);

    // Re-serialising through URLSearchParams must break it -- documents WHY the
    // handler slices the raw string instead of parsing and rebuilding.
    const rebuilt = new URLSearchParams(query).toString();
    const okRebuilt = await crypto.webcrypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      derToRaw(b64urlToBytes(sigB64Url)),
      new TextEncoder().encode(rebuilt),
    );
    check(
      'URLSearchParams round-trip changes bytes or still matches',
      rebuilt === query ? okRebuilt === true : okRebuilt === false,
      `rebuilt${rebuilt === query ? ' identical' : ' differed'}`,
    );

    // Missing signature param -> null, so the handler 400s instead of throwing.
    check('missing &signature= yields null', payloadOf(query) === null);
  }

  // -- 3. The deployed source must still contain these exact steps ----------
  console.log('\nsource consistency:');
  {
    const p = path.join(
      __dirname,
      '..',
      'supabase',
      'functions',
      'admob-ssv',
      'index.ts',
    );
    const src = fs.readFileSync(p, 'utf8');
    check('slices raw query, not URLSearchParams', src.includes("indexOf('&signature=')"));
    check('converts DER to raw before verify', /derToRaw\(b64urlToBytes\(/.test(src));
    check('imports key as ECDSA P-256', src.includes("namedCurve: 'P-256'"));
    check('403s a bad signature (no retry)', /bad signature[\s\S]{0,40}403/.test(src));
    check('500s a DB failure (so Google retries)', /grant failed[\s\S]{0,40}500/.test(src));
    check('uses the service role key', src.includes('SUPABASE_SERVICE_ROLE_KEY'));
    check('caches verifier keys by key_id', src.includes('keys.get(keyId)'));
  }

  console.log(
    failures === 0
      ? '\nAll checks passed. Signature path is sound; remaining risk is deploy/config.'
      : `\n${failures} CHECK(S) FAILED.`,
  );
  process.exit(failures === 0 ? 0 : 1);
})();
