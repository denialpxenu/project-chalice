/**
 * Measure the per-tap server round trip. Each DROP is one contribute_marble RPC,
 * so this latency is the hard ceiling on how fast the shared count can rise from
 * a single device.
 */
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!URL || !KEY) { console.error('missing creds'); process.exit(2); }

async function anonToken() {
  const r = await fetch(`${URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: {} }),
  });
  return (await r.json()).access_token;
}
async function rpc(name, args, token) {
  const r = await fetch(`${URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {}),
  });
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; }
}
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const code = () => Array.from({length:8},()=>ALPHA[Math.floor(Math.random()*ALPHA.length)]).join('');

(async () => {
  const tok = await anonToken();
  const wid = (await rpc('create_world', {
    p_share_code: code(), p_owner_token: 'x'.repeat(64),
    p_display_name: 'perf probe', p_is_public: false,
  }, tok)).body;
  console.log(`world ${wid}\n`);

  // --- Sequential single-marble RPCs: the current DROP path ----------------
  const lat = [];
  for (let i = 0; i < 25; i++) {
    const t0 = Date.now();
    await rpc('contribute_marble', { p_amount: 1, p_world_id: wid }, tok);
    lat.push(Date.now() - t0);
  }
  lat.sort((a, b) => a - b);
  const mean = lat.reduce((a, b) => a + b, 0) / lat.length;
  console.log('SEQUENTIAL single-marble RPC (current DROP path):');
  console.log(`  n=${lat.length} min=${lat[0]}ms p50=${lat[12]}ms p95=${lat[23]}ms max=${lat[lat.length-1]}ms mean=${mean.toFixed(0)}ms`);
  console.log(`  => max sustained single-device rate: ${(1000 / mean).toFixed(1)} marbles/sec`);
  console.log(`  (a 1.5 taps/s human = ${(1.5 * mean / 1000).toFixed(2)}x the round trip -- ${mean > 666 ? 'RPC IS THE BOTTLENECK' : 'RPC keeps up'})\n`);

  // --- Pipelined: what batching would buy ---------------------------------
  const t1 = Date.now();
  await Promise.all(Array.from({ length: 20 }, () =>
    rpc('contribute_marble', { p_amount: 1, p_world_id: wid }, tok)));
  const par = Date.now() - t1;
  console.log('PARALLEL 20 single-marble RPCs:');
  console.log(`  total=${par}ms => ${(20 / (par / 1000)).toFixed(1)} marbles/sec\n`);

  // --- Batched amount: one RPC for many marbles ---------------------------
  const t2 = Date.now();
  await rpc('contribute_marble', { p_amount: 20, p_world_id: wid }, tok);
  const batch = Date.now() - t2;
  console.log('BATCHED (p_amount=20 in ONE RPC):');
  console.log(`  total=${batch}ms => ${(20 / (batch / 1000)).toFixed(0)} marbles/sec`);
  console.log(`  speedup vs sequential: ${(mean * 20 / batch).toFixed(1)}x\n`);

  const cur = await rpc('current_vessel', { p_world_id: wid }, tok);
  console.log(`final: level ${cur.body?.level} count ${cur.body?.marble_count}/${cur.body?.required_count}`);
})();
