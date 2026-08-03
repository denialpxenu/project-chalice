/**
 * Run the REAL admob-ssv Edge Function locally and drive it with genuinely
 * signed callbacks, end to end against the LIVE database.
 *
 * WHY THIS EXISTS
 * ---------------
 * scripts/verify_ssv_logic.js reimplements the handler's crypto and proves the
 * ALGORITHM is right, but it is a copy -- it cannot catch a bug in
 * supabase/functions/admob-ssv/index.ts itself (a wrong param name, a bad
 * status code, a broken RPC call). scripts/verify_ad_economy.js exercises the
 * SQL but never runs the function.
 *
 * This closes the gap: it imports the actual index.ts, serves it, stands up a
 * fake Google key server, mints real ECDSA P-256 signatures, and asserts the
 * function's HTTP responses AND the resulting database state.
 *
 * The only substitution is the key-server URL (we cannot sign as Google), which
 * is patched via globalThis.fetch. Everything else -- signature verification,
 * DER->raw conversion, nonce shape checking, the service_role RPC call, the
 * status-code decisions -- is the shipping code path.
 *
 * Usage:
 *   PGPASSWORD=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   ~/.deno/bin/deno run -A scripts/verify_ssv_function.ts
 */

const REF = Deno.env.get('SUPABASE_PROJECT_REF') ?? 'frtedkwjcdmlsukxstrv';
const SUPABASE_URL = `https://${REF}.supabase.co`;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!SERVICE_KEY) {
  console.error('SUPABASE_SERVICE_ROLE_KEY required');
  Deno.exit(2);
}

const fails: string[] = [];
const ok = (m: string) => console.log(`  PASS  ${m}`);
const bad = (m: string) => {
  console.log(`  FAIL  ${m}`);
  fails.push(m);
};

// ---------------------------------------------------------------------------
// 1. A local stand-in for Google's signing key.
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

/** WebCrypto signs raw r||s; AdMob sends base64url DER. Convert so the
 *  function's derToRaw() is actually exercised -- if we sent raw, the test
 *  would pass even with the conversion deleted. */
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
// 2. Intercept ONLY the gstatic key-server fetch. Everything else is real.
// ---------------------------------------------------------------------------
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
  return realFetch(input as never, init);
}) as typeof fetch;

// The function reads these from the Deno env at request time.
Deno.env.set('SUPABASE_URL', SUPABASE_URL);
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);

// ---------------------------------------------------------------------------
// 3. Capture the handler that index.ts registers via Deno.serve.
// ---------------------------------------------------------------------------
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
  console.error('index.ts did not call Deno.serve — cannot test');
  Deno.exit(1);
}
const call = (qs: string) => handler!(new Request(`https://local/admob-ssv?${qs}`));

// ---------------------------------------------------------------------------
// 4. Helpers that talk to the live DB as service_role.
// ---------------------------------------------------------------------------
const rpc = async (fn: string, body: unknown, jwt = SERVICE_KEY) => {
  const r = await realFetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY!,
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};

/** Build a callback query string in AdMob's shape. signature/key_id last:
 *  the function slices the payload at '&signature=', so ordering matters. */
const callbackQS = async (nonce: string, txn: string) => {
  const payload =
    `ad_network=5450213213286189855&ad_unit=1234567890` +
    `&reward_amount=10&reward_item=tokens&timestamp=${Date.now()}` +
    `&transaction_id=${txn}&user_id=${nonce}`;
  return `${payload}&signature=${await sign(payload)}&key_id=${KEY_ID}`;
};

// ---------------------------------------------------------------------------
// 5. Tests.
// ---------------------------------------------------------------------------
/** A shape-valid nonce that was never issued. Used where we want to get PAST
 *  the shape check and exercise signature handling. */
const NONCE_SHAPED = `rw_${'a'.repeat(64)}`;

const TEST_USER = crypto.randomUUID();
let createdUser = false;

