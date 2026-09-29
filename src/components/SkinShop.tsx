/**
 * SKIN SHOP — catalogue, purchase, and per-vessel selection in one sheet.
 *
 * Opened from the vessel roster (owner section). Absolutely-positioned overlay,
 * NOT <Modal> — a native Modal over the GL canvas has cost this project its GL
 * context before (see AdOfferSheet's header note).
 *
 * MONEY RULES (docs/PRODUCT_DECISIONS.md §4, migration 0009):
 *   - Price shown is the SERVER's price from skin_catalogue(); this component
 *     never sends a price anywhere.
 *   - Balance shown is the server balance; a purchase re-renders from the RPC's
 *     returned balance, never from local arithmetic.
 *   - "Owned" means an entitlement row exists — including for free skins, which
 *     are claimed (claim_free_skin) on first select so owned has ONE meaning.
 *
 * OWNERSHIP VS SELECTION
 * ----------------------
 * Buying is per-PLAYER (entitlement). Wearing is per-VESSEL (world columns) and
 * needs the owner token. A non-owner can buy and own a skin here, but only the
 * vessel owner can change what visitors see; the select buttons explain rather
 * than disappear, because a silent no-op reads as broken.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useSkinStore } from '../skins/skinStore';
import { skinKeysForSurface, type SkinSurface } from '../skins/skinDefs';
import {
  purchaseSkin,
  claimFreeSkin,
  selectWorldSkin,
  type CatalogueEntry,
} from '../net/skinsClient';
import { fetchTokenBalance } from '../net/vesselClient';
import { useT, tPlural } from '../i18n';
import type { MessageKey } from '../i18n/catalogs/en-US';

const SURFACES: Array<{ key: SkinSurface; labelKey: MessageKey }> = [
  { key: 'marble', labelKey: 'skins.cat.marbles' },
  { key: 'glass', labelKey: 'skins.cat.glass' },
  { key: 'pedestal', labelKey: 'skins.cat.pedestal' },
  { key: 'desert', labelKey: 'skins.cat.desert' },
];

/** Translate first-party names only; UGC server names are player-authored. */
export const skinDisplayName = (key: string, serverName: string, translate: (key: MessageKey) => string): string =>
  SURFACES.some(({ key: surface }) => skinKeysForSurface(surface).includes(key))
    ? translate(`skins.name.${key}` as MessageKey)
    : serverName;

export type SkinShopProps = {
  visible: boolean;
  onClose: () => void;
  worldId: number | null;
  /** Owner token when this device owns the vessel; null otherwise. */
  ownerToken: string | null;
};

