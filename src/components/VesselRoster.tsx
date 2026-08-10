import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  ActivityIndicator,
} from 'react-native';
import {
  fetchContributors,
  fetchWorldInfo,
  setWorldVisibility,
  type Contributor,
  type WorldInfo,
} from '../net/vesselClient';
import { loadOwnerToken } from '../net/worldMembership';
import { formatShareCode } from '../net/shareCode';
import { SkinShop } from './SkinShop';
import { useT, tPlural } from '../i18n';

/**
 * Vessel roster — opened by tapping the level pill.
 *
 * Shows who else is in this generation and what each contributed, plus (for the
 * OWNER only) the public/private toggle.
 *
 * WHY THE TOGGLE IS GATED ON A STORED TOKEN, NOT A FLAG
 * ----------------------------------------------------
 * Visibility is changed via set_world_visibility(), which requires the owner
 * token — the bearer credential minted at creation and stored server-side only as
 * a SHA-256 hash. If any contributor could publish, one person could expose a
 * group's private vessel to a public list. So the control is not merely hidden
 * for non-owners: the server refuses without the token, and this component only
 * renders the control when the token is actually present on this device.
 *
 * WHY THE SWITCH IS OPTIMISTIC BUT REVERTS
 * ----------------------------------------
 * A visibility change is a privacy action. Showing it as applied when the server
 * refused would leave a player believing their vessel is private when it is
 * listed. So the switch moves immediately for responsiveness but snaps back on
 * failure, and says so.
 */

export type VesselRosterProps = {
  visible: boolean;
  onClose: () => void;
  /** Null means the legacy/default world. */
  worldId: number | null;
};

