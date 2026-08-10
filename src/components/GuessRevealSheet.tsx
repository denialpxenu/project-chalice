import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { revealVerdict } from '../game/guessFlow';
import type { GuessReveal } from '../net/vesselClient';
import { useT } from '../i18n';
import type { MessageKey } from '../i18n/catalogs/en-US';

/**
 * Completion reveal — the actual marble count, and what the guess earned.
 *
 * WHY THE REVEAL EXISTS AT ALL
 * ----------------------------
 * The required count is deliberately hidden until completion (guess_result()
 * refuses to disclose it earlier), and the target carries a per-vessel jitter so
 * it is not derivable from the level. That means completion is the ONLY moment
 * the number is knowable — without this screen the player never learns whether
 * they were close, and the mechanic has no feedback loop.
 *
 * WHY `awarded` IS PRINTED, NOT COMPUTED
 * -------------------------------------
 * The token figure comes straight from the server. Recomputing it from the bucket
 * distance risks the reveal disagreeing with the wallet balance the player can
 * see, which reads as tokens going missing.
 */

export type GuessRevealSheetProps = {
  visible: boolean;
  reveal: GuessReveal | null;
  /** Level that just completed, for the header. */
  level: number;
  onClose: () => void;
};

/** Headline copy by bucket distance. Index 0 is an exact hit. */
const HEADLINE: readonly MessageKey[] = [
  'guess.exact',
  'guess.soClose',
  'guess.notBad',
  'guess.aBitOff',
];
const HEADLINE_FAR: MessageKey = 'guess.wayOff';

export function GuessRevealSheet({
  visible,
  reveal,
  level,
  onClose,
}: GuessRevealSheetProps) {
  const t = useT();
  if (!visible || !reveal) return null;

  const v = revealVerdict(reveal);
  const headline =
    v.distance == null
      ? t('guess.revealed')
      : t(HEADLINE[v.distance] ?? HEADLINE_FAR);

  return (
    <View style={styles.backdrop} testID="guess-reveal">
      <View style={styles.sheet}>
        <Text style={styles.eyebrow}>LEVEL {level} COMPLETE</Text>
        <Text style={[styles.headline, v.exact && styles.headlineExact]}>
          {headline}
        </Text>

        <View style={styles.row}>
          <Text style={styles.label}>It took</Text>
          <Text style={styles.actual} testID="reveal-actual">
            {v.actual}
          </Text>
          <Text style={styles.label}>marbles</Text>
        </View>

        {/* Zero is stated explicitly rather than hidden: a silent 0 looks like a
            bug, whereas "no tokens this time" is understood. */}
        <Text style={styles.tokens} testID="reveal-tokens">
          {v.awarded > 0 ? `+${v.awarded} tokens` : t('guess.noTokens')}
        </Text>

        {v.distance != null && v.distance > 0 && (
          <Text style={styles.hint}>
            Your guess was {v.distance} {v.distance === 1 ? 'range' : 'ranges'} away.
          </Text>
        )}

        <TouchableOpacity
          style={styles.cta}
          onPress={onClose}
          testID="reveal-continue"
          accessibilityLabel={t('guess.continueA11y')}
        >
          <Text style={styles.ctaText}>NEXT GENERATION</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(8,14,26,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#101B2D',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(217,131,36,0.45)',
    padding: 24,
    alignItems: 'center',
  },
  eyebrow: {
    color: '#93A4BC',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 2,
  },
  headline: {
    color: '#E3C08D',
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: 3,
    marginTop: 8,
    marginBottom: 14,
  },
  headlineExact: { color: '#FBBF24' },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  label: { color: '#93A4BC', fontSize: 14 },
  actual: {
    color: '#FFF8EC',
    fontSize: 38,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  tokens: {
    color: '#D98324',
    fontSize: 16,
    fontWeight: '900',
    marginTop: 12,
  },
  hint: { color: '#7C8DA6', fontSize: 12, marginTop: 8, textAlign: 'center' },
  cta: {
    marginTop: 22,
    backgroundColor: '#D98324',
    borderRadius: 999,
    paddingHorizontal: 30,
    paddingVertical: 13,
  },
  ctaText: {
    color: '#1A1206',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 2,
  },
});
