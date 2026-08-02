/**
 * SQL <-> TypeScript parity for the rewarded-ad economy, plus the security
 * posture of migration 0006.
 *
 * The reward amount and daily cap are implemented TWICE: in src/ads/adPolicy.ts
 * (to gate the watch button) and in migration 0006 (to actually move the
 * balance). Divergence is a money bug in both directions -- a client cap higher
 * than the server's offers views the server then refuses, which reads as a
 * stolen reward; a server amount higher than the client's shows the wrong
 * number in the HUD and, if raised carelessly, breaks the "a day of ads must
 * cost less than the $0.99 pack" invariant from PRODUCT_DECISIONS.md §6.
 *
 * Same approach as tests/guessingParity.test.ts and tests/levelingParity.test.ts:
 * parse the constants out of the migration and compare. A live-DB check is
 * stronger but cannot run without credentials.
 *
 * The second half asserts the ACL, because 0004 proved that reasoning about
 * Postgres grants is not reliable: "REVOKE ... FROM anon" is a NO-OP against
 * the implicit PUBLIC grant every new function receives, and that shipped a
 * client-callable token-minting function once already. grant_ad_reward() writes
 * player_tokens, so the same mistake here is directly monetisable.
 */

import * as fs from 'fs';
import * as path from 'path';
import { AD_REWARD_TOKENS, MAX_ADS_PER_DAY } from '../src/ads/adPolicy';

const MIGRATION = path.join(
  __dirname,
  '..',
  'supabase',
  'migrations',
  '0006_ad_rewards.sql',
);

const sql = fs.readFileSync(MIGRATION, 'utf8');

/** Body of one CREATE FUNCTION block, for scoped assertions. */
const fnBody = (name: string): string => {
  const start = sql.indexOf(`FUNCTION public.${name}(`);
  expect(start).toBeGreaterThan(-1);
  const rest = sql.slice(start);
  const end = rest.indexOf('\n$$;');
  return end === -1 ? rest : rest.slice(0, end);
};

describe('ad economy SQL/TS parity', () => {
  it('ad_reward_tokens() matches AD_REWARD_TOKENS', () => {
    const m = sql.match(
      /FUNCTION public\.ad_reward_tokens\(\)[\s\S]*?SELECT\s+(\d+)/,
    );
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBe(AD_REWARD_TOKENS);
  });

  it('max_ads_per_day() matches MAX_ADS_PER_DAY', () => {
    const m = sql.match(
      /FUNCTION public\.max_ads_per_day\(\)[\s\S]*?SELECT\s+(\d+)/,
    );
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBe(MAX_ADS_PER_DAY);
  });

  it('keeps the daily ad yield below the $0.99 pack on the SERVER side too', () => {
    // The invariant that makes ads a top-up rather than an IAP substitute has
    // to hold where the tokens are actually minted, not just in the UI.
    const reward = Number(
      sql.match(/FUNCTION public\.ad_reward_tokens\(\)[\s\S]*?SELECT\s+(\d+)/)![1],
    );
    const cap = Number(
      sql.match(/FUNCTION public\.max_ads_per_day\(\)[\s\S]*?SELECT\s+(\d+)/)![1],
    );
    expect(reward * cap).toBeLessThan(100);
  });

  it('bounds the ledger amount so a bad caller cannot mint a fortune', () => {
    expect(sql).toMatch(/CHECK\s*\(amount > 0 AND amount <= 100\)/);
  });
});

describe('replay and cap enforcement', () => {
  it('makes transaction_id UNIQUE -- the only real replay defence', () => {
    // AdMob retries SSV callbacks until it gets a 2xx. Without this the same
    // view pays repeatedly.
    expect(sql).toMatch(/UNIQUE \(transaction_id\)/);
  });

  it('inserts the ledger row with ON CONFLICT DO NOTHING', () => {
    // Closes the check-then-insert race: a concurrent duplicate yields no row
    // and therefore no payment.
    const body = fnBody('grant_ad_reward');
    expect(body).toMatch(/ON CONFLICT \(transaction_id\) DO NOTHING/);
    expect(body).toMatch(/RETURNING id INTO v_inserted/);
    expect(body).toMatch(/IF v_inserted IS NULL THEN/);
  });

  it('serialises concurrent callbacks per user before counting', () => {
    // Two retries arriving together would both read count=4 and both pay.
    const body = fnBody('grant_ad_reward');
    expect(body).toMatch(/pg_advisory_xact_lock/);
    const lockAt = body.indexOf('pg_advisory_xact_lock');
    const countAt = body.indexOf('ad_grants_today');
    expect(lockAt).toBeGreaterThan(-1);
    expect(lockAt).toBeLessThan(countAt);
  });

  it('returns a non-error result for a duplicate so retries stop', () => {
    // A 500 on an already-paid transaction would make Google retry forever.
    expect(fnBody('grant_ad_reward')).toMatch(/'duplicate'::TEXT/);
  });

  it('counts the daily window in UTC, matching adPolicy.utcDayKey', () => {
    const body = fnBody('ad_grants_today');
    expect(body).toMatch(/AT TIME ZONE 'UTC'/);
    // Sargable half-open range, not date_trunc(created_at), or the index on
    // (user_id, created_at) is unusable and this runs on every callback.
    expect(body).toMatch(/created_at\s*>=/);
    expect(body).toMatch(/created_at\s*</);
    expect(body).not.toMatch(/date_trunc\('day',\s*g\.created_at\)/);
  });

  it('refuses to pay past the cap', () => {
    const body = fnBody('grant_ad_reward');
    expect(body).toMatch(/IF v_today >= v_cap THEN/);
    expect(body).toMatch(/'capped'::TEXT/);
  });
});

