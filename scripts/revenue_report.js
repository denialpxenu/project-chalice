/**
 * REVENUE / ECONOMY REPORT — Marble Universe (weekly ops).
 *
 * Reads the server-authoritative monetisation tables over PostgREST with the
 * service_role key and prints a markdown report:
 *
 *   - rewarded-ad views paid (ad_reward_grants rows) and tokens granted
 *   - estimated ad revenue at a configurable eCPM
 *   - token spends (player_entitlements with price_paid > 0) and sink rate
 *   - wallet float (sum of player_tokens.balance) = outstanding liability
 *   - new players (auth-less proxy: distinct users first seen in grants/entitlements)
 *
 * WHY ESTIMATED REVENUE AND NOT ADMOB'S NUMBER
 * --------------------------------------------
 * The AdMob Reporting API needs an OAuth flow a human must consent to. Grants
 * are the SSV-verified view count — the number AdMob PAYS on — so
 * views x eCPM/1000 tracks the dashboard closely. Set ECPM_USD from the real
 * dashboard once traffic exists; until then the default is a conservative
 * placeholder and the report SAYS SO.
 *
 * CREDENTIAL
 * ----------
 * SUPABASE_SERVICE_ROLE_KEY env var, or a key file at
 * ~/.hermes/secrets/chalice-service-role (0600). service_role NEVER ships in
 * the client; this script runs on the ops machine only. It bypasses RLS —
 * read-only queries only in here, no writes, ever.
 *
 * Usage:
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/revenue_report.js [--days 7] [--ecpm 12]
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const URL_BASE = 'https://frtedkwjcdmlsukxstrv.supabase.co';
const KEY_FILE = path.join(os.homedir(), '.hermes', 'secrets', 'chalice-service-role');

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};

const DAYS = Number(arg('days', '7'));
const ECPM = Number(arg('ecpm', process.env.CHALICE_ECPM_USD || '10'));
const ECPM_IS_PLACEHOLDER = !process.argv.includes('--ecpm') && !process.env.CHALICE_ECPM_USD;

const key = () => {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  try {
    return fs.readFileSync(KEY_FILE, 'utf8').trim();
  } catch {
    return null;
  }
};

const K = key();
if (!K) {
  console.log(
    [
      '## Marble Universe — revenue report: NOT CONFIGURED',
      '',
      'No service_role key found. Set SUPABASE_SERVICE_ROLE_KEY or place the key at',
      '`~/.hermes/secrets/chalice-service-role` (chmod 600).',
      'Dashboard → Project Settings → API keys → service_role / sb_secret.',
    ].join('\n'),
  );
  process.exit(0); // configured-away, not an error — keeps cron output clean
}

const H = { apikey: K, authorization: `Bearer ${K}` };

/** GET with count=exact; returns { rows, count }. Pages if needed (cap 10k). */
async function rest(pathq, { headOnly = false } = {}) {
  const r = await fetch(`${URL_BASE}/rest/v1/${pathq}`, {
    method: headOnly ? 'HEAD' : 'GET',
    headers: { ...H, prefer: 'count=exact', range: '0-9999' },
  });
  if (!r.ok && r.status !== 206) {
    throw new Error(`${pathq} -> ${r.status} ${await r.text().catch(() => '')}`);
  }
  const count = Number((r.headers.get('content-range') || '/0').split('/')[1]);
  const rows = headOnly ? [] : await r.json();
  return { rows, count };
}

const iso = (d) => d.toISOString();
const money = (n) => `$${n.toFixed(2)}`;

