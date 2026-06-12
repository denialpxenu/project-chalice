import React from 'react';
import { useFrame } from '@react-three/fiber/native';
import { useGameStore } from '../state/store';

/**
 * Drives the cannon-es world from R3F's useFrame.
 * Lives inside <Canvas> as a non-rendering component.
 *
 * dt is clamped so a long frame (e.g. JS thread hitch during user touch)
 * doesn't shove the simulation forward by 1 second in a single step.
 */
export function PhysicsDriver() {
  const step = useGameStore((s) => s.step);
  useFrame((_, dt) => {
    const clamped = Math.min(dt, 1 / 20); // 50ms ceiling
    step(clamped);
  });
  return null;
}
