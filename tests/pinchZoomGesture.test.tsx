/** Scene touch integration: removing pinch must not break taps or Canvas orbit input. */
import React from 'react';
import { act, render } from '@testing-library/react-native';

jest.mock('react-native-gesture-handler', () => {
  const state: {
    pinchCount: number;
    onTapEnd?: (event: unknown, success: boolean) => void;
    tapConfig?: { maxDistance?: number; maxDuration?: number };
    gestures?: unknown[];
    native?: object;
  } = { pinchCount: 0 };
  state.native = {};
  return {
    Gesture: {
      Pinch: () => { state.pinchCount++; throw new Error('pinch must not be registered'); },
      Tap: () => ({
        runOnJS() { return this; },
        maxDistance(n: number) { state.tapConfig = { ...state.tapConfig, maxDistance: n }; return this; },
        maxDuration(n: number) { state.tapConfig = { ...state.tapConfig, maxDuration: n }; return this; },
        onEnd(fn: (event: unknown, success: boolean) => void) { state.onTapEnd = fn; return this; },
      }),
      Native: () => state.native,
      Simultaneous: (...gestures: unknown[]) => { state.gestures = gestures; return gestures; },
    },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    __sceneState: state,
  };
});

import { PinchZoomArea } from '../src/render/PinchZoomArea';
const state = (require('react-native-gesture-handler') as {
  __sceneState: {
    pinchCount: number;
    onTapEnd?: (event: unknown, success: boolean) => void;
    tapConfig?: { maxDistance?: number; maxDuration?: number };
    gestures?: unknown[];
    native?: object;
  };
}).__sceneState;

describe('scene gestures without pinch', () => {
  beforeEach(() => {
    state.pinchCount = 0;
    state.onTapEnd = undefined;
    state.tapConfig = undefined;
    state.gestures = undefined;
  });

  it('keeps the native Canvas touch stream and short tap, without registering pinch', () => {
    render(<PinchZoomArea onSceneTap={() => {}}><></></PinchZoomArea>);
    expect(state.pinchCount).toBe(0);
    expect(state.gestures).toHaveLength(2);
    expect(state.gestures).toContain(state.native);
    expect(state.tapConfig).toEqual({ maxDistance: 12, maxDuration: 250 });
  });

  it('drops only after a successful scene tap', () => {
    const onSceneTap = jest.fn();
    render(<PinchZoomArea onSceneTap={onSceneTap}><></></PinchZoomArea>);
    act(() => state.onTapEnd?.({}, false));
    expect(onSceneTap).not.toHaveBeenCalled();
    act(() => state.onTapEnd?.({}, true));
    expect(onSceneTap).toHaveBeenCalledTimes(1);
  });
});
