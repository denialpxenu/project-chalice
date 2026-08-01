import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { submitGuess, type GuessOptions } from '../net/vesselClient';
import { formatBucketLabel, GUESS_WINDOW_CLOSED } from '../game/guessFlow';
import { MAX_REWARD } from '../game/guessing';

/**
 * Pre-level guess picker.
 *
 * The player picks the bucket they think contains the number of marbles needed
 * to fill the upcoming vessel. Accuracy pays tokens (see docs/BACKLOG.md B2).
 *
 * WHY SKIP IS A FIRST-CLASS ACTION
 * --------------------------------
 * Guessing is optional. A mandatory modal before every level is uninstall-grade
 * friction, and the player who just wants to drop marbles must be able to get to
 * the vessel in one tap. Skip is therefore a visible button, not a dismiss
 * gesture the player has to discover.
 *
 * WHY THE SHEET CLOSES ON A REJECTED SUBMIT
 * -----------------------------------------
 * A guess is IMMUTABLE server-side. If submit is refused, it is because a guess
 * already exists or marbles have already been dropped — neither of which the
 * player can act on. Keeping the picker open with an error would invite retries
 * that can never succeed, so the sheet reports what happened and closes.
 *
 * WHY NO BUCKET IS VISUALLY RECOMMENDED
 * -------------------------------------
 * The ladder is deliberately tuned so no single position is right more than 60%
 * of the time. Highlighting a "likely" option would hand back the edge that
 * tuning removed.
 */

export type GuessPickerProps = {
  visible: boolean;
  options: GuessOptions | null;
  worldId: number | null;
  /** Called after a guess lands, or when the player skips. */
  onClose: () => void;
  /** Called with the chosen bucket once the SERVER accepts it. */
  onGuessed?: (bucketIndex: number) => void;
};

export function GuessPicker({
  visible,
  options,
  worldId,
  onClose,
  onGuessed,
}: GuessPickerProps) {
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const choose = useCallback(
    async (index: number) => {
      if (busy) return;
      setBusy(true);
      setSelected(index);
      setError(null);
      const ok = await submitGuess(index, worldId);
      setBusy(false);
      if (ok) {
        onGuessed?.(index);
        onClose();
        return;
      }
      /**
       * Report and close rather than allowing a retry. The only reasons the
       * server refuses are unrecoverable from here (guess exists; window shut).
       */
      setError(GUESS_WINDOW_CLOSED);
      setSelected(null);
    },
    [busy, worldId, onClose, onGuessed],
  );

  if (!visible || !options) return null;

  return (
    <View style={styles.backdrop} testID="guess-picker">
      <View style={styles.sheet}>
        <Text style={styles.eyebrow}>LEVEL {options.level}</Text>
        <Text style={styles.title}>How many marbles will it take?</Text>
        <Text style={styles.sub}>
          Guess the range. Closest guess earns up to {MAX_REWARD} tokens — the
          reveal comes when the vessel fills.
        </Text>

        {error && (
          <Text style={styles.error} testID="guess-error">
            {error}
          </Text>
        )}

        <View style={styles.grid}>
          {options.buckets.map((b) => {
            const isSel = selected === b.index;
            return (
              <TouchableOpacity
                key={b.index}
                style={[styles.bucket, isSel && styles.bucketSelected]}
                onPress={() => void choose(b.index)}
                disabled={busy}
                testID={`bucket-${b.index}`}
                accessibilityLabel={`Guess ${formatBucketLabel(b)} marbles`}
              >
                <Text style={[styles.bucketText, isSel && styles.bucketTextSel]}>
                  {formatBucketLabel(b)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {busy && <ActivityIndicator color="#D98324" style={styles.spinner} />}

        <TouchableOpacity
          style={styles.skip}
          onPress={onClose}
          disabled={busy}
          testID="guess-skip"
          accessibilityLabel="Skip guessing and start the level"
        >
          <Text style={styles.skipText}>SKIP · JUST PLAY</Text>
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
    backgroundColor: 'rgba(8,14,26,0.86)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#101B2D',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(217,131,36,0.45)',
    padding: 20,
  },
  eyebrow: {
    color: '#D98324',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 2,
    marginBottom: 6,
  },
  title: { color: '#FFF8EC', fontSize: 20, fontWeight: '900', marginBottom: 6 },
  sub: { color: '#93A4BC', fontSize: 13, lineHeight: 18, marginBottom: 14 },
  error: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 10,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bucket: {
    flexGrow: 1,
    minWidth: '30%',
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(227,192,141,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(227,192,141,0.35)',
    alignItems: 'center',
  },
  bucketSelected: {
    backgroundColor: '#D98324',
    borderColor: '#FFF8EC',
  },
  bucketText: {
    color: '#E3C08D',
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  bucketTextSel: { color: '#1A1206' },
  spinner: { marginTop: 12 },
  skip: { marginTop: 16, alignItems: 'center', paddingVertical: 10 },
  skipText: {
    color: '#7C8DA6',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
});
