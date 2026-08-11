import React, { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChaliceScene } from '../src/render/ChaliceScene';
import { Splash } from '../src/components/Splash';
import { SettingsMenu } from '../src/components/SettingsMenu';
import { useGameStore, selectIsFull, selectFill } from '../src/state/store';
import { useSettingsStore } from '../src/state/settingsStore';
import { play as playSound } from '../src/audio/sound';
import { IS_PREVIEW } from '../src/config/variant';
import { PinchZoomArea, clampZoom } from '../src/render/PinchZoomArea';
import { VesselRoster } from '../src/components/VesselRoster';
import { SkinShop } from '../src/components/SkinShop';
import { loadOwnerToken } from '../src/net/worldMembership';
import { GuessPicker } from '../src/components/GuessPicker';
import { GuessRevealSheet } from '../src/components/GuessRevealSheet';
import { AdOfferSheet } from '../src/components/AdOfferSheet';
import { useSkinStore } from '../src/skins/skinStore';
import { shouldPromptGuess, shouldShowReveal } from '../src/game/guessFlow';
import { hudFillText, spawnSubLabel } from '../src/game/hudText';
import {
  GEAR_BTN_SIZE,
  ICON_BTN_SIZE,
  SMALL_BTN_SIZE,
  SPAWN_BTN_PADDING_H,
  SPAWN_BTN_PADDING_V,
  SPAWN_BTN_FONT_SIZE,
  SPAWN_SUB_LABEL_FONT_SIZE,
  LEVEL_PILL_PADDING_H,
  LEVEL_PILL_PADDING_V,
  LEVEL_VALUE_FONT_SIZE,
  TOKEN_PILL_MIN_HEIGHT,
  TOKEN_PILL_PADDING_H,
  SKINS_BTN_MIN_HEIGHT,
} from '../src/ui/touchTargets';
import {
  shouldOfferAd,
  adOfferSuppression,
  isAdOfferLevel,
  recordDecline,
  recordWatched,
} from '../src/ads/adOffer';
import { ADS_ENABLED } from '../src/ads/adsEnabled';
import { useT } from '../src/i18n';
import { ensureConsent } from '../src/ads/adConsent';
import { testDeviceIds } from '../src/ads/testDevices';
import { adsUsingTestIds } from '../src/config/buildIdentity';
import { watchRewardedAd } from '../src/ads/rewardedFlow';
import { adOfferNotice, shouldKeepOfferOpen } from '../src/ads/adOfferCopy';
import { utcDayKey, MAX_ADS_PER_DAY } from '../src/ads/adPolicy';
import {
  fetchGuessOptions,
  fetchGuessResult,
  fetchTokenBalance,
  fetchAdQuota,
  fetchWorldInfo,
  type GuessOptions,
  type GuessReveal,
} from '../src/net/vesselClient';

// Version line for OTA verification — shown in HUD.
const OTA_TAG = 'v0.32.0+authidentity';

// Zoom is a MULTIPLIER on the auto-fit distance, not an absolute distance, so
// framing stays correct as the vessel grows each level.
// MIN_ZOOM / MAX_ZOOM live in PinchZoomArea so the +/- rail and the pinch
// gesture cannot drift apart on what the limits are.
const ZOOM_STEP = 1.18;