describe('security posture (the 0004 lesson)', () => {
  it('revokes grant_ad_reward from PUBLIC, not merely from anon', () => {
    // The exact bug 0004 had to fix. Every new function gets an implicit
    // PUBLIC grant; revoking from `anon` leaves it callable.
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.grant_ad_reward\([^)]*\) FROM PUBLIC;/,
    );
  });

  it('leaves grant_ad_reward callable ONLY by service_role', () => {
    const grants = Array.from(
      sql.matchAll(
        /GRANT EXECUTE ON FUNCTION public\.grant_ad_reward\([^)]*\)\s+TO ([^;]+);/g,
      ),
    ).map((m) => m[1].trim());
    expect(grants).toEqual(['service_role']);
    // Belt and braces: no anon/authenticated grant anywhere for it.
    for (const g of grants) {
      expect(g).not.toMatch(/\banon\b|\bauthenticated\b/);
    }
  });

  it('revokes ad_grants_today from PUBLIC -- it takes an arbitrary user_id', () => {
    // Client-callable, it leaks another player's ad activity.
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.ad_grants_today\(UUID\) FROM PUBLIC;/,
    );
    const grants = Array.from(
      sql.matchAll(
        /GRANT EXECUTE ON FUNCTION public\.ad_grants_today\(UUID\)\s+TO ([^;]+);/g,
      ),
    ).map((m) => m[1].trim());
    expect(grants).toEqual(['service_role']);
  });

  it('exposes only my_ad_quota() to clients, pinned to auth.uid()', () => {
    const body = fnBody('my_ad_quota');
    expect(body).toMatch(/auth\.uid\(\)/);
    // No user_id parameter to spoof.
    expect(sql).toMatch(/FUNCTION public\.my_ad_quota\(\)/);
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.my_ad_quota\(\)\s+TO authenticated;/,
    );
  });

  it('enables RLS on the ledger with no client write policy', () => {
    expect(sql).toMatch(
      /ALTER TABLE public\.ad_reward_grants ENABLE ROW LEVEL SECURITY/,
    );
    const policies = Array.from(
      sql.matchAll(/CREATE POLICY[\s\S]*?ON public\.ad_reward_grants\s+FOR (\w+)/g),
    ).map((m) => m[1].toUpperCase());
    expect(policies).toEqual(['SELECT']);
  });

  it('pins search_path on every SECURITY DEFINER function', () => {
    // Without it a caller-controlled search_path can shadow `public` and
    // hijack a definer-rights function.
    const definers = Array.from(
      sql.matchAll(
        /CREATE OR REPLACE FUNCTION public\.(\w+)\(([\s\S]*?)\)\s*RETURNS[\s\S]*?(?=CREATE OR REPLACE FUNCTION|REVOKE ALL|$)/g,
      ),
    );
    const offenders = definers
      .filter(([block]) => /SECURITY DEFINER/.test(block))
      .filter(([block]) => !/SET search_path = public/.test(block))
      .map(([, name]) => name);
    expect(offenders).toEqual([]);
  });

  it('uses out_ prefixes on RETURNS TABLE params', () => {
    // A RETURNS TABLE OUT param named after a real column stays in scope for
    // the whole body and raises 42702. This schema has hit it before.
    const tables = Array.from(
      sql.matchAll(/RETURNS TABLE \(([\s\S]*?)\)\s*LANGUAGE/g),
    );
    expect(tables.length).toBeGreaterThan(0);
    for (const [, cols] of tables) {
      const names = Array.from(cols.matchAll(/^\s*(\w+)\s+\w/gm)).map(
        (m) => m[1],
      );
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) expect(n).toMatch(/^out_/);
    }
  });
});
