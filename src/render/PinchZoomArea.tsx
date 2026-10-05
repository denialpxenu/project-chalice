/**
 * Scene touch wrapper. The Canvas receives native touches for camera rotation,
 * while a short single-finger tap drops a marble. Zoom is controlled by the HUD
 * rail only; do not register a pinch recognizer over the Canvas.
 *
 * OrbitControls must keep BOTH enableZoom and enablePan disabled: its two-finger
 * path can index an unregistered second pointer under R3F-native and crash.
 */
import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

/** Shared zoom bounds for the HUD +/- rail. */
export const MIN_ZOOM = 0.55;
export const MAX_ZOOM = 2.2;
export const clampZoom = (z: number): number =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

type Props = {
  /** Called once for a recognized single-finger tap on the scene. */
  onSceneTap?: () => void;
  children: React.ReactNode;
};

export function PinchZoomArea({ onSceneTap, children }: Props) {
  const sceneTap = useCallback(() => onSceneTap?.(), [onSceneTap]);
  const tap = Gesture.Tap()
    .runOnJS(true)
    .maxDistance(12)
    .maxDuration(250)
    .onEnd((_event, success) => {
      if (success) sceneTap();
    });
  // Preserve the native Canvas touch stream for one-finger orbit rotation.
  const sceneTouches = Gesture.Native();
  const sceneGestures = Gesture.Simultaneous(tap, sceneTouches);

  return (
    <GestureDetector gesture={sceneGestures}>
      {/* Android requires a native host view for gesture-handler. */}
      <View style={StyleSheet.absoluteFill} collapsable={false}>
        {children}
      </View>
    </GestureDetector>
  );
}
