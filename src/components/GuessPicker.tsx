import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { submitGuess, type GuessOptions } from '../net/vesselClient';
import {
  formatBucketLabel,
  GUESS_WINDOW_CLOSED,
  GUESS_REFUSAL_DISMISS_MS,
} from '../game/guessFlow';
import { MAX_REWARD } from '../game/guessing';
import { useT } from '../i18n';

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
 * WHY THE SHEET CLOSES ITSELF ON A REJECTED SUBMIT
 * ------------------------------------------------
 * A guess is IMMUTABLE server-side. If submit is refused, it is because a guess
 * already exists or marbles have already been dropped — neither of which the
 * player can act on. Keeping the picker open with an error would invite retries
 * that can never succeed.
 *
 * This used to show the error and then STOP, with nothing dismissing the sheet:
 * the refusal path never called `onClose`. In co-op that is easy to hit, because
 * the ladder is fetched when the vessel is empty and another player can fill it
 * while the modal is on screen. The player was left stranded behind a modal
 * describing a situation they did not cause, and had to hunt for SKIP to get
 * out. So the sheet now explains itself and withdraws on a timer.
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
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  /**
   * Held in a ref so the auto-dismiss timer can be cancelled on unmount.
   *
   * Without the cleanup, a sheet unmounted during the dismiss window (the level
   * advances, or the player taps SKIP first) fires `onClose` afterwards against
   * an unmounted tree — and in this app `onClose` records a per-level dismissal,
   * so a stray call would silently opt the player out of guessing on whatever
   * level is on screen by then.
   */
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Latest onClose, so the timer never fires a stale closure. */
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(
    () => () => {
      if (dismissTimer.current) clearTimeout(dismissTimer.current);
    },
    [],
  );

  /**
   * Reset when the sheet is re-shown for a new level.
   *
   * A stale `error` would otherwise render immediately on the next level's
   * picker, telling the player guessing was closed when it is in fact open.
   */
  useEffect(() => {
    if (!visible) return;
    setError(null);
    setSelected(null);
    setBusy(false);
    if (dismissTimer.current) {
      clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
    }
  }, [visible, options?.level]);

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
       * Explain, then WITHDRAW. The refusal is unrecoverable from here (the
       * guess is immutable and the window is shut), so a retry can never
       * succeed and leaving the sheet up blocks the vessel behind a modal the
       * player cannot resolve. SKIP still works during the delay for anyone who
       * does not want to wait.
       */
      setError(GUESS_WINDOW_CLOSED);
      setSelected(null);
      if (dismissTimer.current) clearTimeout(dismissTimer.current);
      dismissTimer.current = setTimeout(() => {
        dismissTimer.current = null;
        onCloseRef.current();
      }, GUESS_REFUSAL_DISMISS_MS);
    },
    [busy, worldId, onClose, onGuessed],
  );

  if (!visible || !options) return null;

  return (
    <View style={styles.backdrop} testID="guess-picker">
      <View style={styles.sheet}>
        <Text style={styles.eyebrow}>{t('hud.level', { level: options.level })}</Text>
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
          accessibilityLabel={t('guess.skipA11y')}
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
