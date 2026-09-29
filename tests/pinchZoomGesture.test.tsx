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
    runOnJS?: boolean;
    simultaneousIncludesNative?: boolean;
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
  };
  return {
    Gesture: {
      Pinch: () => gesture,
      Native: () => nativeGesture,
      Simultaneous: (...gestures: unknown[]) => {
        state.simultaneousIncludesNative = gestures.includes(nativeGesture);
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
  };
};

function ZoomHarness() {
  const [zoom, setZoom] = useState(1.4);
  return (
    <>
      <Text testID="camera-zoom">{zoom}</Text>
      <PinchZoomArea zoom={zoom} onZoomChange={setZoom}>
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
  });

  it('keeps Canvas touch input active alongside pinch recognition', () => {
    render(<ZoomHarness />);
    expect(rngh.__pinchTestState.simultaneousIncludesNative).toBe(true);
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