export default function GameScreen() {
  const [gameStarted, setGameStarted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  /**
   * Owner token for the CURRENT world, resolved lazily when the shop opens.
   *
   * select_world_skin is owner-token gated server-side, so a shop opened without
   * it renders every WEAR as a silent failure. VesselRoster resolved this via
   * loadOwnerToken(info.shareCode) after world_info; the HUD path must do the
   * same or the promoted button is a downgrade.
   */
  const [shopOwnerToken, setShopOwnerToken] = useState<string | null>(null);
  /** Bucket ladder for the current level; null when not guessable or offline. */
  const [guessOptions, setGuessOptions] = useState<GuessOptions | null>(null);
  /** Levels the player chose to skip guessing on, so they are not re-prompted. */
  const [dismissedGuessLevels, setDismissedGuessLevels] = useState<number[]>([]);
  const [reveal, setReveal] = useState<GuessReveal | null>(null);
  const [tokens, setTokens] = useState<number | null>(null);
  /**
   * Rewarded-ad offer state.
   *
   * `declinedAdLevels` / `watchedAdLevels` are the reason the sheet is not a
   * trap: without them, `shouldOfferAd` would be true again on the very next
   * render — and this component re-renders every 250 ms from the reconcile
   * interval. See src/ads/adOffer.ts.
   *
   * Consent and module availability are held as state rather than read inline
   * because both are async/native lookups; calling them during render would
   * hit a native bridge on every frame.
   */
  /**
   * NO `adsReady` STATE. Deliberately removed — see the long comment further
   * down. Any state holding "is the ads module loadable" can only be populated by
   * require()ing a native module during gameplay, which is the exact thing that
   * grey-screened and then crashed the entry paths. `moduleAvailable` reads the
   * build-time flag instead.
   */
  const [adConsented, setAdConsented] = useState(false);
  const [adQuotaRemaining, setAdQuotaRemaining] = useState<number | null>(null);
  const [declinedAdLevels, setDeclinedAdLevels] = useState<number[]>([]);
  const [watchedAdLevels, setWatchedAdLevels] = useState<number[]>([]);
  const [adBusy, setAdBusy] = useState(false);
  const [adNotice, setAdNotice] = useState<string | null>(null);
  /** Set when the player just created/joined a world on the splash. */
  const [pendingWorldId, setPendingWorldId] = useState<number | null>(null);
  // undefined => ChaliceScene auto-fits to the (growing) vessel. Zoom buttons
  // nudge a multiplier instead of an absolute distance, so framing stays correct
  // as levels scale up.
  const [zoom, setZoom] = useState(1);
  const insets = useSafeAreaInsets();
  /**
   * Subscribed translator. Read at render time only — never captured inside the
   * RAF/physics or interval closures below, which outlive a language change.
   */
  const t = useT();
  const hydrateSettings = useSettingsStore((s) => s.hydrate);

  const level = useGameStore((s) => s.level);
  const config = useGameStore((s) => s.config);
  const totalSpawned = useGameStore((s) => s.totalSpawned);
  const initLevel = useGameStore((s) => s.initLevel);
  const skipToLevel = useGameStore((s) => s.skipToLevel);
  const rejoinServer = useGameStore((s) => s.rejoinServer);
  const localOverride = useGameStore((s) => s.localOverride);
  const dropMarble = useGameStore((s) => s.dropMarble);
  const connect = useGameStore((s) => s.connect);
  // Resolved by connect(); the roster needs it to query the right vessel.
  const worldId = useGameStore((s) => s.worldId);
  const completedVesselId = useGameStore((s) => s.completedVesselId);
  const clearCompletedVessel = useGameStore((s) => s.clearCompletedVessel);
  const reconcile = useGameStore((s) => s.reconcile);
  const isFull = useGameStore(selectIsFull);
  const fill = useGameStore(selectFill);

  // Load persisted settings once, at mount rather than on game start: the
  // graphics tier is read when the very first cannon world is built, so waiting
  // until Begin would construct level 1 with the wrong solver iteration count.
  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  // Connect to the shared vessel once the player enters the game.
  useEffect(() => {
    if (!gameStarted) return;
    let teardown: (() => void) | undefined;
    let cancelled = false;
    void connect(pendingWorldId).then((unsub) => {
      if (cancelled) {
        unsub();
        return;
      }
      teardown = unsub;
    });
    return () => {
      cancelled = true;
      teardown?.();
    };
  }, [gameStarted, connect, pendingWorldId]);

  // Converge local bodies toward the authoritative count. Interval rather than
  // per-frame: reconcile() is capped per call and spawning is the expensive part.
  useEffect(() => {
    if (!gameStarted) return;
    const id = setInterval(() => reconcile(), 250);
    return () => clearInterval(id);
  }, [gameStarted, reconcile]);

  // Fetch the world's skin selections once per world/level. Level is in the
  // deps so a co-op partner's mid-session skin change is picked up at the next
  // vessel without polling — skins are cosmetic, a one-level lag is fine.
  // fetchWorldSkins keeps prior state on failure (see skinStore).
  useEffect(() => {
    if (!gameStarted) return;
    void useSkinStore.getState().refreshWorldSkins(worldId);
  }, [gameStarted, worldId, level]);

  // Auto-advance when full
  useEffect(() => {
    if (isFull) {
      playSound('levelComplete');
      const t = setTimeout(() => initLevel(level + 1), 1200);
      return () => clearTimeout(t);
    }
  }, [isFull, level, initLevel]);

  /**
   * Fetch the bucket ladder for the level being played.
   *
   * Keyed on `level` so each generation gets its own ladder, and the result is
   * discarded by shouldPromptGuess() if the level moved on while the request was
   * in flight. Failures leave options null, which simply means no picker — the
   * mechanic is optional, so it must never block entry to the vessel.
   */
  useEffect(() => {
    if (!gameStarted) return;
    let cancelled = false;
    void fetchGuessOptions(worldId).then((o) => {
      if (!cancelled) setGuessOptions(o);
    });
    return () => {
      cancelled = true;
    };
  }, [gameStarted, level, worldId]);

  /**
   * Fetch the reveal for the vessel that just completed.
   *
   * Uses the LATCHED id rather than the live snapshot: by now the store has
   * advanced to the next generation, so `remote` describes a vessel that has not
   * completed and carries no guess.
   */
  useEffect(() => {
    if (completedVesselId == null) return;
    let cancelled = false;
    void fetchGuessResult(completedVesselId).then((r) => {
      if (cancelled) return;
      if (shouldShowReveal(r)) {
        setReveal(r);
      } else {
        // Nothing to show (no guess placed, or not yet settled). Release the
        // latch so the NEXT completion is not blocked by this one.
        clearCompletedVessel();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [completedVesselId, clearCompletedVessel]);

  /** Keep the HUD balance current: on entry, and after each settled reveal. */
  useEffect(() => {
    if (!gameStarted) return;
    void fetchTokenBalance().then(setTokens);
  }, [gameStarted, reveal]);

  /**
   * Open the skin shop from the HUD.
   *
   * Resolves the owner token FIRST but opens regardless of the result: browsing
   * and buying need no token (purchase_skin is authenticated by the session), and
   * only WEAR is owner-gated. Refusing to open for a visitor would hide the whole
   * catalogue from anyone who joined someone else's world.
   */
  const openShop = useCallback(async () => {
    setShopOpen(true);
    const info = await fetchWorldInfo(worldId);
    setShopOwnerToken(info ? await loadOwnerToken(info.shareCode) : null);
  }, [worldId]);

  /**
   * Refresh the balance when the shop closes: a purchase debits server-side, so
   * the HUD pill would otherwise keep showing the pre-purchase number and read
   * as "my tokens were not spent".
   */
  const closeShop = useCallback(() => {
    setShopOpen(false);
    void fetchTokenBalance().then(setTokens);
  }, []);

  /**
   * ADS AVAILABILITY IS NO LONGER PROBED DURING GAMEPLAY AT ALL.
   *
   * ============================================================================
   * WHY THE DEFERRED PROBE WAS ALSO WRONG (2026-08-06, third and fourth reports)
   * ============================================================================
   * History of this one effect, because each fix was partial:
   *   1. It awaited ensureConsent() at mount -> UMP native activity raced the
   *      expo-gl surface -> grey screen. Consent moved to the watch tap.
   *   2. It still called isAdsAvailable() at mount, which require()s the AdMob
   *      native module -> same race, same grey screen. Probe deferred 4s.
   *   3. The app then crashed ~5s into the vessel screen — i.e. right after that
   *      4s timer fired. A DELAY IS NOT A FIX. It moved the native require off
   *      the mount and onto an arbitrary later moment, which is still a race,
   *      just one that is harder to attribute.
   *
   * So the eager probe is gone. `moduleAvailable` is now the BUILD-TIME constant
   * `ADS_ENABLED`, which touches nothing native and cannot race anything.
   *
   * Actual availability is discovered where it is actually needed: inside
   * `watchRewardedAd()` on the WATCH tap, which already calls isAdsAvailable()
   * first and resolves `{ok:false, reason:'unavailable'}` without throwing. By
   * then the surface has been live for seconds and the player has asked for an
   * ad, so a native load is both safe and expected.
   *
   * THE TRADE-OFF, STATED PLAINLY: on a build with no ads module (Expo Go, or a
   * pre-ads binary receiving this OTA) the offer sheet can now appear and the
   * WATCH tap will report "no ads right now" instead of the sheet being hidden.
   * That is a strictly better failure than a crash on the entry path, and
   * `adOfferNotice()` already has non-blaming copy for exactly this outcome.
   *
   * DO NOT reintroduce an eager probe, on a timer or otherwise. If the offer
   * sheet must be hidden on module-less builds, gate it on a value that is known
   * WITHOUT loading the module (a build flag, or a result cached from a previous
   * successful tap) — never on a fresh native require during gameplay.
   */

  /**
   * Refresh the SERVER's ad quota whenever a cadence level comes up.
   *
   * The server figure is used instead of the AsyncStorage tally in adPolicy.ts,
   * because a reinstall clears that tally and a rooted device edits it — so the
   * local copy would offer a view the server then refuses, which reads to the
   * player as the reward being stolen. Only fetched on levels that can actually
   * carry an offer, to avoid an RPC per level for nothing.
   *
   * null (unknown) is preserved rather than coerced to 0: a false zero would
   * suppress the offer for a player who is not capped at all.
   */
  useEffect(() => {
    if (!gameStarted) return;
    if (!isAdOfferLevel(level)) return;
    let cancelled = false;
    void fetchAdQuota().then((q) => {
      if (!cancelled) setAdQuotaRemaining(q ? q.remaining : null);
    });
    return () => {
      cancelled = true;
    };
  }, [gameStarted, level]);

  /**
   * Clear the stale outcome notice when the level turns over.
   *
   * Without this, "Ad closed early" from level 4 would still be on the sheet
   * when it opens for level 6.
   */
  useEffect(() => {
    setAdNotice(null);
  }, [level]);

  /**
   * Whether the guess picker currently owns the screen.
   *
   * Computed once and passed to BOTH gates so the two pre-level modals cannot
   * both decide they are visible on the same transition. The guess prompt wins:
   * it is gameplay the player can be paid for, whereas the ad is a top-up that
   * can be re-offered on the next cadence hit.
   */
  const guessVisible = shouldPromptGuess({
    options: guessOptions,
    level,
    dismissedLevels: dismissedGuessLevels,
    marbleCount: fill.online ? fill.current : null,
  });

  const adOfferInput = {
    level,
    declinedLevels: declinedAdLevels,
    watchedLevels: watchedAdLevels,
    otherModalVisible:
      guessVisible || rosterOpen || settingsOpen || shopOpen || reveal !== null,
    gate: {
      /**
       * The BUILD-TIME flag, not a runtime probe.
       *
       * Reading `ADS_ENABLED` touches nothing native, so it cannot race the GL
       * surface. Whether the module actually loads is discovered on the WATCH
       * tap inside watchRewardedAd(), which handles absence as a typed outcome.
       */
      moduleAvailable: ADS_ENABLED,
      /**
       * Deliberately TRUE regardless of `adConsented`.
       *
       * Consent is now gathered on the watch tap, not at mount (see onWatchAd),
       * so at offer time it is legitimately unresolved. Gating the offer on it
       * would mean the sheet never appeared at all — the player would have no
       * way to trigger the consent flow, so consent could never be obtained.
       *
       * Nothing is compromised: `ensureConsent()` still runs BEFORE any ad is
       * requested, and a refusal aborts without showing one.
       */
      consentObtained: true,
      /**
       * A session is required so the grant has an owner. `worldId` being
       * resolved is the observable proxy for connect() having established the
       * anon session — openAdRewardTicket() binds the nonce to auth.uid()
       * server-side, so without one the ticket mint would simply fail.
       */
      hasSession: worldId !== null,
      busy: adBusy,
      /**
       * The SERVER's remaining count, expressed as a tally. Mapping it back
       * through the tally shape keeps a single cap rule in adPolicy.ts rather
       * than duplicating the comparison here. Unknown (null) is treated as
       * "not capped" — the server refuses authoritatively if it is wrong.
       */
      tally:
        adQuotaRemaining === null
          ? null
          : {
              day: utcDayKey(),
              count: Math.max(0, MAX_ADS_PER_DAY - adQuotaRemaining),
            },
    },
  };

  const adOfferVisible = shouldOfferAd(adOfferInput);

  /**
   * DIAGNOSTIC: name the blocker instead of leaving it to be inferred.
   *
   * `adOfferSuppression()` already computes a precise reason and the boolean
   * wrapper threw it away, so a sheet that fails to appear was indistinguishable
   * from a broken ad path — which cost a long on-device investigation. Logging
   * it turns "the sheet never showed" into a named cause on a single logcat line.
   *
   * Gated to non-production so it cannot add noise to a shipped build.
   */
  if (IS_PREVIEW) {
    const reason = adOfferSuppression(adOfferInput);
    if (reason !== null) {
      console.warn(`[ads] offer suppressed at level ${level}: ${reason}`);
    }
  }

  /**
   * Run one view. NEVER throws — `watchRewardedAd` resolves a typed outcome for
   * every path, because an unhandled rejection under a bare onPress is how
   * "create vessel" crashed the app (commit 4949284).
   */
  const onWatchAd = async () => {
    if (adBusy) return;
    setAdBusy(true);
    setAdNotice(null);

    /**
     * Gather consent HERE, on the tap — not at mount.
     *
     * The UMP form is a native activity. Presenting it while the GL canvas is
     * still coming up grey-screened the app (see the availability effect above).
     * On a tap the surface is long since live, and a dialog is exactly what the
     * player expects after asking to watch an ad.
     *
     * Ordering is still respected: consent resolves BEFORE any ad is requested,
     * which is the compliance requirement `src/ads/adConsent.ts` exists to meet.
     * `ensureConsent()` never rejects — it reports `unavailable` for Expo Go.
     */
    let personalized = adConsented;
    if (!adConsented) {
      /**
       * Pass the AdMob test device ids into UMP as well as into the ads SDK.
       *
       * They are two SEPARATE mechanisms and both are needed: UMP's copy only
       * simulates consent-form geography, while the ads SDK's
       * RequestConfiguration (applied inside watchRewardedAd) is what makes the
       * impression non-billable. Registering only one leaves the developer
       * watching LIVE ads on the internal build, which is click fraud.
       *
       * `testDeviceIds()` is a pure read of an inlined build-time env var —
       * nothing native, so it cannot race the GL surface.
       */
      const consent = await ensureConsent({ testDeviceIds: testDeviceIds() });
      setAdConsented(consent.canRequestAds);
      personalized = consent.canRequestAds;

      // Refusal is a valid answer, not an error. Treat the level as answered so
      // the player is not re-prompted, and say nothing further.
      if (!consent.canRequestAds) {
        setAdBusy(false);
        setDeclinedAdLevels((prev) => recordDecline(prev, level));
        return;
      }
    }

    const outcome = await watchRewardedAd({
      // Respect a non-personalised consent choice. Passing personalised ads to
      // a player who refused them is a compliance breach, not a preference.
      requestNonPersonalizedAdsOnly: !personalized,
    });
    setAdNotice(adOfferNotice(outcome));
    setAdBusy(false);

    /**
     * Mark the level watched unless the failure is worth retrying, so a
     * transient no-fill does not cost the player the whole level's offer.
     */
    if (!shouldKeepOfferOpen(outcome)) {
      setWatchedAdLevels((prev) => recordWatched(prev, level));
    }

    // Re-read both authoritative numbers. Never derive them locally.
    void fetchTokenBalance().then(setTokens);
    void fetchAdQuota().then((q) => setAdQuotaRemaining(q ? q.remaining : null));
  };

  // Splash gate — shared template with Project Marbles.
  if (!gameStarted) {
    return (
      <Splash
        onStart={() => setGameStarted(true)}
        /**
         * A create/join returns the new world id. Hand it straight to connect()
         * via pendingWorldId rather than relying on the persisted value: the kv
         * write and this render race, and reading storage could bind the session
         * to the PREVIOUS world for its first fetch.
         */
        onEnterWorld={(id) => {
          setPendingWorldId(id);
          setGameStarted(true);
        }}
      />
    );
  }

  return (
    <View style={styles.root}>
      {/*
        Pinch wraps ONLY the scene, never the HUD. The GestureDetector's View is
        absoluteFill, so wrapping the whole root would sit over the DROP button
        and the settings gear and swallow their presses.
        Single-finger touches are not claimed by Gesture.Pinch, so they still
        reach the Canvas and OrbitControls rotates as before.
      */}
      <PinchZoomArea zoom={zoom} onZoomChange={setZoom}>
        <ChaliceScene zoom={zoom} />
      </PinchZoomArea>

      {/* Top status row */}
      <View
        style={[styles.topRow, { top: insets.top + 8 }]}
        pointerEvents="box-none"
      >
        <Text style={styles.title}>{t('brand.name')}</Text>
        <View style={styles.topRight} pointerEvents="auto">
          {/* Balance is omitted entirely when unknown (offline / no session)
              rather than shown as 0 — a false zero looks like tokens were lost.
              It is also the PRIMARY route into the skin shop: a displayed
              balance invites a tap, and this used to be an inert <View> that
              silently ignored one. Ledger evidence for how badly that hid the
              economy: owned=3, tokens_spent=0 — every entitlement was a free
              auto-claimed seed and no skin had ever been bought. */}
          {tokens !== null && (
            <TouchableOpacity
              style={styles.tokenPill}
              onPress={() => void openShop()}
              accessibilityLabel={t('hud.shopA11y', { n: tokens })}
              testID="token-pill"
            >
              <Text style={styles.tokenText}>◈ {tokens}</Text>
            </TouchableOpacity>
          )}
          {/* SKINS, promoted out of the vessel roster.
              It previously lived two taps deep inside "who contributed to this
              vessel", which is discoverability debt rather than hierarchy — and
              `hud.skinsA11y` already existed, unused, in all ten catalogs,
              which suggests a HUD-level entry point was the original intent. */}
          <TouchableOpacity
            style={styles.skinsBtn}
            onPress={() => void openShop()}
            accessibilityLabel={t('hud.skinsA11y')}
            testID="skins-btn"
          >
            <Text style={styles.skinsBtnText}>{t('skins.title')}</Text>
          </TouchableOpacity>
          {/* Version string is developer scaffolding — preview builds only. */}
          {/**
           * OTA tag plus the ad-id state.
           *
           * The applicationId is now INVARIANT across variants (the `.preview`
           * suffix was removed), so there is only ever one Marble Universe
           * installed and nothing to disambiguate — `buildIdLabel()` is
           * deliberately not rendered here. It still exists and is still
           * asserted, so a re-introduced suffix would surface at runtime.
           *
           * REAL-ADS is the segment that matters: this line is preview-gated,
           * so seeing it means a non-production build is pointed at LIVE ad
           * units, which is a click-fraud risk rather than a cosmetic detail.
           */}
          {IS_PREVIEW && (
            <Text style={styles.version} testID="build-id">
              {[
                OTA_TAG,
                adsUsingTestIds() === false ? 'REAL-ADS' : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          )}
          <TouchableOpacity
            style={styles.gearBtn}
            onPress={() => setSettingsOpen(true)}
            accessibilityLabel={t('hud.settingsA11y')}
          >
            <Text style={styles.gearBtnText}>⚙</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Right-edge zoom rail */}
      <View style={styles.zoomRail} pointerEvents="box-none">
        <View pointerEvents="auto" style={{ gap: 8 }}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setZoom((z) => clampZoom(z / ZOOM_STEP))}
          >
            <Text style={styles.iconBtnText}>+</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setZoom((z) => clampZoom(z * ZOOM_STEP))}
          >
            <Text style={styles.iconBtnText}>−</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* "FULL!" banner */}
      {isFull && (
        <View style={styles.fullBanner} pointerEvents="none">
          <Text style={styles.fullBannerText}>CHALICE FULL · NEXT</Text>
        </View>
      )}

      {/* Bottom control bar */}
      <View
        style={[styles.bottomRow, { bottom: insets.bottom + 16 }]}
        pointerEvents="box-none"
      >
        {/* Tapping the level opens the vessel roster: who else is here, what
            each contributed, and (owner only) the public/private toggle. */}
        {/* pointerEvents lives on the wrapping View: TouchableOpacity has no
            such prop, and the parent row is box-none so an untouchable wrapper
            would swallow nothing but also receive nothing. */}
        <View pointerEvents="auto">
          <TouchableOpacity
            style={styles.levelPill}
            onPress={() => setRosterOpen(true)}
            accessibilityLabel={t('hud.rosterA11y')}
            testID="level-pill"
          >
            <Text style={styles.levelLabel}>LEVEL</Text>
            <Text style={styles.levelValue}>{level}</Text>
            {/* Target is PREVIEW-ONLY: printing it in production would hand the
                player the answer the guessing mechanic hides. See hudText.ts. */}
            <Text style={styles.levelTarget}>{hudFillText(fill, IS_PREVIEW)}</Text>
          </TouchableOpacity>
        </View>

        {/* Preview indicator. Without this, a locally-previewed level is visually
            identical to the real shared vessel, which reads as a sync bug. */}
        {localOverride && (
          <TouchableOpacity
            style={styles.previewPill}
            onPress={() => rejoinServer()}
            accessibilityLabel={t('hud.returnA11y')}
          >
            <Text style={styles.previewText}>PREVIEW · TAP TO REJOIN</Text>
          </TouchableOpacity>
        )}

        <View pointerEvents="auto">
          <TouchableOpacity
            style={styles.spawnBtn}
            onPress={() => { playSound('drop'); void dropMarble(); }}
            activeOpacity={0.7}
            accessibilityLabel={t('action.dropA11y')}
          >
            <Text style={styles.spawnBtnText}>{t('action.drop')}</Text>
            <Text style={styles.spawnSubLabel}>{spawnSubLabel(fill, totalSpawned)}</Text>
          </TouchableOpacity>
        </View>

        {/* DEBUG level skip — PREVIEW BUILDS ONLY.
            These drive a client-side level override against a shared,
            server-authoritative fill count, so shipping them (even hidden)
            would be a cheat vector. Gating on the build-time constant means
            Metro strips this subtree from the production bundle entirely.
            See docs/PRODUCT_DECISIONS.md §5. */}
        {IS_PREVIEW && (
          <View pointerEvents="auto" style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={styles.smallBtn}
              onPress={() => skipToLevel(Math.max(1, level - 1))}
            >
              <Text style={styles.smallBtnText}>−</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.smallBtn}
              onPress={() => skipToLevel(level + 1)}
            >
              <Text style={styles.smallBtnText}>+</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <SettingsMenu
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />

      <VesselRoster
        visible={rosterOpen}
        onClose={() => setRosterOpen(false)}
        worldId={worldId}
      />

      <SkinShop
        visible={shopOpen}
        onClose={closeShop}
        worldId={worldId}
        ownerToken={shopOwnerToken}
      />

      {/*
        Guess picker. Mounted last so it overlays the HUD, and gated on
        shouldPromptGuess so it never appears for level 1, an already-placed
        guess, a vessel that already has marbles in it, or a level the player
        skipped.

        `marbleCount` is passed LIVE rather than relying on options.open: the
        ladder is fetched once per level, when the vessel is typically empty, so
        `open` goes stale the moment a co-op partner drops a marble. Without this
        the picker stayed up, the submit was refused, and the player was stranded
        behind the error until they found SKIP.

        Gated on fill.online: offline, fill.current falls back to the LOCAL body
        count, which the player's own taps inflate without the server having
        accepted anything. Passing null there keeps the old behaviour rather than
        suppressing the prompt on a number the server has not confirmed.
      */}
      <GuessPicker
        /* Hoisted above so the ad-offer gate can see it and stand down —
           two stacked pre-level sheets swallow each other's presses on
           Android, and the guess prompt is the one worth money. */
        visible={guessVisible}
        options={guessOptions}
        worldId={worldId}
        onClose={() =>
          setDismissedGuessLevels((prev) =>
            prev.includes(level) ? prev : [...prev, level],
          )
        }
        /**
         * Mark the ladder as guessed locally too. Without this the picker would
         * reappear on the next render: the server now has the guess, but
         * `guessOptions` is only refetched when the level changes.
         */
        onGuessed={() =>
          setGuessOptions((o) => (o ? { ...o, alreadyGuessed: true } : o))
        }
      />

      <GuessRevealSheet
        visible={reveal !== null}
        reveal={reveal}
        /**
         * The reveal describes the level that just COMPLETED, which is one below
         * the level now being played — the store advances before the reveal
         * resolves. Showing `level` here would label it with the wrong number.
         */
        level={Math.max(1, level - 1)}
        onClose={() => {
          setReveal(null);
          clearCompletedVessel();
        }}
      />

      {/*
        Rewarded-ad offer. Mounted LAST so it sits above every other sheet, but
        its own gate stands down whenever another one is open, so the z-order is
        a safety net rather than the mechanism.

        Cadence and the decline memory live in src/ads/adOffer.ts — every level
        the player says no to is recorded, because without that this reopens on
        the next render and the player is stuck behind it (the reconcile
        interval re-renders this component four times a second).
      */}
      <AdOfferSheet
        visible={adOfferVisible}
        level={level}
        remainingToday={adQuotaRemaining}
        busy={adBusy}
        notice={adNotice}
        onWatch={() => {
          void onWatchAd();
        }}
        onDecline={() => {
          setAdNotice(null);
          setDeclinedAdLevels((prev) => recordDecline(prev, level));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1220' },
  previewPill: {
    position: 'absolute',
    bottom: 64,
    alignSelf: 'center',
    backgroundColor: 'rgba(234,179,8,0.92)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  previewText: {
    color: '#1A1206',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  topRow: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: '#F8FAFC', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  version: { color: '#64748B', fontSize: 11, fontVariant: ['tabular-nums'] },
  tokenPill: {
    backgroundColor: 'rgba(217,131,36,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(217,131,36,0.6)',
    borderRadius: 999,
    paddingHorizontal: TOKEN_PILL_PADDING_H,
    // minHeight, not height: a 4-digit balance must grow the pill, not clip.
    minHeight: TOKEN_PILL_MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skinsBtn: {
    backgroundColor: 'rgba(15,23,42,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.4)',
    borderRadius: 999,
    paddingHorizontal: TOKEN_PILL_PADDING_H,
    minHeight: SKINS_BTN_MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skinsBtnText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },
  tokenText: {
    color: '#E3C08D',
    fontSize: 12,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  gearBtn: {
    width: GEAR_BTN_SIZE,
    height: GEAR_BTN_SIZE,
    borderRadius: GEAR_BTN_SIZE / 2,
    backgroundColor: 'rgba(15,23,42,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gearBtnText: { color: '#E2E8F0', fontSize: 21 },
  zoomRail: {
    position: 'absolute',
    right: 16,
    top: '40%',
  },
  bottomRow: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  levelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15,23,42,0.85)',
    borderRadius: 14,
    paddingHorizontal: LEVEL_PILL_PADDING_H,
    paddingVertical: LEVEL_PILL_PADDING_V,
  },
  levelLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '800', marginRight: 6, letterSpacing: 1 },
  levelValue: { color: '#F8FAFC', fontSize: LEVEL_VALUE_FONT_SIZE, fontWeight: '900', marginRight: 6 },
  levelTarget: { color: '#64748B', fontSize: 12, fontVariant: ['tabular-nums'] },
  spawnBtn: {
    backgroundColor: '#22D3EE',
    borderRadius: 999,
    paddingHorizontal: SPAWN_BTN_PADDING_H,
    paddingVertical: SPAWN_BTN_PADDING_V,
    shadowColor: '#22D3EE',
    shadowOpacity: 0.5,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
    alignItems: 'center',
  },
  spawnBtnText: { color: '#0B1220', fontSize: SPAWN_BTN_FONT_SIZE, fontWeight: '900', letterSpacing: 3 },
  spawnSubLabel: {
    color: '#0B1220',
    fontSize: SPAWN_SUB_LABEL_FONT_SIZE,
    fontWeight: '700',
    marginTop: 2,
    opacity: 0.6,
  },
  smallBtn: {
    width: SMALL_BTN_SIZE,
    height: SMALL_BTN_SIZE,
    borderRadius: 12,
    backgroundColor: 'rgba(34,211,238,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#22D3EE',
  },
  smallBtnText: { color: '#22D3EE', fontSize: 22, fontWeight: '900' },
  iconBtn: {
    width: ICON_BTN_SIZE,
    height: ICON_BTN_SIZE,
    borderRadius: 12,
    backgroundColor: 'rgba(15,23,42,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnText: { color: '#F8FAFC', fontSize: 26, fontWeight: '900' },
  fullBanner: {
    position: 'absolute',
    top: '40%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  fullBannerText: {
    color: '#FBBF24',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 4,
    textShadowColor: '#0B1220',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
});
