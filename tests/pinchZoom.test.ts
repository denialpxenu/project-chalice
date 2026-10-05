/**
 * Pinch-to-zoom maths and the guard rails that keep OrbitControls from crashing.
 *
 * The gesture itself cannot be driven in jest (gesture-handler recognisers run on
 * the native UI thread), so these tests cover the pure transform plus a source
 * assertion on the two OrbitControls flags that must never be enabled.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  clampZoom,
  zoomFromPinch,
  MIN_ZOOM,
  MAX_ZOOM,
} from '../src/render/PinchZoomArea';

describe('zoom clamping', () => {
  it('passes through values inside the range', () => {
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it('clamps to the bounds', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
  });
});

describe('pinch -> zoom transform', () => {
  it('pinching APART zooms IN (camera distance decreases)', () => {
    // zoom multiplies camera DISTANCE, so zooming in means a SMALLER number.
    // If this assertion ever flips, the gesture is inverted on device.
    const next = zoomFromPinch(1, 2);
    expect(next).toBeLessThan(1);
  });

  it('pinching TOGETHER zooms OUT (camera distance increases)', () => {
    const next = zoomFromPinch(1, 0.5);
    expect(next).toBeGreaterThan(1);
  });

  it('scale of exactly 1 is a no-op', () => {
    expect(zoomFromPinch(1.4, 1)).toBeCloseTo(1.4);
  });

  it('is anchored on the start value, so a pinch is repeatable not cumulative', () => {
    // Same gesture applied twice from the same anchor gives the same result.
    // Anchoring on the LIVE zoom instead would compound each update frame and
    // send the camera flying on a slow pinch.
    expect(zoomFromPinch(1, 1.5)).toBeCloseTo(zoomFromPinch(1, 1.5));
    expect(zoomFromPinch(2, 2)).toBeCloseTo(1);
  });

  it('respects the clamp at both extremes', () => {
    expect(zoomFromPinch(1, 100)).toBe(MIN_ZOOM);
    expect(zoomFromPinch(1, 0.001)).toBe(MAX_ZOOM);
  });

  it('survives a zero or non-finite scale without producing Infinity', () => {
    // gesture-handler can emit scale 0 on the first frame of a fast pinch;
    // dividing by it would send the camera to Infinity and blank the scene.
    expect(zoomFromPinch(1, 0)).toBe(clampZoom(1));
    expect(zoomFromPinch(1, Number.NaN)).toBe(clampZoom(1));
    expect(zoomFromPinch(1, Number.POSITIVE_INFINITY)).toBe(MIN_ZOOM);
    expect(Number.isFinite(zoomFromPinch(1, 0))).toBe(true);
  });

  it('never returns a non-finite value for any plausible scale', () => {
    for (const scale of [0, 0.0001, 0.5, 1, 2, 50, 1e6, -1, Number.NaN]) {
      const out = zoomFromPinch(1, scale);
      expect(Number.isFinite(out)).toBe(true);
      expect(out).toBeGreaterThanOrEqual(MIN_ZOOM);
      expect(out).toBeLessThanOrEqual(MAX_ZOOM);
    }
  });
});

describe('OrbitControls crash guards', () => {
  const scene = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'render', 'ChaliceScene.tsx'),
    'utf8',
  );

  it('keeps enableZoom AND enablePan false on OrbitControls', () => {
    /**
     * Both must stay false. three-stdlib's two-finger branch only returns early
     * when BOTH are disabled:
     *
     *   if (scope.enableZoom === false && scope.enablePan === false) return;
     *
     * Enabling either lets it reach getSecondPointerPosition(), which indexes
     * pointers[1] unguarded and throws under R3F-native's pointer bridge --
     * killing the scene. This only reproduces on device, so guard it here.
     */
    expect(scene).toMatch(/enableZoom=\{false\}/);
    expect(scene).toMatch(/enablePan=\{false\}/);
  });

  it('does not enable OrbitControls zoom anywhere', () => {
    expect(scene).not.toMatch(/enableZoom=\{true\}/);
    expect(scene).not.toMatch(/enablePan=\{true\}/);
  });
});

describe('gesture-handler wiring', () => {
  it('GestureHandlerRootView wraps the app root', () => {
    // Without this wrapper, Android gestures SILENTLY never fire -- no warning,
    // no error. Easy to misdiagnose as a broken gesture config.
    const layout = fs.readFileSync(
      path.join(__dirname, '..', 'app', '_layout.tsx'),
      'utf8',
    );
    expect(layout).toContain('GestureHandlerRootView');
    expect(layout).toMatch(/flex:\s*1/);
  });

  it('the pinch container is not collapsable', () => {
    // React Native collapses layout-only Views; a collapsed host view has no
    // native view for gesture-handler to attach to and the gesture never fires.
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'render', 'PinchZoomArea.tsx'),
      'utf8',
    );
    expect(src).toContain('collapsable={false}');
  });

  it('runs the zoom state update callbacks on JS, not as Reanimated worklets', () => {
    // Reanimated is installed in this app. GestureHandler therefore auto-workletizes
    // callbacks unless runOnJS(true) is explicit; the callbacks call React state.
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'render', 'PinchZoomArea.tsx'),
      'utf8',
    );
    expect(src).toMatch(/Gesture\.Pinch\(\)[\s\S]*?\.runOnJS\(true\)[\s\S]*?\.onStart\(handleStart\)[\s\S]*?\.onUpdate/);
  });

  it('lets the native Canvas touch handler run simultaneously with pinch recognition', () => {
    // GestureDetector otherwise owns the scene touch stream while it waits for
    // two pointers. The Canvas relies on native single-pointer events for orbit.
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'render', 'PinchZoomArea.tsx'),
      'utf8',
    );
    expect(src).toContain('const sceneTouches = Gesture.Native();');
    expect(src).toMatch(/const sceneGestures = Gesture\.Simultaneous\(pinch,\s*tap,\s*sceneTouches\);/);
  });

  it('recognizes scene taps without adding a competing Pan gesture', () => {
    // The drop tap must share the native Canvas stream so OrbitControls keeps
    // single-finger rotation; a Pan recognizer would compete with that stream.
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'render', 'PinchZoomArea.tsx'),
      'utf8',
    );
    expect(src).toMatch(/Gesture\.Tap\(\)[\s\S]*?\.onEnd/);
    expect(src).toMatch(/Gesture\.Simultaneous\(pinch,\s*tap,\s*sceneTouches\)/);
    expect(src).not.toMatch(/Gesture\.Pan\(\)/);
  });
});

describe('zoom bounds agree with the HUD rail', () => {
  it('app/index.tsx uses the shared constants rather than its own copies', () => {
    // Two sources of truth for MIN/MAX_ZOOM would let the rail and the pinch
    // gesture disagree about the limits.
    const idx = fs.readFileSync(
      path.join(__dirname, '..', 'app', 'index.tsx'),
      'utf8',
    );
    expect(idx).not.toMatch(/const\s+MIN_ZOOM\s*=/);
    expect(idx).not.toMatch(/const\s+MAX_ZOOM\s*=/);
    // The rail must go through the shared clamp rather than re-deriving bounds
    // with its own Math.min/Math.max, which is how the two would drift apart.
    expect(idx).toContain('clampZoom');
    expect(idx).not.toMatch(/Math\.max\(MIN_ZOOM/);
    expect(idx).not.toMatch(/Math\.min\(MAX_ZOOM/);
  });
});
