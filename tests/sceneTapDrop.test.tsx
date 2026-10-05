/** Regression coverage for dropping directly from the game surface. */
import React from 'react';
import { act, render } from '@testing-library/react-native';

jest.mock('react-native-gesture-handler', () => {
  const state: {
    tapConfig?: { maxDistance?: number; maxDuration?: number };
    onTapEnd?: (event: unknown, success: boolean) => void;
    requiresPinchToFail?: boolean;
    pinchCreated?: boolean;
    gestures?: unknown[];
    nativeGesture?: object;
    tapGesture?: object;
  } = {};
  const makeGesture = (gestureState?: typeof state) => ({
    runOnJS() { return this; },
    maxDistance(value: number) { if (gestureState) gestureState.tapConfig = { ...gestureState.tapConfig, maxDistance: value }; return this; },
    maxDuration(value: number) { if (gestureState) gestureState.tapConfig = { ...gestureState.tapConfig, maxDuration: value }; return this; },
    requireExternalGestureToFail(gesture: unknown) { if (gestureState) gestureState.requiresPinchToFail = Boolean(gesture); return this; },
    onEnd(callback: (event: unknown, success: boolean) => void) { if (gestureState) gestureState.onTapEnd = callback; return this; },
    onStart() { return this; },
    onUpdate() { return this; },
  });
  state.nativeGesture = {};
  state.tapGesture = {};
  return {
    Gesture: {
      Pinch: () => { state.pinchCreated = true; return makeGesture(); },
      Tap: () => { const tap = makeGesture(state); state.tapGesture = tap; return tap; },
      Native: () => state.nativeGesture,
      Simultaneous: (...gestures: unknown[]) => { state.gestures = gestures; return gestures; },
    },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    __tapDropTestState: state,
  };
});

import { PinchZoomArea } from '../src/render/PinchZoomArea';

const rngh = require('react-native-gesture-handler') as {
  __tapDropTestState: {
    tapConfig?: { maxDistance?: number; maxDuration?: number };
    onTapEnd?: (event: unknown, success: boolean) => void;
    requiresPinchToFail?: boolean;
    pinchCreated?: boolean;
    gestures?: unknown[];
    nativeGesture?: object;
    tapGesture?: object;
  };
};

describe('scene tap to drop', () => {
  beforeEach(() => {
    rngh.__tapDropTestState.tapConfig = undefined;
    rngh.__tapDropTestState.onTapEnd = undefined;
    rngh.__tapDropTestState.gestures = undefined;
    rngh.__tapDropTestState.pinchCreated = false;
    rngh.__tapDropTestState.requiresPinchToFail = false;
  });

  it('drops on a recognized, single-finger tap and composes with native scene touches', () => {
    const onSceneTap = jest.fn();
    render(<PinchZoomArea onSceneTap={onSceneTap}><></></PinchZoomArea>);

    expect(rngh.__tapDropTestState.gestures).toContain(rngh.__tapDropTestState.nativeGesture);
    expect(rngh.__tapDropTestState.gestures).toHaveLength(2);
    expect(rngh.__tapDropTestState.tapConfig).toEqual({ maxDistance: 12, maxDuration: 250 });
    expect(rngh.__tapDropTestState.pinchCreated).toBe(false);
    expect(rngh.__tapDropTestState.requiresPinchToFail).toBe(false);
    expect(rngh.__tapDropTestState.onTapEnd).toBeDefined();
    act(() => rngh.__tapDropTestState.onTapEnd?.({}, true));
    expect(onSceneTap).toHaveBeenCalledTimes(1);
  });

  it('does not drop when the tap recognizer reports a canceled gesture', () => {
    const onSceneTap = jest.fn();
    render(<PinchZoomArea onSceneTap={onSceneTap}><></></PinchZoomArea>);
    act(() => rngh.__tapDropTestState.onTapEnd?.({}, false));
    expect(onSceneTap).not.toHaveBeenCalled();
  });
});

describe('game screen drop affordance', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'app', 'index.tsx'), 'utf8');

  it('wires a scene tap to the normal drop action and sound', () => {
    expect(source).toMatch(/<PinchZoomArea[\s\S]*?onSceneTap=\{\(\) => \{\s*playSound\('drop'\);\s*void dropMarble\(\);\s*\}\}/);
  });

  it('does not render or style the old drop button', () => {
    expect(source).not.toMatch(/styles\.spawnBtn|styles\.spawnBtnText|styles\.spawnSubLabel/);
    expect(source).not.toMatch(/testID=["']drop-button["']/);
  });
});