export function SkinShop({ visible, onClose, worldId, ownerToken }: SkinShopProps) {
  const t = useT();
  const catalogue = useSkinStore((s) => s.catalogue);
  const selection = useSkinStore((s) => s.selection);
  const refreshCatalogue = useSkinStore((s) => s.refreshCatalogue);
  const applySelection = useSkinStore((s) => s.applySelection);

  const [balance, setBalance] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setNotice(null);
    void refreshCatalogue();
    // null stays null — "unknown" renders as no number, never as 0.
    void fetchTokenBalance().then(setBalance);
  }, [visible, refreshCatalogue]);

  const onBuy = useCallback(
    async (entry: CatalogueEntry) => {
      setBusyId(entry.id);
      setNotice(null);
      const r = await purchaseSkin(entry.id);
      if (r.ok) {
        setBalance(r.balance);
        setNotice(t('skins.unlocked', { name: skinDisplayName(entry.key, entry.name, t) }));
        await refreshCatalogue();
      } else if (r.reason === 'insufficient') {
        setNotice(
          r.balance != null
            ? t('skins.err.insufficientBalance', { price: entry.price, balance: r.balance })
            : t('skins.err.insufficient', { price: entry.price }),
        );
        if (r.balance != null) setBalance(r.balance);
      } else if (r.reason === 'already_owned') {
        setNotice(t('skins.err.alreadyOwned'));
        await refreshCatalogue();
      } else if (r.reason === 'offline') {
        setNotice(t('skins.err.offline'));
      } else {
        setNotice(t('skins.err.purchase'));
      }
      setBusyId(null);
    },
    [refreshCatalogue, t],
  );

  const onWear = useCallback(
    async (entry: CatalogueEntry) => {
      if (worldId == null || ownerToken == null) {
        setNotice(t('skins.err.ownerOnly'));
        return;
      }
      setBusyId(entry.id);
      setNotice(null);
      // Free skins are claimed on first wear so "owned" keeps one meaning.
      if (!entry.owned && entry.price === 0) {
        await claimFreeSkin(entry.id);
      }
      const r = await selectWorldSkin({
        worldId,
        ownerToken,
        surface: entry.surface,
        skinKey: entry.key,
      });
      if (r.ok) {
        applySelection(entry.surface as SkinSurface, entry.key);
        setNotice(t('skins.nowWorn', { name: skinDisplayName(entry.key, entry.name, t) }));
        await refreshCatalogue();
      } else if (r.reason === 'not_owned') {
        setNotice(t('skins.err.buyFirst'));
      } else if (r.reason === 'not_owner') {
        setNotice(t('skins.err.ownerOnly'));
      } else {
        setNotice(t('skins.err.apply'));
      }
      setBusyId(null);
    },
    [worldId, ownerToken, applySelection, refreshCatalogue, t],
  );

  if (!visible) return null;

  const bySurface = (surface: SkinSurface): CatalogueEntry[] => {
    const rows = (catalogue ?? []).filter((c) => c.surface === surface);
    // Server orders by price; re-order to match the render module's row order
    // (default first) so the shop and the scene agree about what "first" means.
    const order = skinKeysForSurface(surface);
    return rows
      .slice()
      .sort((a, b) => {
        const ia = order.indexOf(a.key);
        const ib = order.indexOf(b.key);
        // UGC keys are not in the local order; keep them after first-party.
        return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib);
      });
  };

  return (
    <View style={styles.backdrop} pointerEvents="box-none">
      <View style={styles.sheet}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{t('skins.title')}</Text>
          <Text style={styles.balance}>
            {balance != null ? tPlural('plural.tokens', balance) : ' '}
          </Text>
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('skins.closeA11y')}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Text style={styles.close}>✕</Text>
          </TouchableOpacity>
        </View>

        {notice != null && <Text style={styles.notice}>{notice}</Text>}

        {catalogue === null ? (
          <ActivityIndicator style={styles.spinner} color="#A5B4FC" />
        ) : (
          <ScrollView style={styles.list}>
            {SURFACES.map(({ key, labelKey }) => (
              <View key={key}>
                <Text style={styles.surfaceHeader}>{t(labelKey)}</Text>
                {bySurface(key).map((entry) => {
                  const worn = selection[key] === entry.key;
                  const busy = busyId === entry.id;
                  return (
                    <View key={entry.id} style={styles.row}>
                      <View style={styles.rowText}>
                        <Text style={styles.name}>{skinDisplayName(entry.key, entry.name, t)}</Text>
                        <Text style={styles.price}>
                          {entry.owned
                            ? worn
                              ? t('skins.onYourVessel')
                              : t('skins.owned')
                            : entry.price === 0
                              ? t('skins.free')
                              : tPlural('plural.tokens', entry.price)}
                        </Text>
                      </View>
                      {!entry.owned && entry.price > 0 ? (
                        <TouchableOpacity
                          style={[styles.btn, busy && styles.btnDisabled]}
                          disabled={busy}
                          onPress={() => void onBuy(entry)}
                          accessibilityRole="button"
                          accessibilityLabel={t('skins.buyA11y', { name: skinDisplayName(entry.key, entry.name, t) })}
                        >
                          {busy ? (
                            <ActivityIndicator color="#111827" size="small" />
                          ) : (
                            <Text style={styles.btnText}>{t('skins.buy')}</Text>
                          )}
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[
                            styles.btn,
                            worn && styles.btnWorn,
                            busy && styles.btnDisabled,
                          ]}
                          disabled={busy || worn}
                          onPress={() => void onWear(entry)}
                          accessibilityRole="button"
                          accessibilityLabel={t('skins.wearA11y', { name: skinDisplayName(entry.key, entry.name, t) })}
                        >
                          {busy ? (
                            <ActivityIndicator color="#111827" size="small" />
                          ) : (
                            <Text style={styles.btnText}>
                              {worn ? t('skins.worn') : t('skins.wear')}
                            </Text>
                          )}
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>
            ))}
            {ownerToken == null && (
              <Text style={styles.footnote}>
                {t('skins.nonOwnerHint')}
              </Text>
            )}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 40,
  },
  sheet: {
    backgroundColor: 'rgba(15,23,42,0.97)',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 28,
    maxHeight: '72%',
    borderWidth: 1,
    borderColor: 'rgba(99,102,241,0.35)',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  title: { color: '#E0E7FF', fontSize: 15, fontWeight: '800', letterSpacing: 1.5 },
  balance: { color: '#A5B4FC', fontSize: 12, flex: 1, textAlign: 'right', marginRight: 14 },
  close: { color: '#94A3B8', fontSize: 18, fontWeight: '700' },
  notice: { color: '#FBBF24', fontSize: 12, marginTop: 8 },
  spinner: { marginVertical: 24 },
  list: { marginTop: 6 },
  surfaceHeader: {
    color: '#818CF8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 14,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148,163,184,0.15)',
  },
  rowText: { flex: 1 },
  name: { color: '#F1F5F9', fontSize: 14, fontWeight: '600' },
  price: { color: '#94A3B8', fontSize: 11, marginTop: 1 },
  btn: {
    backgroundColor: '#A5B4FC',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minWidth: 74,
    alignItems: 'center',
  },
  btnWorn: { backgroundColor: '#334155' },
  btnDisabled: { opacity: 0.55 },
  btnText: { color: '#111827', fontSize: 12, fontWeight: '800', letterSpacing: 0.8 },
  footnote: { color: '#64748B', fontSize: 11, marginTop: 16, textAlign: 'center' },
});
