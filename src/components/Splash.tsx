import React, { useState, useCallback, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Switch,
} from 'react-native';
import { createAndJoinWorld, joinWorldByCode } from '../game/worldActions';
import { fetchPublicWorlds, type PublicWorld } from '../net/vesselClient';
import { formatShareCode } from '../net/shareCode';
import { useT, tPlural } from '../i18n';

/**
 * Splash screen — structure and style names stay 1:1 with Project Marbles'
 * `!gameStarted` block (splashRoot / splashTitle / splashSub / startButton /
 * startButtonText) so the two apps share one template. Only the palette differs.
 *
 * The entry actions live here rather than behind the settings gear on purpose:
 * levels past 6 are unfinishable alone by design, so a player who never finds the
 * join screen hits a wall and churns. Discoverability outranks splash purity.
 *
 * MODES
 * -----
 * 'home'   -> BEGIN (continue), NEW VESSEL, JOIN
 * 'create' -> name + public/private choice, then create
 * 'join'   -> type a code, or pick from the public list
 *
 * All network work is funnelled through worldActions.ts, which is unit-tested;
 * this component only renders state and reports errors.
 */

const PALETTE = {
  /** Clear-sky blue backdrop. Blue channel dominant. */
  sky: '#2C7FC4',
  /** Deeper zenith blue for the lower vignette. */
  skyDeep: '#1B5E96',
  /** Warm sand — body copy and secondary text. */
  sand: '#E3C08D',
  /** Warm amber — primary action. Red channel dominates blue. */
  amber: '#D98324',
  /** Near-white sun-bleached highlight for the title. */
  bleach: '#FFF8EC',
} as const;

export type SplashProps = {
  /** Continue into whatever world is already joined. */
  onStart: () => void;
  /**
   * Called after a successful create/join, with the new world id. The caller
   * reconnects the store to that world and enters the scene.
   */
  onEnterWorld?: (worldId: number) => void;
};

type Mode = 'home' | 'create' | 'join';

