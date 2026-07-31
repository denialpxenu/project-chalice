import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';

/**
 * Splash screen — ported from Project Marbles' `!gameStarted` block so the two
 * apps share one template. Structure and style names are intentionally 1:1 with
 * project-marbles/app/index.tsx (splashRoot / splashTitle / splashSub /
 * startButton / startButtonText); only the palette differs.
 *
 * Palette is a desert daylight read: clear-sky blue backdrop, warm sand body
 * copy, amber call-to-action. Exposed as `Splash.PALETTE` so tests can assert
 * the hue relationships (sky blue-dominant, amber warm) rather than hardcoding
 * hex strings in two places.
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
  onStart: () => void;
};

export function Splash({ onStart }: SplashProps) {
  return (
    <View style={[styles.splashRoot, { backgroundColor: PALETTE.sky }]}>
      {/* Horizon band — sand rising from the bottom of the sky */}
      <View style={styles.horizon} pointerEvents="none" />

      <Text style={styles.splashTitle}>Marbles Generations</Text>
      <Text style={styles.splashSub}>Together We Fill The Glass.</Text>

      <TouchableOpacity style={styles.startButton} testID="start-button" onPress={onStart}>
        <Text style={styles.startButtonText}>BEGIN</Text>
      </TouchableOpacity>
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
    gap: 12,
  },
  startButtonText: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 16,
    letterSpacing: 1,
  },
});
