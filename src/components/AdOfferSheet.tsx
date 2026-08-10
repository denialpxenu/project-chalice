import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { AD_REWARD_TOKENS } from '../ads/adPolicy';
import { useT, tPlural } from '../i18n';

/**
 * Pre-level rewarded-ad offer.
 *
 * Shown on every other level (see src/ads/adOffer.ts for the cadence and the
 * reasons behind it). Two actions, both first-class buttons:
 *
 *   WATCH      — run the rewarded flow
 *   NO THANKS  — decline, and NOT be asked again on this level
 *
 * WHY DECLINE IS A LABELLED BUTTON, NOT A BACKDROP TAP
 * ---------------------------------------------------
 * The same reason SKIP is a button on the guess picker: a player who does not
 * want an ad must be able to reach the vessel in one obvious tap. A dismiss
 * gesture they have to discover reads as a forced ad, which is a one-star
 * review and, for a rewarded placement, a Play policy risk ("ads that cannot
 * be dismissed"). The decline button is rendered at the SAME visual weight
 * class as watch — not greyed out, not tiny — so it cannot be read as a dark
 * pattern.
 *
 * WHY THE COPY NEVER PROMISES A BALANCE
 * -------------------------------------
 * The reward lands via AdMob server-side verification, which is asynchronous
 * and can arrive after the ad closes (see src/ads/rewardedFlow.ts). So the
 * offer says "earn up to N" and the confirmation says the balance is being
 * updated, rather than stating a new total the server has not confirmed. A
 * number that then fails to appear is what "the app stole my tokens" support
 * tickets are made of.
 *
 * This component holds NO policy. It does not decide whether it should be on
 * screen, does not count views, and cannot credit anything.
 */

export type AdOfferSheetProps = {
  visible: boolean;
  /** The level the offer is being made before. */
  level: number;
  /**
   * Views the SERVER says are left today, when known.
   *
   * null means unknown (offline / quota RPC failed) and is rendered as no line
   * at all rather than as 0 — a false zero looks like the player has been
   * capped when they have not.
   */
  remainingToday: number | null;
  /** True while a view is in flight; both buttons lock. */
  busy: boolean;
  /**
   * A short human line describing the LAST outcome, or null.
   *
   * Owned by the caller because the outcome comes from the flow module, and
   * because it must survive this component unmounting when the sheet closes.
   */
  notice: string | null;
  onWatch: () => void;
  onDecline: () => void;
};

export const AdOfferSheet: React.FC<AdOfferSheetProps> = ({
  visible,
  level,
  remainingToday,
  busy,
  notice,
  onWatch,
  onDecline,
}) => {
  /**
   * Subscribes this component to the active locale, so a language change
   * re-renders it — which also makes the imperative `tPlural` below read the
   * new locale rather than a stale one.
   */
  const t = useT();
  if (!visible) return null;

  /**
   * Absolutely-positioned overlay rather than <Modal>.
   *
   * The scene is a GL Canvas; on Android a native Modal pushes a new window
   * over the surface, and expo-gl has lost its context on Modal dismiss in this
   * project before. The guess picker overlays the same way for the same reason.
   */
  return (
    <View style={styles.backdrop} testID="ad-offer-sheet">
      {/* No onPress on the backdrop: an accidental tap outside must not count
          as a decision either way. The player uses the buttons. */}
      <View style={styles.sheet}>
        <Text style={styles.eyebrow}>BEFORE LEVEL {Math.max(1, Math.floor(level))}</Text>
        <Text style={styles.title}>Watch an ad for tokens?</Text>
        <Text style={styles.body}>
          Earn up to {AD_REWARD_TOKENS} tokens for one short video. Tokens unlock
          skins and vessels. Entirely optional — the level plays the same either
          way.
        </Text>

        {typeof remainingToday === 'number' && remainingToday > 0 && (
          <Text style={styles.meta} testID="ad-offer-remaining">
            {tPlural('plural.adsLeft', remainingToday)}
          </Text>
        )}

        {notice && (
          <Text style={styles.notice} testID="ad-offer-notice">
            {notice}
          </Text>
        )}

        <View style={styles.actions}>
          {/* Decline FIRST in the layout order so it is never the button the
              player has to hunt for, and so a screen reader reaches it without
              traversing the monetised action. */}
          <TouchableOpacity
            style={[styles.btn, styles.declineBtn, busy && styles.btnDisabled]}
            onPress={onDecline}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t('ad.declineA11y')}
            testID="ad-offer-decline"
          >
            <Text style={styles.declineText}>NO THANKS</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btn, styles.watchBtn, busy && styles.btnDisabled]}
            onPress={onWatch}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Watch an ad to earn up to ${AD_REWARD_TOKENS} tokens`}
            testID="ad-offer-watch"
          >
            {busy ? (
              <ActivityIndicator color="#0B1220" testID="ad-offer-spinner" />
            ) : (
              <Text style={styles.watchText}>
                {t('ad.watch', { tokens: AD_REWARD_TOKENS })}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(4,8,16,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#0F172A',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.28)',
    padding: 22,
  },
  eyebrow: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  title: { color: '#F8FAFC', fontSize: 20, fontWeight: '900', marginBottom: 10 },
  body: { color: '#94A3B8', fontSize: 13, lineHeight: 19 },
  meta: {
    color: '#E3C08D',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 12,
    fontVariant: ['tabular-nums'],
  },
  notice: { color: '#FCA5A5', fontSize: 12, marginTop: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  btn: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtn: {
    backgroundColor: 'rgba(148,163,184,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.4)',
  },
  declineText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1,
  },
  watchBtn: { backgroundColor: '#22D3EE' },
  watchText: {
    color: '#0B1220',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1,
  },
  btnDisabled: { opacity: 0.55 },
});