export function Splash({ onStart, onEnterWorld }: SplashProps) {
  const t = useT();
  const [mode, setMode] = useState<Mode>('home');
  /**
   * Separate busy flags per action.
   *
   * A single shared `busy` was a real bug: entering join mode kicks off
   * loadPublic(), and its `setBusy(false)` completes AFTER doJoinCode() has set
   * busy=true — clobbering the in-flight state and, worse, racing the error
   * message so a failed join silently showed nothing. Independent flags mean the
   * background list fetch cannot interfere with the foreground action.
   */
  const [busy, setBusy] = useState(false);
  const [listBusy, setListBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // create
  const [vesselName, setVesselName] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [ownershipWarning, setOwnershipWarning] = useState(false);

  // join
  const [codeInput, setCodeInput] = useState('');
  const [publicList, setPublicList] = useState<PublicWorld[] | null>(null);

  const enter = useCallback(
    (worldId: number) => {
      if (onEnterWorld) onEnterWorld(worldId);
      else onStart();
    },
    [onEnterWorld, onStart],
  );

  const doCreate = useCallback(async () => {
    setBusy(true);
    setError(null);

    /**
     * BELT AND BRACES. createAndJoinWorld() is contractually non-throwing (see
     * tests/createCrash.test.ts), but this callback sits under no error boundary,
     * so a rejection here would be an unhandled rejection that kills the app --
     * which is exactly the reported "create vessel crashes the app". The try/catch
     * costs nothing and converts the worst case from a crash into a message.
     *
     * setBusy(false) MUST run on every path, or a failure leaves the button
     * permanently disabled and the screen looks frozen.
     */
    let res: Awaited<ReturnType<typeof createAndJoinWorld>>;
    try {
      res = await createAndJoinWorld({
        displayName: vesselName.trim() || null,
        isPublic,
      });
    } catch (e) {
      console.warn('[splash] create threw:', e);
      setBusy(false);
      setError(t('vessel.err.create'));
      return;
    }
    setBusy(false);

    if (!res.ok) {
      // Each reason gets its own message: "try again" is useless when the real
      // problem is that this build cannot generate secure randomness.
      setError(
        res.reason === 'no_secure_random'
          ? t('vessel.err.insecureDevice')
          : res.reason === 'code_generation'
            ? t('vessel.err.codeGen')
            : res.reason === 'offline'
              ? t('vessel.err.offline')
              : res.reason === 'code_taken'
                ? t('vessel.err.codeReserve')
                : t('vessel.err.create'),
      );
      return;
    }

    /**
     * Show the code BEFORE entering the scene. It is the only way anyone else can
     * reach this vessel, and the whole premise is that the player needs others.
     * Dropping them straight into the game would bury it.
     */
    setCreatedCode(res.shareCode);
    setOwnershipWarning(!res.ownershipDurable);
  }, [vesselName, isPublic, t]);

  const doJoinCode = useCallback(async () => {
    setBusy(true);
    setError(null);
    // Same non-throwing guarantee and same belt-and-braces as doCreate.
    let res: Awaited<ReturnType<typeof joinWorldByCode>>;
    try {
      res = await joinWorldByCode(codeInput);
    } catch (e) {
      console.warn('[splash] join threw:', e);
      setBusy(false);
      setError(t('vessel.err.join'));
      return;
    }
    setBusy(false);
    if (!res.ok) {
      setError(
        res.reason === 'invalid_code'
          ? t('vessel.err.codeInvalid')
          : res.reason === 'not_found'
            ? t('vessel.err.codeNotFound')
            : res.reason === 'offline'
              ? t('vessel.err.offline')
              : t('vessel.err.join'),
      );
      return;
    }
    enter(res.worldId);
  }, [codeInput, enter, t]);

  const loadPublic = useCallback(async () => {
    // listBusy, NOT busy: this runs in the background when join mode opens and
    // must not touch the state the join button and its error message depend on.
    setListBusy(true);
    try {
      setPublicList(await fetchPublicWorlds(25));
    } catch (e) {
      /**
       * Fires automatically on entering join mode, so an unhandled rejection here
       * would crash the app merely by TAPPING JOIN. Empty list rather than an
       * error: the typed code path still works, and this is a browse convenience.
       */
      console.warn('[splash] public list failed:', e);
      setPublicList([]);
    } finally {
      // finally, or a throw leaves the spinner running forever.
      setListBusy(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'join' && publicList === null) void loadPublic();
  }, [mode, publicList, loadPublic]);

  // ---- created: show the code ------------------------------------------------
  if (createdCode) {
    return (
      <View style={[styles.splashRoot, { backgroundColor: PALETTE.sky }]}>
        <View style={styles.horizon} pointerEvents="none" />
        <Text style={styles.splashTitle}>Vessel Created</Text>
        <Text style={styles.splashSub}>
          Share this code so others can drop marbles in. You will need them.
        </Text>
        <Text style={styles.codeBig} selectable testID="created-code">
          {formatShareCode(createdCode)}
        </Text>
        <Text style={styles.codeHint}>
          {isPublic ? t('vessel.listedPublicly') : t('vessel.privateCodeOnly')}
        </Text>
        {ownershipWarning && (
          <Text style={styles.warning} testID="ownership-warning">
            Warning: secure storage is unavailable, so ownership of this vessel
            will be lost when the app restarts. You will not be able to rename or
            unlist it.
          </Text>
        )}
        <TouchableOpacity
          style={styles.startButton}
          testID="enter-created"
          onPress={onStart}
        >
          <Text style={styles.startButtonText}>ENTER VESSEL</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ---- create ---------------------------------------------------------------
  if (mode === 'create') {
    return (
      <View style={[styles.splashRoot, { backgroundColor: PALETTE.sky }]}>
        <View style={styles.horizon} pointerEvents="none" />
        <Text style={styles.splashTitle}>New Vessel</Text>

        <TextInput
          style={styles.input}
          placeholder={t('vessel.nameLabel')}
          placeholderTextColor="rgba(27,94,150,0.5)"
          value={vesselName}
          onChangeText={setVesselName}
          maxLength={32}
          testID="vessel-name-input"
        />

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>
              {isPublic ? t('vessel.public') : t('vessel.private')}
            </Text>
            <Text style={styles.switchHint}>
              {isPublic
                ? t('vessel.publicHint')
                : t('vessel.privateHint')}
            </Text>
          </View>
          <Switch
            value={isPublic}
            onValueChange={setIsPublic}
            testID="public-switch"
          />
        </View>

        {error && <Text style={styles.error}>{error}</Text>}

        <TouchableOpacity
          style={[styles.startButton, busy && styles.buttonBusy]}
          onPress={doCreate}
          disabled={busy}
          testID="create-confirm"
        >
          {busy ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <Text style={styles.startButtonText}>{t('action.create')}</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setMode('home')} disabled={busy}>
          <Text style={styles.linkText}>Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ---- join -----------------------------------------------------------------
  if (mode === 'join') {
    return (
      <View style={[styles.splashRoot, { backgroundColor: PALETTE.sky }]}>
        <View style={styles.horizon} pointerEvents="none" />
        <Text style={styles.splashTitle}>Join a Vessel</Text>

        <TextInput
          style={styles.input}
          placeholder={t('vessel.codePlaceholder')}
          placeholderTextColor="rgba(27,94,150,0.5)"
          value={codeInput}
          onChangeText={setCodeInput}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={12}
          testID="code-input"
        />

        {error && <Text style={styles.error}>{error}</Text>}

        <TouchableOpacity
          style={[styles.startButton, busy && styles.buttonBusy]}
          onPress={doJoinCode}
          disabled={busy}
          testID="join-confirm"
        >
          {busy ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <Text style={styles.startButtonText}>{t('action.join')}</Text>
          )}
        </TouchableOpacity>

        <Text style={styles.listHeader}>Public vessels</Text>
        <ScrollView style={styles.list} testID="public-list">
          {publicList === null && listBusy && (
            <ActivityIndicator color={PALETTE.bleach} />
          )}
          {publicList !== null && publicList.length === 0 && (
            <Text style={styles.emptyList}>
              No public vessels yet. Create one and list it.
            </Text>
          )}
          {(publicList ?? []).map((w) => (
            <TouchableOpacity
              key={w.shareCode}
              style={styles.listRow}
              onPress={() => setCodeInput(w.shareCode)}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.listName}>
                  {w.displayName || formatShareCode(w.shareCode)}
                </Text>
                <Text style={styles.listMeta}>
                  Level {w.level} · {tPlural('plural.marbles', w.marbleCount)}
                </Text>
              </View>
              <Text style={styles.listCode}>{formatShareCode(w.shareCode)}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <TouchableOpacity onPress={() => setMode('home')} disabled={busy}>
          <Text style={styles.linkText}>Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ---- home -----------------------------------------------------------------
  return (
    <View style={[styles.splashRoot, { backgroundColor: PALETTE.sky }]}>
      {/* Horizon band — sand rising from the bottom of the sky */}
      <View style={styles.horizon} pointerEvents="none" />

      <Text style={styles.splashTitle}>{t('brand.name')}</Text>
      <Text style={styles.splashSub}>{t('brand.tagline')}</Text>

      <TouchableOpacity style={styles.startButton} testID="start-button" onPress={onStart}>
        <Text style={styles.startButtonText}>{t('action.begin')}</Text>
      </TouchableOpacity>

      <View style={styles.secondaryRow}>
        <TouchableOpacity
          style={styles.secondaryButton}
          testID="new-world-button"
          onPress={() => {
            setError(null);
            setMode('create');
          }}
        >
          <Text style={styles.secondaryButtonText}>{t('action.create')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.secondaryButton}
          testID="join-button"
          onPress={() => {
            setError(null);
            setMode('join');
          }}
        >
          <Text style={styles.secondaryButtonText}>{t('action.join')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

Splash.PALETTE = PALETTE;

const styles = StyleSheet.create({
  splashRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  horizon: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '22%',
    backgroundColor: PALETTE.sand,
    opacity: 0.85,
  },
  splashTitle: {
    color: PALETTE.bleach,
    fontSize: 42,
    fontWeight: '900',
    letterSpacing: 1,
    marginBottom: 12,
    textAlign: 'center',
  },
  splashSub: {
    color: 'rgba(255, 248, 236, 0.82)',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 48,
    paddingHorizontal: 20,
  },
  startButton: {
    flexDirection: 'row',
    backgroundColor: PALETTE.amber,
    paddingVertical: 18,
    paddingHorizontal: 36,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    minWidth: 200,
  },
  startButtonText: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 16,
    letterSpacing: 1,
  },
  buttonBusy: { opacity: 0.7 },
  secondaryRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  secondaryButton: {
    borderWidth: 2,
    borderColor: 'rgba(255,248,236,0.75)',
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 24,
  },
  secondaryButtonText: {
    color: PALETTE.bleach,
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 1,
  },
  input: {
    backgroundColor: PALETTE.bleach,
    color: PALETTE.skyDeep,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 18,
    fontSize: 18,
    fontWeight: '700',
    width: '100%',
    marginBottom: 16,
    textAlign: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    marginBottom: 20,
  },
  switchLabel: {
    color: PALETTE.bleach,
    fontWeight: '800',
    fontSize: 16,
  },
  switchHint: {
    color: 'rgba(255,248,236,0.72)',
    fontSize: 12,
    marginTop: 2,
  },
  codeBig: {
    color: PALETTE.bleach,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 4,
    marginVertical: 12,
  },
  codeHint: {
    color: 'rgba(255,248,236,0.8)',
    fontSize: 13,
    marginBottom: 28,
  },
  warning: {
    color: '#FBBF24',
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 8,
  },
  error: {
    color: '#FCA5A5',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 14,
  },
  linkText: {
    color: 'rgba(255,248,236,0.85)',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 18,
  },
  listHeader: {
    color: PALETTE.bleach,
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 1,
    marginTop: 26,
    marginBottom: 8,
    alignSelf: 'flex-start',
  },
  list: {
    width: '100%',
    maxHeight: 180,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,248,236,0.14)',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  listName: {
    color: PALETTE.bleach,
    fontWeight: '700',
    fontSize: 14,
  },
  listMeta: {
    color: 'rgba(255,248,236,0.7)',
    fontSize: 11,
    marginTop: 2,
  },
  listCode: {
    color: PALETTE.sand,
    fontWeight: '800',
    fontSize: 12,
    letterSpacing: 1,
  },
  emptyList: {
    color: 'rgba(255,248,236,0.7)',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 12,
  },
});
