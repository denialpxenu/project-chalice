import {
  AD_OFFER_LEVEL_INTERVAL,
  AD_OFFER_FIRST_LEVEL,
  isAdOfferLevel,
  adOfferSuppression,
  shouldOfferAd,
  recordDecline,
  recordWatched,
  type AdOfferInput,
} from './adOffer';
import { MAX_ADS_PER_DAY, utcDayKey, type AdGateInput } from './adPolicy';

const NOON = Date.parse('2026-08-03T12:00:00.000Z');

const openGate = (over: Partial<AdGateInput> = {}): AdGateInput => ({
  moduleAvailable: true,
  consentObtained: true,
  hasSession: true,
  busy: false,
  tally: { day: utcDayKey(NOON), count: 0 },
  at: NOON,
  ...over,
});

const offer = (over: Partial<AdOfferInput> = {}): AdOfferInput => ({
  level: 2,
  declinedLevels: [],
  watchedLevels: [],
  gate: openGate(),
  ...over,
});

describe('cadence', () => {
  it('offers on every other level', () => {
    expect(AD_OFFER_LEVEL_INTERVAL).toBe(2);
  });

  it('never offers on level 1 — the first vessel is never interrupted', () => {
    expect(isAdOfferLevel(1)).toBe(false);
    expect(adOfferSuppression(offer({ level: 1 }))).toBe('off_cadence');
  });

  it('starts offering at the configured first level', () => {
    expect(isAdOfferLevel(AD_OFFER_FIRST_LEVEL)).toBe(true);
  });

  it('alternates: 2 yes, 3 no, 4 yes, 5 no', () => {
    expect(isAdOfferLevel(2)).toBe(true);
    expect(isAdOfferLevel(3)).toBe(false);
    expect(isAdOfferLevel(4)).toBe(true);
    expect(isAdOfferLevel(5)).toBe(false);
    expect(isAdOfferLevel(100)).toBe(true);
  });

  it('holds the cadence deep into a session', () => {
    // Guards an off-by-one that only shows up after the first few levels.
    const offered = [];
    for (let l = 1; l <= 20; l += 1) if (isAdOfferLevel(l)) offered.push(l);
    expect(offered).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
  });

  it('rejects a non-finite or fractional level instead of throwing', () => {
    expect(isAdOfferLevel(NaN)).toBe(false);
    expect(isAdOfferLevel(Infinity)).toBe(false);
    expect(isAdOfferLevel(2.7)).toBe(true); // floor(2.7) === 2
    expect(isAdOfferLevel(3.7)).toBe(false);
  });
});

describe('decline is respected', () => {
  it('offers on a fresh cadence level', () => {
    expect(shouldOfferAd(offer())).toBe(true);
    expect(adOfferSuppression(offer())).toBeNull();
  });

  it('does not re-offer on a level the player declined', () => {
    // THE stranding bug: without this the sheet reopens on the next render,
    // and app/index.tsx re-renders every 250ms from the reconcile interval.
    expect(adOfferSuppression(offer({ declinedLevels: [2] }))).toBe('declined');
    expect(shouldOfferAd(offer({ declinedLevels: [2] }))).toBe(false);
  });

  it('offers again on the NEXT cadence level after a decline', () => {
    // A decline is per-level, not a permanent opt-out.
    const declined = [2];
    expect(shouldOfferAd(offer({ level: 4, declinedLevels: declined }))).toBe(
      true,
    );
  });

  it('does not offer twice on a level already watched', () => {
    expect(adOfferSuppression(offer({ watchedLevels: [2] }))).toBe(
      'already_watched',
    );
  });

  it('reports the decline ahead of a shut gate', () => {
    // A player who said no must not be told "no ads available" — that reads as
    // the app losing their choice.
    expect(
      adOfferSuppression(
        offer({
          declinedLevels: [2],
          gate: openGate({ moduleAvailable: false }),
        }),
      ),
    ).toBe('declined');
  });
});

describe('modal exclusivity', () => {
  it('yields to the guess picker', () => {
    expect(adOfferSuppression(offer({ otherModalVisible: true }))).toBe(
      'other_modal',
    );
  });
});

describe('gate passthrough', () => {
  it('suppresses when the ads module is absent (Expo Go)', () => {
    expect(
      adOfferSuppression(offer({ gate: openGate({ moduleAvailable: false }) })),
    ).toBe('unavailable');
  });

  it('suppresses without consent', () => {
    expect(
      adOfferSuppression(offer({ gate: openGate({ consentObtained: false }) })),
    ).toBe('no_consent');
  });

  it('suppresses without a session to attribute the grant to', () => {
    expect(
      adOfferSuppression(offer({ gate: openGate({ hasSession: false }) })),
    ).toBe('no_session');
  });

  it('suppresses at the daily cap', () => {
    expect(
      adOfferSuppression(
        offer({
          gate: openGate({
            tally: { day: utcDayKey(NOON), count: MAX_ADS_PER_DAY },
          }),
        }),
      ),
    ).toBe('capped');
  });

  it('suppresses while a view is in flight', () => {
    expect(adOfferSuppression(offer({ gate: openGate({ busy: true }) }))).toBe(
      'busy',
    );
  });
});

describe('recordDecline / recordWatched', () => {
  it('appends the level', () => {
    expect(recordDecline([], 2)).toEqual([2]);
    expect(recordWatched([2], 4)).toEqual([2, 4]);
  });

  it('is idempotent — no unbounded growth across re-renders', () => {
    let l = recordDecline([], 2);
    for (let i = 0; i < 50; i += 1) l = recordDecline(l, 2);
    expect(l).toEqual([2]);
  });

  it('never mutates its input', () => {
    const orig: readonly number[] = [2];
    const next = recordDecline(orig, 4);
    expect(orig).toEqual([2]);
    expect(next).toEqual([2, 4]);
  });

  it('floors a fractional level so the key matches the cadence check', () => {
    expect(recordDecline([], 4.9)).toEqual([4]);
  });
});
