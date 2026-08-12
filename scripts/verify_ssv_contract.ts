/**
 * HTTP-CONTRACT tests for admob-ssv. No database required.
 *
 * WHY SEPARATE FROM verify_ssv_function.ts
 * ----------------------------------------
 * That harness seeds `auth.users` and therefore needs the DB password. These
 * checks only care about status codes and response bodies, which is exactly what
 * the AdMob console cares about -- so they must remain runnable when DB
 * credentials are rotated or unavailable. Losing the ability to check the
 * console contract because a password changed would be the wrong trade.
 *
 * The RPC is stubbed at the supabase-js boundary: any grant attempt is recorded
 * and refused, so these tests also PROVE a request that should not pay does not
 * even try.
 *
 * Usage: ~/.deno/bin/deno run -A --config supabase/functions/deno.json \
 *          scripts/verify_ssv_contract.ts
 */

const fails: string[] = [];
const ok = (m: string) => console.log(`  PASS  ${m}`);
const bad = (m: string) => {
  console.log(`  FAIL  ${m}`);
  fails.push(m);
};

// ---------------------------------------------------------------------------
// Local stand-in for Google's signing key.
// ---------------------------------------------------------------------------
const KEY_ID = '3335741209';
const kp = await crypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' },
  true,
  ['sign', 'verify'],
);
const spki = await crypto.subtle.exportKey('spki', kp.publicKey);
const b64 = btoa(String.fromCharCode(...new Uint8Array(spki)));
const pem = `-----BEGIN PUBLIC KEY-----\n${b64.replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----`;

const rawToDer = (raw: Uint8Array): Uint8Array => {
  const enc = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i += 1;
    let v = b.slice(i);
    if (v[0] & 0x80) v = new Uint8Array([0, ...v]);
    return new Uint8Array([0x02, v.length, ...v]);
  };
  const r = enc(raw.slice(0, 32));
  const s = enc(raw.slice(32, 64));
  const body = new Uint8Array([...r, ...s]);
  return new Uint8Array([0x30, body.length, ...body]);
};
const b64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sign = async (payload: string): Promise<string> => {
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      kp.privateKey,
      new TextEncoder().encode(payload),
    ),
  );
  return b64url(rawToDer(raw));
};