export function VesselRoster({ visible, onClose, worldId }: VesselRosterProps) {
  const t = useT();
  const [info, setInfo] = useState<WorldInfo | null>(null);
  const [rows, setRows] = useState<Contributor[]>([]);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [shopOpen, setShopOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setToggleError(null);
    // Parallel: two independent reads, and the sheet is already open and empty.
    const [i, c] = await Promise.all([
      fetchWorldInfo(worldId),
      fetchContributors(worldId),
    ]);
    setInfo(i);
    setRows(c);
    // Ownership is decided by whether THIS DEVICE holds the token for the world's
    // share code, which is only known after world_info resolves.
    setOwnerToken(i ? await loadOwnerToken(i.shareCode) : null);
    setLoading(false);
  }, [worldId]);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  const onToggleVisibility = useCallback(
    async (next: boolean) => {
      if (!info || !ownerToken) return;
      // Optimistic, so the switch feels immediate.
      setInfo({ ...info, isPublic: next });
      setToggleError(null);
      const ok = await setWorldVisibility(info.worldId, ownerToken, next);
      if (!ok) {
        // Revert: a privacy control must never lie about its state.
        setInfo({ ...info, isPublic: !next });
        setToggleError(t('vessel.err.visibility'));
      }
    },
    [info, ownerToken, t],
  );

  if (!visible) return null;

  /**
   * The shop replaces (not stacks on) the roster sheet — two stacked sheets
   * swallow each other's presses on Android, the same reason the ad gate
   * stands down for the guess picker.
   */
  if (shopOpen) {
    return (
      <SkinShop
        visible
        onClose={() => setShopOpen(false)}
        worldId={info?.worldId ?? worldId}
        ownerToken={ownerToken}
      />
    );
  }

  const total = rows.reduce((sum, r) => sum + r.amount, 0);

  return (
    <View style={styles.backdrop} testID="vessel-roster">
      <View style={styles.sheet}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>
              {info?.displayName || t('vessel.shared')}
            </Text>
            {info && (
              <Text style={styles.subtitle}>
                Level {info.level} · {formatShareCode(info.shareCode)}
              </Text>
            )}
          </View>
          <TouchableOpacity onPress={onClose} testID="roster-close" style={styles.closeBtn}>
            <Text style={styles.closeText}>✕</Text>
          </TouchableOpacity>
        </View>

        {loading && <ActivityIndicator color="#E3C08D" style={{ marginVertical: 16 }} />}

        {!loading && (
          <>
            <Text style={styles.sectionLabel}>
              {rows.length === 0
                ? t('vessel.noContributors')
                : `${tPlural('plural.contributors', rows.length)} · ${tPlural('plural.marbles', total)}`}
            </Text>

            <ScrollView style={styles.list} testID="roster-list">
              {rows.length === 0 && (
                <Text style={styles.empty}>
                  Nobody has dropped a marble into this generation yet. Share your
                  code — you will need help past level 6.
                </Text>
              )}
              {rows.map((r, i) => (
                <View
                  key={`${r.displayName}-${i}`}
                  style={[styles.row, r.isMe && styles.rowMe]}
                >
                  <Text style={styles.rank}>{i + 1}</Text>
                  <Text style={[styles.name, r.isMe && styles.nameMe]} numberOfLines={1}>
                    {r.displayName}
                    {r.isMe ? '  (you)' : ''}
                  </Text>
                  <Text style={styles.amount}>{r.amount}</Text>
                </View>
              ))}
            </ScrollView>

            {/*
              Owner-only. Rendered only when this device actually holds the token,
              because the server will refuse the change without it -- showing a
              dead control would be worse than showing none.
            */}
            {ownerToken && info && (
              <View style={styles.ownerBlock} testID="owner-controls">
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.switchLabel}>
                      {info.isPublic ? t('vessel.listedPublicly') : t('vessel.private')}
                    </Text>
                    <Text style={styles.switchHint}>
                      {info.isPublic
                        ? t('vessel.findableHint')
                        : t('vessel.privateHint')}
                    </Text>
                  </View>
                  <Switch
                    value={info.isPublic}
                    onValueChange={onToggleVisibility}
                    testID="visibility-switch"
                  />
                </View>
                {toggleError && <Text style={styles.error}>{toggleError}</Text>}
              </View>
            )}

            {!ownerToken && info && (
              <Text style={styles.notOwner}>
                {info.isPublic ? 'Listed publicly' : 'Private vessel'} · only the
                creator can change this
              </Text>
            )}

            {/* Skins entry point. Everyone can BUY (entitlements are per-player);
                only the owner can change what the vessel wears, and the shop
                explains that rather than hiding. */}
            <TouchableOpacity
              style={styles.skinsBtn}
              onPress={() => setShopOpen(true)}
              testID="open-skin-shop"
              accessibilityRole="button"
              accessibilityLabel={t('hud.skinsA11y')}
            >
              <Text style={styles.skinsBtnText}>{t('skins.title')}</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11,18,32,0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#12263C',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 34,
    maxHeight: '80%',
  },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6 },
  title: { color: '#FFF8EC', fontSize: 20, fontWeight: '900' },
  subtitle: { color: 'rgba(227,192,141,0.9)', fontSize: 12, marginTop: 3, letterSpacing: 1 },
  closeBtn: { padding: 6 },
  closeText: { color: 'rgba(255,248,236,0.8)', fontSize: 18, fontWeight: '800' },
  sectionLabel: {
    color: 'rgba(255,248,236,0.6)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 10,
    marginBottom: 8,
  },
  list: { maxHeight: 260 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    marginBottom: 5,
    backgroundColor: 'rgba(255,248,236,0.06)',
    gap: 10,
  },
  rowMe: { backgroundColor: 'rgba(217,131,36,0.22)' },
  rank: { color: 'rgba(255,248,236,0.45)', fontSize: 12, fontWeight: '800', width: 20 },
  name: { color: '#FFF8EC', fontSize: 14, fontWeight: '600', flex: 1 },
  nameMe: { fontWeight: '900' },
  amount: { color: '#E3C08D', fontSize: 15, fontWeight: '900' },
  empty: {
    color: 'rgba(255,248,236,0.65)',
    fontSize: 13,
    lineHeight: 19,
    paddingVertical: 10,
  },
  ownerBlock: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,248,236,0.14)',
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchLabel: { color: '#FFF8EC', fontSize: 15, fontWeight: '800' },
  switchHint: { color: 'rgba(255,248,236,0.6)', fontSize: 11, marginTop: 2 },
  error: { color: '#FCA5A5', fontSize: 12, marginTop: 10 },
  notOwner: {
    color: 'rgba(255,248,236,0.5)',
    fontSize: 11,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,248,236,0.14)',
  },
  skinsBtn: {
    marginTop: 14,
    backgroundColor: 'rgba(165,180,252,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(165,180,252,0.45)',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  skinsBtnText: {
    color: '#C7D2FE',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
});