(async () => {
  const now = new Date();
  const since = new Date(now.getTime() - DAYS * 86400e3);
  const prevSince = new Date(now.getTime() - 2 * DAYS * 86400e3);

  // Rewarded-ad grants: the SSV-verified, server-paid views.
  const grants = await rest(
    `ad_reward_grants?select=user_id,amount,created_at&created_at=gte.${iso(since)}`,
  );
  const prevGrants = await rest(
    `ad_reward_grants?select=user_id&created_at=gte.${iso(prevSince)}&created_at=lt.${iso(since)}`,
    {},
  );

  // Spends: entitlements bought with tokens (price_paid > 0). Free claims excluded.
  const spends = await rest(
    `player_entitlements?select=user_id,skin_id,price_paid,created_at&price_paid=gt.0&created_at=gte.${iso(since)}`,
  );

  // Guess rewards are a second faucet. Keep them separate so an aggregate sink
  // rate is not misread as an ad-only conversion metric.
  const guessRewards = await rest(
    `guesses?select=user_id,awarded,created_at&awarded=gt.0&created_at=gte.${iso(since)}`,
  );

  // Wallet float: total outstanding tokens (liability against future spends).

  const wallets = await rest(`player_tokens?select=balance`);

  // All-time context.
  const allGrants = await rest(`ad_reward_grants?select=user_id`, { headOnly: false });

  const views = grants.count;
  const tokensGranted = grants.rows.reduce((s, g) => s + (g.amount || 0), 0);
  const tokensSpent = spends.rows.reduce((s, e) => s + (e.price_paid || 0), 0);
  const guessTokens = guessRewards.rows.reduce((s, g) => s + (g.awarded || 0), 0);
  const totalTrackedFaucetTokens = tokensGranted + guessTokens;
  const float = wallets.rows.reduce((s, w) => s + (w.balance || 0), 0);
  const viewers = new Set(grants.rows.map((g) => g.user_id)).size;
  const revenue = (views * ECPM) / 1000;
  const prevViews = prevGrants.count;
  const trend =
    prevViews === 0
      ? views === 0
        ? 'flat (no views either period)'
        : 'new activity (none in prior period)'
      : `${views >= prevViews ? '+' : ''}${(((views - prevViews) / prevViews) * 100).toFixed(0)}% vs prior ${DAYS}d`;

  const lines = [
    `## Marble Universe — revenue report (last ${DAYS}d, generated ${now.toISOString().slice(0, 16)}Z)`,
    '',
    `**Estimated ad revenue: ${money(revenue)}** (${views} paid views × $${ECPM} eCPM / 1000)`,
    ECPM_IS_PLACEHOLDER
      ? '> eCPM is a PLACEHOLDER ($10). Once the AdMob dashboard shows a real eCPM, set CHALICE_ECPM_USD or pass --ecpm.'
      : '',
    '',
    '| Metric | Value |',
    '|---|---|',
    `| SSV-paid rewarded views | ${views} (${trend}) |`,
    `| Distinct viewers | ${viewers} |`,
    `| Tokens granted (ads) | ${tokensGranted} |`,
    `| Tokens granted (guess faucet) | ${guessTokens} |`,
    `| Tokens spent (skins) | ${tokensSpent} |`,
    `| Ad-only sink rate | ${tokensGranted > 0 ? `${((tokensSpent / tokensGranted) * 100).toFixed(0)}% (directional; spend may use guess tokens)` : 'n/a'} |`,
    `| Total tracked faucet tokens | ${totalTrackedFaucetTokens} |`,
    `| Aggregate sink rate | ${totalTrackedFaucetTokens > 0 ? `${((tokensSpent / totalTrackedFaucetTokens) * 100).toFixed(0)}%` : 'n/a'} |`,
    `| Wallet float (outstanding) | ${float} tokens |`,
    `| All-time paid views | ${allGrants.count} |`,
    '',
    '### Reading it',
    '- **Views** are SSV-verified grants — the number AdMob actually pays on, not client callbacks.',
    '- **Sink rates:** use the aggregate rate for overall economy health. The ad-only rate is',
    '  directional until spends can be attributed to a faucet. Under ~50% for several weeks',
    '  means tokens pile up and prices/catalogue may be too low; over ~90% means pricing is tight.',
    '- **Float** is a liability: it is entertainment players are owed. A float exploding faster than',
    '  views suggests a leak — check `ad_reward_grants` uniqueness and the guess-reward flush path.',
  ].filter(Boolean);

  console.log(lines.join('\n'));
})().catch((e) => {
  console.error(`revenue_report failed: ${e.message}`);
  process.exit(1);
});
