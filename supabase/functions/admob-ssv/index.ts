/**
 * AdMob Server-Side Verification (SSV) callback endpoint.
 *
 * ============================================================================
 * THIS IS THE ONLY THING THAT MAY CREDIT TOKENS FOR AN AD
 * ============================================================================
 * docs/PRODUCT_DECISIONS.md §4: ad-reward grants are verified via AdMob SSV,
 * never on the client's word. src/ads/rewardedAd.ts deliberately cannot move a
 * balance -- its `onUserEarnedReward` event comes from a process the player
 * controls, so paying on it would make the wallet forgeable with a patched APK.
 *
 * Google calls this URL with a signed query string. We verify an RSA-SHA256
 * (ECDSA, in practice -- see below) signature against Google's published keys,
 * and only then call `grant_ad_reward()` as service_role.
 *
 * Deploy:
 *   supabase functions deploy admob-ssv --no-verify-jwt --project-ref <ref>
 *
 * `--no-verify-jwt` IS REQUIRED AND IS NOT A SECURITY HOLE.
 * Google will not and cannot present a Supabase JWT. The endpoint must be
 * publicly reachable; its authentication is the SIGNATURE, not a bearer token.
 * Leaving JWT verification on means every callback 401s and no player is ever
 * paid. Conversely, removing the signature check would make this a free
 * token-minting URL -- the signature check IS the authentication. Never disable
 * it "temporarily" to debug.
 *
 * Then set the SSV URL in the AdMob console per ad unit:
 *   https://<ref>.supabase.co/functions/v1/admob-ssv
 *
 * KEY VERIFICATION DETAILS THAT ARE EASY TO GET WRONG
 * ---------------------------------------------------
 * 1. The signed payload is the query string with `&signature=...&key_id=...`
 *    REMOVED, i.e. everything before `&signature=`, verbatim. It must NOT be
 *    re-encoded, re-ordered, or parsed and re-serialised -- URLSearchParams
 *    normalises `%20` vs `+` and changes byte order, which breaks the
 *    signature. Slice the raw string.
 * 2. Google's keys are ECDSA P-256, and the signature is base64URL-encoded
 *    DER. WebCrypto's ECDSA verify expects RAW (r||s) format, so the DER must
 *    be converted. Passing DER straight in fails silently as "invalid".
 * 3. Keys ROTATE. Fetch by `key_id` and cache briefly; a hard-coded key stops
 *    working without warning.
 */

// @ts-nocheck -- Deno runtime; this file is not part of the RN tsconfig.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/**
 * Google's rewarded-ad verifier keys.
 *
 * NOTE THE `www.`: the apex `gstatic.com/admob/...` answers with a 301 to
 * `www.gstatic.com`. fetch() follows it today, so the bare host works by
 * accident -- but a redirect on the critical path is a needless dependency, and
 * a redirect that ever returns HTML instead of JSON makes every callback 500.
 * Pinned to the canonical host.
 */
const KEY_SERVER_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json';

/** Short cache. Keys rotate, so this must expire; but re-fetching per callback
 * adds latency to a request Google will retry if it is slow. */
const KEY_CACHE_MS = 60 * 60 * 1000;
let keyCache: { at: number; keys: Map<string, string> } | null = null;

const fetchKeys = async (): Promise<Map<string, string>> => {
  if (keyCache && Date.now() - keyCache.at < KEY_CACHE_MS) return keyCache.keys;
  const res = await fetch(KEY_SERVER_URL);
  if (!res.ok) throw new Error(`key server ${res.status}`);
  const body = await res.json();
  const keys = new Map<string, string>();
  for (const k of body.keys ?? []) {
    // `pem` is the field name; `base64` appears in older docs. Accept either.
    keys.set(String(k.keyId), k.pem ?? k.base64);
  }
  keyCache = { at: Date.now(), keys };
  return keys;
};

const b64urlToBytes = (s: string): Uint8Array => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

const pemToBytes = (pem: string): Uint8Array =>
  b64urlToBytes(
    pem
      .replace(/-----BEGIN [^-]+-----/g, '')
      .replace(/-----END [^-]+-----/g, '')
      .replace(/\s+/g, ''),
  );

/**
 * DER (SEQUENCE of two INTEGERs) -> raw r||s, 32 bytes each for P-256.
 *
 * DER INTEGERs are signed and minimally encoded: a leading 0x00 is prepended
 * when the high bit is set, and leading zeros are stripped otherwise. So each
 * component must be left-padded to exactly 32 bytes, not merely copied.
 */
