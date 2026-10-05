/**
 * Pinch-to-zoom overlay for the 3D scene.
 *
 * ============================================================================
 * WHY NOT JUST `enableZoom` ON OrbitControls
 * ============================================================================
 * three-stdlib's OrbitControls indexes `pointers[1]` unguarded:
 *
 *     function getSecondPointerPosition(event) {
 *       const pointer = event.pointerId === pointers[0].pointerId
 *         ? pointers[1] : pointers[0];      // <-- pointers[1] may be undefined
 *       return pointerPositions[pointer.pointerId];
 *     }
 *
 * Under R3F-native's synthetic PointerEvent bridge the second pointer's move can
 * arrive before its down is registered, so this throws
 * "Cannot read property 'pointerId' of undefined" and kills the scene. That is
 * why `enableZoom={false}` has been set since the scene was written.
 *
 * Crucially, OrbitControls' two-finger branch RETURNS EARLY when both
 * `enableZoom` and `enablePan` are false:
 *
 *     case THREE.TOUCH.DOLLY_PAN:
 *       if (scope.enableZoom === false && scope.enablePan === false) return;
 *
 * So while BOTH stay false, OrbitControls never reads `pointers[1]` and the crash
 * cannot occur. That is what makes it safe to recognise pinch ourselves in a
 * layer above the Canvas. DO NOT enable either flag to "simplify" this -- doing so
 * reintroduces a scene-killing crash that only reproduces on device.
 *
 * ============================================================================
 * TAP-TO-DROP AND CANVAS TOUCH COMPOSITION
 * ============================================================================
 * A successful short, low-movement tap anywhere on the scene drops one marble.
 * Pinch recognition takes precedence, and drags exceed the Tap movement limit, so
 * those gestures do not count as drops. Tap is composed with Gesture.Native,
 * preserving the native touch stream R3F needs for camera rotation.
 *
 * HUD controls are outside this wrapper and therefore never trigger a scene drop.
 * The existing HUD buttons remain independently interactive.
 */

import React, { useCallback, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

/**
 * Zoom multiplier bounds.
 * Exported so the HUD +/- rail and the pinch gesture cannot drift apart.
 */
export const MIN_ZOOM = 0.55;
export const MAX_ZOOM = 2.2;

export const clampZoom = (z: number): number =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Convert a pinch scale into the next zoom multiplier.
 *
 * `zoom` multiplies the auto-fit camera DISTANCE (see AutoFitCamera), so a larger
 * zoom value means the camera is FURTHER AWAY. Pinching apart (scale > 1) means
 * "zoom in", i.e. a SMALLER distance -- so the scale is DIVIDED in, not
 * multiplied. Getting this backwards inverts the gesture, which reads as the
 * camera fighting the user.
 *
 * Guards against a hostile or degenerate scale:
 *   - scale <= 0 or NaN has NO meaningful direction, so hold the current zoom.
 *   - +Infinity DOES have a direction (infinitely zoomed in) and must clamp to
 *     MIN_ZOOM rather than being treated as "no change". This is the same trap
 *     already hit once in applyJitter(): `Number.isFinite(x) ? clamp : hold`
 *     sends ±Infinity down the HOLD branch, silently ignoring a directional
 *     value. Only NaN is genuinely undirectional.
 * gesture-handler has been observed to emit scale 0 on the first frame of a fast
 * pinch, and dividing by it would otherwise send the camera to Infinity.
 */
export const zoomFromPinch = (zoomAtStart: number, scale: number): number => {
  if (Number.isNaN(scale) || scale <= 0) return clampZoom(zoomAtStart);
  // Division by +Infinity yields 0, which clampZoom lifts to MIN_ZOOM.
  return clampZoom(zoomAtStart / scale);
};

type Props = {
  /** Current zoom multiplier. */
  zoom: number;
  /** Receives the next zoom value, already clamped. */
  onZoomChange: (z: number) => void;
  /** Called once for a recognized single-finger tap on the scene. */
  onSceneTap?: () => void;
  children: React.ReactNode;
};

export function PinchZoomArea({ zoom, onZoomChange, onSceneTap, children }: Props) {
  /**
   * Zoom at the instant the pinch began.
   *
   * A ref, not state, and not read from the closure: gesture callbacks are
   * rebuilt on render, and reading `zoom` directly inside onUpdate would capture
   * a stale value part-way through a gesture -- the same closure-capture trap as
   * the RAF/physics loops in the store. Anchoring on the start value also makes
   * the gesture absolute rather than cumulative, so a pinch is repeatable instead
   * of drifting.
   */
  const zoomAtStart = useRef(zoom);

  const handleStart = useCallback(() => {
    zoomAtStart.current = zoom;
  }, [zoom]);

  // Reanimated is installed, so callbacks are automatically workletized unless
  // the gesture explicitly opts into JS execution. This handler updates React
  // state on every pinch frame and must run on the JS thread.
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onStart(handleStart)
    .onUpdate((e) => {
      onZoomChange(zoomFromPinch(zoomAtStart.current, e.scale));
    });
  // The HUD renders as siblings above this absolute-fill wrapper. Let those
  // controls receive their own taps rather than reporting them as scene taps.
  const sceneTap = useCallback(() => onSceneTap?.(), [onSceneTap]);
  const tap = Gesture.Tap()
    .runOnJS(true)
    .maxDistance(12)
    .maxDuration(250)
    // A two-finger pinch wins; single-finger taps proceed once Pinch fails.
    .requireExternalGestureToFail(pinch)
    .onEnd((_event, success) => {
      if (success) sceneTap();
    });
  const sceneTouches = Gesture.Native();
  const sceneGestures = Gesture.Simultaneous(pinch, tap, sceneTouches);

  return (
    <GestureDetector gesture={sceneGestures}>
      {/*
        collapsable={false} is REQUIRED on Android. React Native optimises away
        layout-only Views, and a collapsed host view has no native counterpart for
        gesture-handler to attach to -- the gesture then silently never fires.
      */}
      <View style={StyleSheet.absoluteFill} collapsable={false}>
        {children}
      </View>
    </GestureDetector>
  );
}