const pgExec = async (sql: string, params: unknown[] = []) => {
  // Use the same pooler path apply_migration.js uses, via a tiny node shim,
  // because we need auth.users writes that PostgREST cannot do.
  const cmd = new Deno.Command('node', {
    args: ['-e', `
const {Client}=(()=>{try{return require("pg")}catch{return require("/tmp/pgrun/node_modules/pg")}})();
const c=new Client({host:"aws-1-us-east-2.pooler.supabase.com",port:5432,
  user:"postgres.${REF}",password:process.env.PGPASSWORD,database:"postgres",
  ssl:{rejectUnauthorized:false}});
(async()=>{await c.connect();
const r=await c.query(process.argv[1], JSON.parse(process.argv[2]));
console.log(JSON.stringify(r.rows)); await c.end();})()
  .catch(e=>{console.error(e.message);process.exit(1)});`, sql, JSON.stringify(params)],
    env: { PGPASSWORD: Deno.env.get('PGPASSWORD') ?? '' },
    stdout: 'piped', stderr: 'piped',
  });
  const o = await cmd.output();
  const out = new TextDecoder().decode(o.stdout).trim();
  if (!o.success) throw new Error(new TextDecoder().decode(o.stderr).trim());
  return JSON.parse(out || '[]');
};

try {
  await pgExec(
    `INSERT INTO auth.users (id, instance_id, aud, role, email, created_at, updated_at)
     VALUES ($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,NOW(),NOW())
     ON CONFLICT (id) DO NOTHING`,
    [TEST_USER, `ssvfn-${TEST_USER.slice(0, 8)}@example.invalid`],
  );
  createdUser = true;

  // --- AdMob's "Verify URL" probe must not move money ---------------------
  // Status codes for the probe are covered by scripts/verify_ssv_contract.ts
  // (which needs no DB). What only THIS harness can prove is that an unsigned
  // probe naming a REAL user does not change that user's real balance.
  {
    const before = await pgExec(
      `SELECT COALESCE(balance,0) AS b FROM public.player_tokens WHERE user_id=$1`,
      [TEST_USER],
    );
    await call(`user_id=${TEST_USER}&transaction_id=probe-should-not-pay`);
    const after = await pgExec(
      `SELECT COALESCE(balance,0) AS b FROM public.player_tokens WHERE user_id=$1`,
      [TEST_USER],
    );
    if ((before[0]?.b ?? 0) === (after[0]?.b ?? 0)) ok('unsigned probe naming a real user pays nothing');
    else bad(`UNSIGNED PROBE PAID OUT: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  }

  // --- signature PRESENT but wrong -> still rejected -----------------------
  // The distinction that matters: absent signature = probe (200, no grant);
  // present-but-invalid = forgery attempt (403). Never conflate them.
  {
    const payload = 'reward_amount=10&transaction_id=t1b&user_id=rw_x';
    const r = await call(`${payload}&signature=&key_id=${KEY_ID}`);
    if (r.status === 403 || r.status === 400) ok(`empty signature value -> ${r.status} (not a grant)`);
    else bad(`empty signature value -> ${r.status}, must not be 200`);
  }

  // --- unknown key_id -> 400 ---------------------------------------------
  {
    const payload = 'reward_amount=10&transaction_id=t2&user_id=rw_x';
    const r = await call(`${payload}&signature=${await sign(payload)}&key_id=999`);
    if (r.status === 400) ok('unknown key_id -> 400');
    else bad(`unknown key_id -> ${r.status}, expected 400`);
  }

  // --- TAMPERED payload -> 403. The core attack. -------------------------
  {
    const payload = 'reward_amount=10&transaction_id=t3&user_id=rw_x';
    const sig = await sign(payload);
    const r = await call(`${payload.replace('amount=10', 'amount=9999')}&signature=${sig}&key_id=${KEY_ID}`);
    if (r.status === 403) ok('tampered reward_amount -> 403 (signature enforced)');
    else bad(`TAMPERED PAYLOAD ACCEPTED: ${r.status}, expected 403`);
  }

  // --- MALFORMED signature -> 403, not 500 --------------------------------
  // A signature that is not valid DER throws inside derToRaw. If that escapes
  // to the outer catch it becomes a 500, and Google RETRIES a callback that can
  // never succeed -- forever, on every retry schedule. A malformed signature is
  // unverifiable, which is the same terminal condition as a wrong one: 403.
  {
    for (const [label, sig] of Object.entries({
      'garbage DER': 'MEUCIQDaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaAIgaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'truncated DER': 'MEQCIAA',
      'not DER at all': 'AAAA',
      'not even base64': '!!!!',
    })) {
      const payload = `ad_unit=1&reward_amount=10&transaction_id=t-mal&user_id=${NONCE_SHAPED}`;
      const r = await call(`${payload}&signature=${sig}&key_id=${KEY_ID}`);
      if (r.status === 403) ok(`malformed signature (${label}) -> 403`);
      else bad(`malformed signature (${label}) -> ${r.status}, expected 403 (500 makes Google retry forever)`);
    }
  }

  // --- valid signature, non-nonce user_id -> 200 invalid_ticket ----------
  // A stale client build passing session.user.id. Must be TERMINAL (200) so
  // Google stops retrying, not a 4xx.
  {
    const qs = await callbackQS(crypto.randomUUID(), `t4-${Date.now()}`);
    const r = await call(qs);
    const body = await r.json().catch(() => ({}));
    if (r.status === 200 && body.out_reason === 'invalid_ticket')
      ok('bare uuid user_id -> 200 invalid_ticket (stale-client path)');
    else bad(`bare uuid -> ${r.status} ${JSON.stringify(body)}`);
  }

  // --- forged nonce, valid signature -> not granted ----------------------
  {
    const forged = `rw_${Array.from(crypto.getRandomValues(new Uint8Array(32)))
      .map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    const r = await call(await callbackQS(forged, `t5-${Date.now()}`));
    const body = await r.json().catch(() => ({}));
    if (r.status === 200 && body.out_granted === false)
      ok('forged nonce -> not granted');
    else bad(`forged nonce -> ${r.status} ${JSON.stringify(body)}`);
  }

  // --- THE HAPPY PATH: real ticket, real signature, real grant -----------
  let nonce = '';
  {
    const t = await pgExec(
      `SELECT * FROM public.open_ad_reward_ticket()`,
      [],
    ).catch(() => null);
    // open_ad_reward_ticket() reads auth.uid(), so call it with a set claim.
    const t2 = await pgExec(
      `SELECT set_config('request.jwt.claims', $1, true) IS NOT NULL AS _,
              (SELECT out_nonce FROM public.open_ad_reward_ticket()) AS nonce`,
      [JSON.stringify({ sub: TEST_USER, role: 'authenticated' })],
    );
    nonce = t2[0]?.nonce ?? '';
    if (/^rw_[0-9a-f]{64}$/.test(nonce)) ok('minted a real ticket for the test user');
    else bad(`could not mint ticket: ${JSON.stringify(t2)} / ${JSON.stringify(t)}`);
  }

  const txn = `t6-${Date.now()}`;
  if (nonce) {
    const r = await call(await callbackQS(nonce, txn));
    const body = await r.json().catch(() => ({}));
    if (r.status === 200 && body.out_granted === true && body.out_amount === 10)
      ok('valid ticket + valid signature -> GRANTED 10 tokens');
    else bad(`happy path failed: ${r.status} ${JSON.stringify(body)}`);

    // balance actually moved in the DB
    const b = await pgExec(
      `SELECT COALESCE(balance,0) AS b FROM public.player_tokens WHERE user_id=$1`,
      [TEST_USER],
    );
    if (b[0]?.b === 10) ok('player_tokens balance is 10 in the database');
    else bad(`balance is ${JSON.stringify(b)}, expected 10`);

    // --- replay the SAME callback -> duplicate, still 200 ---------------
    const r2 = await call(await callbackQS(nonce, txn));
    const body2 = await r2.json().catch(() => ({}));
    if (r2.status === 200 && body2.out_granted === false)
      ok('replayed callback -> 200 not-granted (Google stops retrying)');
    else bad(`replay -> ${r2.status} ${JSON.stringify(body2)}`);

    const b2 = await pgExec(
      `SELECT COALESCE(balance,0) AS b FROM public.player_tokens WHERE user_id=$1`,
      [TEST_USER],
    );
    if (b2[0]?.b === 10) ok('replay did not double-pay (balance still 10)');
    else bad(`replay changed balance to ${JSON.stringify(b2)}`);
  }
} catch (e) {
  bad(`threw: ${(e as Error).message}`);
} finally {
  if (createdUser) {
    await pgExec(`DELETE FROM auth.users WHERE id=$1`, [TEST_USER]).catch(() => {});
  }
}

console.log(fails.length ? `\n${fails.length} CHECK(S) FAILED` : `\nall checks passed`);
Deno.exit(fails.length ? 1 : 0);