const derToRaw = (der: Uint8Array): Uint8Array => {
  let i = 0;
  if (der[i++] !== 0x30) throw new Error('bad DER: no SEQUENCE');
  // Length byte; long form (0x81) appears for some signatures.
  if (der[i] & 0x80) i += 1 + (der[i] & 0x7f);
  else i += 1;

  const readInt = (): Uint8Array => {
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

const verify = async (
  pem: string,
  payload: string,
  sigB64Url: string,
): Promise<boolean> => {
  const key = await crypto.subtle.importKey(
    'spki',
    pemToBytes(pem),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );

  /**
   * A malformed signature must return FALSE, not throw.
   *
   * derToRaw() and atob() both throw on input that is not well-formed DER /
   * base64. If that escapes, the outer handler turns it into a 500 -- and
   * Google RETRIES 5xx. A callback with a corrupt signature can never succeed,
   * so a 500 means retrying forever on every retry schedule, for a request we
   * will never honour. Unverifiable is the same terminal condition as wrong:
   * both must reach the 403 path.
   */
  let sig: Uint8Array;
  try {
    sig = derToRaw(b64urlToBytes(sigB64Url));
  } catch (e) {
    console.warn('[admob-ssv] malformed signature encoding:', (e as Error).message);
    return false;
  }

  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    sig,
    new TextEncoder().encode(payload),
  );
};

/**
 * True when a `signature` parameter is present at all, in any position.
 *
 * Distinct from the `&signature=` slice used to recover the signed payload: that
 * slice fails if `signature` happens to be the FIRST parameter, and we must not
 * mistake such a request for an unsigned health probe. A caller who supplied a
 * signature is attempting a callback and must never get a 200 "healthy".
 */
const q_signature = (url: URL): boolean => url.searchParams.has('signature');

/**
 * A TERMINAL, NON-GRANTING outcome: we will never honour this callback, and
 * Google must not retry it.
 *
 * Always 200. Two independent reasons:
 *   1. Google retries 5xx and treats 4xx as a hard failure it may surface or
 *      re-attempt; a callback we can never honour should just be acknowledged.
 *   2. The AdMob console's "Verify url" refuses to save the callback URL if the
 *      endpoint answers ANY probe with a 4xx, reporting "Your server returned
 *      HTTP response code 400". That blocked SSV setup entirely.
 *
 * This is NOT an authorisation decision and NOT a weakening. Every caller of
 * this helper returns BEFORE grant_ad_reward() is reachable, so nothing can be
 * credited on these paths. A signature that is present AND matches a known
 * key_id must still pass ECDSA verification, and still gets 403 when it fails.
 * scripts/verify_ssv_contract.ts asserts zero grant attempts for each case.
 */
const terminal = (reason: string): Response =>
  new Response(JSON.stringify({ out_granted: false, out_reason: reason }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });


Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const raw = url.search.startsWith('?') ? url.search.slice(1) : url.search;

  /**
   * Slice the payload out of the RAW query string. Reconstructing it from
   * URLSearchParams normalises encoding and ordering and breaks the signature.
   */
  const sigAt = raw.indexOf('&signature=');

  /**
   * NO SIGNATURE PARAMETER AT ALL => this is a HEALTH PROBE, answer 200.
   *
   * The AdMob console's "Set up and verify callback URL" button sends an
   * unsigned request and REFUSES TO SAVE THE URL unless it returns 200. This
   * endpoint originally returned 400 ("missing signature"), which produced:
   *
   *     Your server returned HTTP response code 400. Fix the error and then
   *     try again.
   *
   * ...and the SSV URL could never be saved, so no ad unit would ever call us
   * and no player would ever be paid.
   *
   * THIS IS NOT A WEAKENING OF THE SECURITY MODEL. Read carefully:
   *
   *   - No signature means no verification, which means we NEVER reach
   *     grant_ad_reward(). Nothing can be credited on this path. The early
   *     return below is before any DB access whatsoever.
   *   - The status code is a LIVENESS answer ("this endpoint exists and is
   *     healthy"), not an authorisation decision.
   *   - A signature that is PRESENT but wrong or malformed still returns 403,
   *     and a valid one still has to pass ECDSA verification against Google's
   *     published key. Those paths are untouched.
   *
   * So the only thing that changed is the status code on a request that was
   * never going to pay anyone. Enforced by scripts/verify_ssv_contract.ts,
   * which asserts both the 200 AND that zero grant attempts occur.
   *
   * Deliberately checked BEFORE anything else, including the key fetch: a probe
   * must not depend on gstatic being reachable, or a Google CDN blip would make
   * the console refuse a URL that is in fact fine.
   */
  if (sigAt < 0 && !q_signature(url)) {
    return new Response(
      JSON.stringify({
        ok: true,
        service: 'admob-ssv',
        message:
          'Healthy. This endpoint requires a signed AdMob SSV callback; ' +
          'unsigned requests are acknowledged but never credit tokens.',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }

  if (sigAt < 0) {
    /**
     * `signature` exists but not in the `&signature=` form we slice on (e.g. it
     * is the FIRST parameter), so the signed payload cannot be recovered.
     *
     * 200, NOT 400. This is terminal — an unrecoverable payload can never be
     * verified, so it can never be granted — and the AdMob console refuses to
     * save the callback URL if ANY probe shape returns 4xx ("Your server
     * returned HTTP response code 400"). Same reasoning as the stale-nonce
     * branch further down. Returns before any DB access.
     */
    return terminal('malformed_callback');
  }

  const payload = raw.slice(0, sigAt);

  const q = url.searchParams;
  const signature = q.get('signature') ?? '';
  const keyId = q.get('key_id') ?? '';
  /**
   * This is the SERVER-ISSUED NONCE from open_ad_reward_ticket(), not a user
   * id. AdMob echoes back whatever the client set as `userId`, and the client
   * is untrusted -- see src/ads/ssvIdentity.ts. grant_ad_reward() resolves the
   * beneficiary from this nonce and accepts no user id at all.
   */
  const transactionId = q.get('transaction_id') ?? '';
  const adUnit = q.get('ad_unit');
  const customData = q.get('custom_data');

  /**
   * THE NONCE MAY ARRIVE IN EITHER `user_id` OR `custom_data`.
   *
   * AdMob substitutes placeholder values into `user_id` on debug/test traffic.
   * Observed 2026-08-12: signature-verified callbacks for the correct ad unit
   * (32-hex transaction_id, reward_amount=10, reward_item=Reward) carrying
   * `user_id=fake-user-id-1234` -- our 67-char nonce REPLACED, not truncated.
   * Google documents the same behaviour with `fakeForAdDebugLog` when Network
   * Tracing is enabled. So on precisely the builds we are required to test with,
   * `user_id` is not a dependable carrier.
   *
   * The client therefore sends the nonce in BOTH fields and we take whichever
   * survived. Preference order is deliberate: `user_id` first, so normal traffic
   * behaves exactly as before and `custom_data` is a pure fallback.
   *
   * NOT A SECURITY WEAKENING. Both parameters are equally client-supplied and
   * equally untrusted. Neither is believed: the value is only ever used as a
   * lookup key into ad_reward_tickets, and grant_ad_reward() accepts no user id
   * at all, so the beneficiary is always the ticket's owner. Accepting a second
   * carrier for an unguessable single-use handle adds no authority -- an attacker
   * who could forge one could already forge the other, and both lose.
   */
  const NONCE_RE = /^rw_[0-9a-f]{64}$/;
  const userIdParam = q.get('user_id') ?? '';
  const nonce = NONCE_RE.test(userIdParam)
    ? userIdParam
    : NONCE_RE.test(customData ?? '')
      ? (customData as string)
      : userIdParam; // keep the original for the diagnostic below
  const nonceSource = NONCE_RE.test(userIdParam)
    ? 'user_id'
    : NONCE_RE.test(customData ?? '')
      ? 'custom_data'
      : 'neither';

  try {
    const keys = await fetchKeys();
    const pem = keys.get(keyId);
    /**
     * Unknown or absent key_id. 200, NOT 400 — this was the actual cause of the
     * console's persistent "response code 400" on Verify url: gstatic publishes
     * only LIVE signing keys, and the console's verification probe carries a
     * key_id that is not among them, so it landed here.
     *
     * Terminal and non-granting: with no public key there is nothing to verify
     * against, so the grant is unreachable. Key ROTATION also lands here
     * briefly, and 200 is right there too — a rotated-out key can never be
     * re-verified, so retries would be pointless.
     */
    if (!pem) {
      console.warn('[admob-ssv] unknown key_id', { keyId, transactionId });
      return terminal('unknown_key_id');
    }

    if (!(await verify(pem, payload, signature))) {
      // 403, not 500: a bad signature is a forged or corrupted callback and
      // must not be retried.
      return new Response('bad signature', { status: 403 });
    }

    if (!nonce || !transactionId) {
      // Verified signature but nothing to credit. Terminal, so 200.
      return terminal('missing_fields');
    }

    /**
     * Shape-check before hitting the DB. Mirrors assertNonceShape() in
     * src/ads/ssvIdentity.ts and the CHECK constraint in migration 0008.
     *
     * REPORT THE OBSERVATION, DO NOT ASSERT A CAUSE.
     *
     * This branch previously logged "(stale client build?)", which named one
     * cause out of at least three — and on 2026-08-12 it named the wrong one
     * for five consecutive real callbacks whose signatures verified, while the
     * installed bundle was current and byte-verified. The message was read as
     * confirmation and sent the diagnosis outward for hours.
     *
     * `length` alone cannot separate the possibilities. The PREFIX can:
     *
     *   startsWith('rw_') true   -> AdMob TRUNCATED our 67-char nonce. Client
     *                               is correct; the value is too long for the
     *                               `userId` field on this path.
     *   false, 17 chars, constant across calls
     *                            -> the value never came from us: the AdMob
     *                               console's "User ID" field is populated and
     *                               overrides the SDK-supplied nonce.
     *   false, 36 chars w/ dashes -> genuinely stale client passing a raw uuid.
     *
     * Logging a short prefix is safe here: this branch only fires for values
     * that are NOT well-formed nonces, so it cannot leak a live credential. The
     * full value is never logged, because a valid nonce is a bearer credential
     * and these logs get pasted into chat threads.
     */
    if (!NONCE_RE.test(nonce)) {
      /**
       * WHICH AD UNIT sent this is the discriminating field, and it was missing.
       *
       * The previous version of this log reported only length/prefix, which
       * cannot distinguish the two live hypotheses:
       *
       *   a) the AdMob console's SSV "Verify URL" / "Use verified URL" test,
       *      which sends a SIGNED callback carrying PLACEHOLDER values, or
       *   b) a real impression on an ad unit we did not expect.
       *
       * `ad_unit` separates them instantly when compared against the unit the
       * bundle requests, and `reward_amount` separates them again: the
       * community-observed console test callback omits reward_amount entirely
       * (and uses a non-hex transaction_id), whereas a real impression always
       * carries the unit's configured reward.
       *
       * Emit the ad_unit LAST FOUR ONLY. It is a long digit run, and automated
       * phone-number redaction rewrites those in transit — through logs,
       * screenshots and chat — which reads as a unit mismatch that does not
       * exist. Cost real time earlier in this same investigation.
       */
      console.warn('[admob-ssv] rejecting malformed user_id', {
        transactionId,
        // Real AdMob transaction_ids are 32-char hex. The console's test probe
        // has been reported to use a short literal (e.g. "123456789"), so the
        // SHAPE of this field is itself evidence about the sender.
        txnLength: transactionId.length,
        txnIsHex32: /^[0-9a-f]{32}$/.test(transactionId),
        length: nonce.length,
        prefix: nonce.slice(0, 3),
        looksTruncatedFromOurs: nonce.startsWith('rw_'),
        expectedLength: 67,
        adUnitLast4: adUnit ? adUnit.slice(-4) : '<absent>',
        // Absent reward_amount is the signature of a console test callback.
        rewardAmount: q.get('reward_amount') ?? '<absent>',
        rewardItem: q.get('reward_item') ?? '<absent>',
        hasCustomData: customData !== null,
        // Both carriers failed. If custom_data was also substituted/absent, the
        // nonce cannot be recovered and no fallback remains.
        customDataPrefix: customData ? customData.slice(0, 3) : '<absent>',
        nonceSource,
      });
      // 200, not 4xx: this is terminal. Google must not retry a callback we
      // will never honour.
      return terminal('invalid_ticket');
    }

    /**
     * SERVICE ROLE. grant_ad_reward() is revoked from PUBLIC/anon/authenticated
     * (migration 0006) precisely so that only this path can reach it.
     */
    const sb = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } },
    );

    const { data, error } = await sb.rpc('grant_ad_reward', {
      p_nonce: nonce,
      p_transaction_id: transactionId,
      p_ad_unit_id: adUnit,
      p_custom_data: customData,
    });

    if (error) {
      // 500 so Google RETRIES: a transient DB failure should not lose a
      // legitimately earned reward. Safe because transaction_id is UNIQUE, so
      // the retry cannot double-pay.
      console.error('[admob-ssv] grant failed:', error);
      return new Response('grant failed', { status: 500 });
    }

    /**
     * 200 for 'duplicate' and 'capped' as well as 'granted'. Both are
     * TERMINAL decisions, and a non-2xx would make Google retry forever on a
     * callback we will never honour.
     */
    const row = Array.isArray(data) ? data[0] : data;
    console.log('[admob-ssv]', transactionId, row?.out_reason, `via=${nonceSource}`);
    return new Response(JSON.stringify(row ?? {}), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  } catch (e) {
    console.error('[admob-ssv] error:', e);
    return new Response('error', { status: 500 });
  }
});