// ---------------------------------------------------------------------------
// Intercept the key server AND the Supabase REST call. Any grant attempt is
// recorded and refused -- so "did it try to pay?" is directly observable.
// ---------------------------------------------------------------------------
let grantAttempts = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('verifier-keys.json')) {
    return Promise.resolve(
      new Response(JSON.stringify({ keys: [{ keyId: KEY_ID, pem }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.includes('/rest/v1/rpc/grant_ad_reward')) {
    grantAttempts += 1;
    return Promise.resolve(
      new Response(JSON.stringify([{ out_granted: false, out_reason: 'stubbed' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  return realFetch(input as never, init);
}) as typeof fetch;

Deno.env.set('SUPABASE_URL', 'https://stub.supabase.co');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'stub-service-key');

let handler: ((req: Request) => Promise<Response> | Response) | null = null;
const realServe = Deno.serve;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (a: any, b?: any) => {
  handler = typeof a === 'function' ? a : b;
  return {
    finished: Promise.resolve(),
    shutdown: () => Promise.resolve(),
    ref() {},
    unref() {},
    addr: { transport: 'tcp', hostname: '127.0.0.1', port: 0 },
  } as never;
};
await import('../supabase/functions/admob-ssv/index.ts');
// deno-lint-ignore no-explicit-any
(Deno as any).serve = realServe;

if (!handler) {
  console.error('index.ts did not call Deno.serve');
  Deno.exit(1);
}
const call = (qs: string) =>
  handler!(new Request(`https://local/admob-ssv${qs ? `?${qs}` : ''}`));

const NONCE = `rw_${'a'.repeat(64)}`;

// ---------------------------------------------------------------------------
// 1. THE ADMOB CONSOLE CONTRACT.
//
// "Set up and verify callback URL" sends an UNSIGNED probe and refuses to save
// the URL unless it returns 200. The original handler returned 400 ("missing
// signature"), so the console showed:
//   "Your server returned HTTP response code 400."
//
// 200 here is NOT a weakening. No signature -> no verification -> NO GRANT. The
// status code is a health check, not an authorisation.
// ---------------------------------------------------------------------------
{
  grantAttempts = 0;
  const r = await call('');
  if (r.status === 200) ok('unsigned probe (bare URL) -> 200 — AdMob can save the URL');
  else bad(`unsigned probe -> ${r.status}, expected 200 (console refuses to save otherwise)`);
  if (grantAttempts === 0) ok('unsigned probe did not attempt a grant');
  else bad(`unsigned probe attempted ${grantAttempts} grant(s)`);
}

{
  // The console optionally includes its example user id / custom data.
  grantAttempts = 0;
  const r = await call('user_id=userid_1234567&custom_data=EXAMPLE_CUSTOM_DATA_STRING');
  if (r.status === 200) ok('unsigned probe with test user_id/custom_data -> 200');
  else bad(`unsigned probe with test params -> ${r.status}, expected 200`);
  if (grantAttempts === 0) ok('probe with a plausible user id still attempted no grant');
  else bad(`probe attempted ${grantAttempts} grant(s)`);
}

{
  // A probe carrying a REAL-shaped nonce must still not pay.
  grantAttempts = 0;
  const r = await call(`user_id=${NONCE}&transaction_id=probe-1`);
  if (r.status === 200) ok('unsigned probe with a valid-shaped nonce -> 200');
  else bad(`unsigned probe with nonce -> ${r.status}`);
  if (grantAttempts === 0) ok('unsigned probe with a valid-shaped nonce attempted no grant');
  else bad(`UNSIGNED PROBE TRIED TO PAY: ${grantAttempts} attempt(s)`);
}

// ---------------------------------------------------------------------------
// 2. A PRESENT-BUT-INVALID signature is a forgery attempt, not a probe.
//    These must never be 200, and must never reach the grant.
// ---------------------------------------------------------------------------
{
  const payload = 'ad_unit=1&reward_amount=10&transaction_id=t-bad&user_id=' + NONCE;
  const cases: Record<string, string> = {
    'wrong signature': await sign('a totally different payload'),
    'garbage DER': 'MEUCIQDaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaAIgaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'truncated DER': 'MEQCIAA',
    'not DER': 'AAAA',
    'not base64': '!!!!',
  };
  for (const [label, sig] of Object.entries(cases)) {
    grantAttempts = 0;
    const r = await call(`${payload}&signature=${sig}&key_id=${KEY_ID}`);
    if (r.status === 403) ok(`${label} -> 403`);
    else bad(`${label} -> ${r.status}, expected 403`);
    if (grantAttempts !== 0) bad(`${label} reached the grant (${grantAttempts} attempts)`);
  }
}

{
  // TAMPERED payload: the signature is valid for the ORIGINAL text, so this is
  // the real attack -- inflate reward_amount after signing.
  grantAttempts = 0;
  const payload = `ad_unit=1&reward_amount=10&transaction_id=t-tamper&user_id=${NONCE}`;
  const sig = await sign(payload);
  const r = await call(
    `${payload.replace('reward_amount=10', 'reward_amount=9999')}&signature=${sig}&key_id=${KEY_ID}`,
  );
  if (r.status === 403) ok('tampered reward_amount -> 403');
  else bad(`TAMPERED PAYLOAD ACCEPTED: ${r.status}`);
  if (grantAttempts !== 0) bad('tampered payload reached the grant');
}

{
  // An empty signature VALUE is not the same as an absent signature parameter.
  // Absent = probe. Present-but-empty = cannot verify, so it must never grant.
  grantAttempts = 0;
  const r = await call(`reward_amount=10&transaction_id=t-empty&user_id=${NONCE}&signature=&key_id=${KEY_ID}`);
  if (r.status === 403) ok('empty signature value -> 403 (unverifiable, never a grant)');
  else bad(`empty signature value -> ${r.status}, expected 403`);
  if (grantAttempts !== 0) bad('empty signature reached the grant');
}

// ---------------------------------------------------------------------------
// 2b. NO 4xx ON ANY PATH THE CONSOLE MIGHT PROBE.
//
// "Verify url" kept returning 400 even after the unsigned-probe fix. The
// console's probe carries a key_id that is NOT in the published production
// key set (gstatic serves only live signing keys), so it landed on the
// `unknown key_id` branch and the console reported:
//   "Your server returned HTTP response code 400."
//
// An unknown key_id is TERMINAL, exactly like the bare-uuid nonce below: we
// cannot verify the signature, so we can never grant, and Google must not
// retry. Terminal + non-granting => 200, which is the rule already applied to
// the stale-nonce path. Same for a signature we cannot locate in the raw query
// string. Neither reaches the DB.
//
// This is NOT a weakening: a signature present with a KNOWN key_id still has
// to pass ECDSA verification (403 cases above), and grantAttempts is asserted
// to be 0 on every path here.
// ---------------------------------------------------------------------------
{
  grantAttempts = 0;
  const payload = `reward_amount=10&transaction_id=t-key&user_id=${NONCE}`;
  const r = await call(`${payload}&signature=${await sign(payload)}&key_id=999999`);
  if (r.status === 200) ok('unknown key_id -> 200 (terminal, console-safe)');
  else bad(`unknown key_id -> ${r.status}, expected 200`);
  if (grantAttempts !== 0) bad('unknown key_id reached the grant');
}

{
  // `signature` as the FIRST parameter: the `&signature=` slice cannot recover
  // the signed payload. Terminal, non-granting, so 200 rather than 400.
  grantAttempts = 0;
  const r = await call(`signature=AAAA&key_id=${KEY_ID}&transaction_id=t-first&user_id=${NONCE}`);
  if (r.status === 200) ok('signature as first param -> 200 (terminal, console-safe)');
  else bad(`signature as first param -> ${r.status}, expected 200`);
  if (grantAttempts !== 0) bad('signature-first reached the grant');
}

{
  // The blanket guarantee the console actually depends on.
  const probes: Record<string, string> = {
    'bare url': '',
    'unknown key_id': `transaction_id=t&user_id=${NONCE}&signature=AAAA&key_id=1`,
    'signature first': `signature=AAAA&transaction_id=t&user_id=${NONCE}`,
    'no key_id at all': `transaction_id=t&user_id=${NONCE}&signature=AAAA`,
    'console-style test args': 'ad_network=5450213213286189855&ad_unit=1&reward_amount=1&reward_item=test&timestamp=1&transaction_id=1&user_id=1',
  };
  let any4xx = false;
  for (const [label, qs] of Object.entries(probes)) {
    grantAttempts = 0;
    const r = await call(qs);
    if (r.status >= 400 && r.status < 500) {
      bad(`console probe "${label}" -> ${r.status}; any 4xx makes AdMob refuse the URL`);
      any4xx = true;
    }
    if (grantAttempts !== 0) bad(`console probe "${label}" reached the grant`);
  }
  if (!any4xx) ok('no console-probe shape returns 4xx, and none reached the grant');
}

// ---------------------------------------------------------------------------
// 3. A VALID signed callback must reach the grant. Without this, everything
//    above could be satisfied by a handler that always refuses.
// ---------------------------------------------------------------------------
{
  grantAttempts = 0;
  const payload =
    `ad_network=5450213213286189855&ad_unit=1234567890&reward_amount=10` +
    `&reward_item=tokens&timestamp=${Date.now()}&transaction_id=t-good&user_id=${NONCE}`;
  const r = await call(`${payload}&signature=${await sign(payload)}&key_id=${KEY_ID}`);
  if (r.status === 200) ok('valid signed callback -> 200');
  else bad(`valid signed callback -> ${r.status}, expected 200`);
  if (grantAttempts === 1) ok('valid signed callback reached grant_ad_reward exactly once');
  else bad(`valid callback made ${grantAttempts} grant attempts, expected 1`);
}

{
  // A stale client build passing a bare uuid: terminal, so Google stops
  // retrying, and must not reach the grant.
  grantAttempts = 0;
  const uuid = crypto.randomUUID();
  const payload = `ad_unit=1&reward_amount=10&transaction_id=t-stale&user_id=${uuid}`;
  const r = await call(`${payload}&signature=${await sign(payload)}&key_id=${KEY_ID}`);
  if (r.status === 200) ok('signed callback with bare uuid -> 200 (terminal)');
  else bad(`signed callback with bare uuid -> ${r.status}, expected 200`);
  if (grantAttempts === 0) ok('bare uuid rejected before the grant');
  else bad('bare uuid reached the grant — nonce shape check missing');
}

// ---------------------------------------------------------------------------
// 4. THE custom_data FALLBACK.
//
// Reproduces the exact 2026-08-12 production shape: AdMob replaced `user_id`
// with the literal `fake-user-id-1234` on a signature-verified callback for the
// correct ad unit. The nonce must be recovered from `custom_data` so the player
// is still paid, because on test-device / internal-track traffic `user_id` is
// not a carrier we control.
// ---------------------------------------------------------------------------
{
  grantAttempts = 0;
  const payload =
    `ad_network=5450213213286189855&ad_unit=9999&reward_amount=10` +
    `&reward_item=Reward&timestamp=${Date.now()}&transaction_id=t-cd` +
    `&user_id=fake-user-id-1234&custom_data=${NONCE}`;
  const r = await call(`${payload}&signature=${await sign(payload)}&key_id=${KEY_ID}`);
  if (r.status === 200) ok('user_id substituted + nonce in custom_data -> 200');
  else bad(`custom_data fallback -> ${r.status}, expected 200`);
  if (grantAttempts === 1) {
    ok('nonce recovered from custom_data and reached the grant exactly once');
  } else {
    bad(
      `custom_data fallback made ${grantAttempts} grant attempts, expected 1 ` +
        '— the substituted user_id is still losing the reward',
    );
  }
}

{
  // BOTH carriers substituted/absent: nothing to recover, so it must stay
  // terminal and must NOT reach the grant. Guards against the fallback being
  // implemented as "accept anything in custom_data".
  grantAttempts = 0;
  const payload =
    `ad_unit=9999&reward_amount=10&transaction_id=t-both` +
    `&user_id=fake-user-id-1234&custom_data=fake-user-id-1234`;
  const r = await call(`${payload}&signature=${await sign(payload)}&key_id=${KEY_ID}`);
  if (r.status === 200) ok('both carriers substituted -> 200 (terminal)');
  else bad(`both carriers substituted -> ${r.status}, expected 200`);
  if (grantAttempts === 0) ok('no grant attempted when neither field holds a nonce');
  else bad('a non-nonce custom_data reached the grant — fallback is too permissive');
}

{
  // user_id must WIN when both are well-formed, so ordinary traffic is
  // unaffected by the fallback and the precedence is pinned.
  grantAttempts = 0;
  const other = `rw_${'b'.repeat(64)}`;
  const payload =
    `ad_unit=9999&reward_amount=10&transaction_id=t-prec` +
    `&user_id=${NONCE}&custom_data=${other}`;
  const r = await call(`${payload}&signature=${await sign(payload)}&key_id=${KEY_ID}`);
  if (r.status === 200 && grantAttempts === 1) {
    ok('user_id takes precedence when both carriers are well-formed');
  } else {
    bad(`precedence case -> status ${r.status}, ${grantAttempts} grant attempts`);
  }
}

console.log(fails.length ? `\n${fails.length} CHECK(S) FAILED` : `\nall checks passed`);
Deno.exit(fails.length ? 1 : 0);
