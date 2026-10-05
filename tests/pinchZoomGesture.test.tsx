/**
 * Exercises the real PinchZoomArea lifecycle with a deterministic gesture-handler
 * adapter. Native recognition is verified on device; this protects the contract
 * between RNGH callback execution and React's camera-zoom state.
 */
import React, { useState } from 'react';
import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

jest.mock('react-native-gesture-handler', () => {
  const state: {
    onStart?: () => void;
    onUpdate?: (event: { scale: number }) => void;
    onEnd?: (event: unknown, success: boolean) => void;
    runOnJS?: boolean;
    simultaneousIncludesNative?: boolean;
    simultaneousCount?: number;
    tapConfig?: { maxDistance?: number; maxDuration?: number; minPointers?: number };
  } = {};
  const nativeGesture = {};
  const gesture = {
    runOnJS(value: boolean) {
      state.runOnJS = value;
      return this;
    },
    onStart(callback: () => void) {
      state.onStart = callback;
      return this;
    },
    onUpdate(callback: (event: { scale: number }) => void) {
      state.onUpdate = callback;
      return this;
    },
    maxDistance(value: number) { state.tapConfig = { ...state.tapConfig, maxDistance: value }; return this; },
    maxDuration(value: number) { state.tapConfig = { ...state.tapConfig, maxDuration: value }; return this; },
    minPointers(value: number) { state.tapConfig = { ...state.tapConfig, minPointers: value }; return this; },
    requireExternalGestureToFail() { return this; },
    onEnd(callback: (event: unknown, success: boolean) => void) { state.onEnd = callback; return this; },
  };
  return {
    Gesture: {
      Pinch: () => gesture,
      Tap: () => gesture,
      Native: () => nativeGesture,
      Simultaneous: (...gestures: unknown[]) => {
        state.simultaneousIncludesNative = gestures.includes(nativeGesture);
        state.simultaneousCount = gestures.length;
        return gestures;
      },
    },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    __pinchTestState: state,
  };
});

import { PinchZoomArea } from '../src/render/PinchZoomArea';

const rngh = require('react-native-gesture-handler') as {
  __pinchTestState: {
    onStart?: () => void;
    onUpdate?: (event: { scale: number }) => void;
    runOnJS?: boolean;
    simultaneousIncludesNative?: boolean;
    simultaneousCount?: number;
    onEnd?: (event: unknown, success: boolean) => void;
    tapConfig?: { maxDistance?: number; maxDuration?: number; minPointers?: number };
  };
};

function ZoomHarness() {
  const [zoom, setZoom] = useState(1.4);
  return (
    <>
      <Text testID="camera-zoom">{zoom}</Text>
      <PinchZoomArea zoom={zoom} onZoomChange={setZoom} onSceneTap={() => {}}>
        <></>
      </PinchZoomArea>
    </>
  );
}

describe('PinchZoomArea callback execution', () => {
  beforeEach(() => {
    rngh.__pinchTestState.onStart = undefined;
    rngh.__pinchTestState.onUpdate = undefined;
    rngh.__pinchTestState.runOnJS = undefined;
    rngh.__pinchTestState.simultaneousIncludesNative = undefined;
    rngh.__pinchTestState.simultaneousCount = undefined;
    rngh.__pinchTestState.tapConfig = undefined;
    rngh.__pinchTestState.onEnd = undefined;
  });

  it('keeps Canvas touch input active alongside pinch and tap recognition', () => {
    render(<ZoomHarness />);
    expect(rngh.__pinchTestState.simultaneousIncludesNative).toBe(true);
    expect(rngh.__pinchTestState.simultaneousCount).toBe(3);
    expect(rngh.__pinchTestState.tapConfig).toEqual({ maxDistance: 12, maxDuration: 250 });
  });

  it('drops only after a successful scene tap', () => {
    const onSceneTap = jest.fn();
    render(<PinchZoomArea zoom={1} onZoomChange={jest.fn()} onSceneTap={onSceneTap}><></></PinchZoomArea>);
    act(() => rngh.__pinchTestState.onEnd?.({}, false));
    expect(onSceneTap).not.toHaveBeenCalled();
    act(() => rngh.__pinchTestState.onEnd?.({}, true));
    expect(onSceneTap).toHaveBeenCalledTimes(1);
  });

  it('dispatches pinch updates to React state on the JS thread', () => {
    const screen = render(<ZoomHarness />);
    expect(screen.getByTestId('camera-zoom').props.children).toBe(1.4);
    expect(rngh.__pinchTestState.runOnJS).toBe(true);

    act(() => {
      rngh.__pinchTestState.onStart?.();
      rngh.__pinchTestState.onUpdate?.({ scale: 2 });
    });

    expect(screen.getByTestId('camera-zoom').props.children).toBe(0.7);
  });
});
