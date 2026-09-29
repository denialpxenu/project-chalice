/**
 * FRAMING MATH GUARD
 * ------------------
 * The first auto-fit implementation fitted only the VERTICAL fov and badly
 * cropped the vessel on a portrait phone: at level 5 the height constraint
 * wanted 5.3 world units of distance but the width constraint needed 9.6,
 * because a 38 degree vertical fov at aspect 0.48 is only ~19 degrees wide.
 *
 * These tests pin the pure math (mirroring AutoFitCamera) so the width
 * constraint can never be dropped again.
 */
import * as fs from 'fs';
import * as path from 'path';
import { getLevelConfig } from '../src/game/leveling';
import { cameraPositionAtDistance } from '../src/render/cameraFraming';
import * as THREE from 'three';

const sceneSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'render', 'ChaliceScene.tsx'),
  'utf8',
);

const CAMERA_FOV = 38;
const FRAME_FILL_HEIGHT = 0.62;
const FRAME_FILL_WIDTH = 0.78;
const MIN_FIT_DISTANCE = 3.4;

/** Mirrors the distance calculation inside AutoFitCamera. */
function fitDistance(
  subjectHeight: number,
  subjectWidth: number,
  viewportW: number,
  viewportH: number
): number {
  const aspect = viewportW / viewportH;
  const vFov = (CAMERA_FOV * Math.PI) / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  const dH = subjectHeight / FRAME_FILL_HEIGHT / (2 * Math.tan(vFov / 2));
  const dW = subjectWidth / FRAME_FILL_WIDTH / (2 * Math.tan(hFov / 2));
  return Math.max(MIN_FIT_DISTANCE, dH, dW);
}

/** Half-extents visible at a given distance, for verifying nothing is cropped. */
function visibleExtents(distance: number, viewportW: number, viewportH: number) {
  const aspect = viewportW / viewportH;
  const vFov = (CAMERA_FOV * Math.PI) / 180;
  const halfH = Math.tan(vFov / 2) * distance;
  return { halfHeight: halfH, halfWidth: halfH * aspect };
}

// Pixel 9 Pro portrait, approximately.
const VW = 1080;
const VH = 2244;

const subjectFor = (level: number) => {
  const cfg = getLevelConfig(level);
  const chaliceY = 0.68;
  return {
    height: chaliceY + cfg.height,
    width: 2 * Math.max(0.95, cfg.radius),
  };
};

describe('camera auto-fit', () => {
  const levels = [1, 2, 5, 6, 7, 10, 15, 20];

  it('is width-constrained in portrait (the bug that cropped the vessel)', () => {
    const { height, width } = subjectFor(5);
    const vFov = (CAMERA_FOV * Math.PI) / 180;
    const dH = height / FRAME_FILL_HEIGHT / (2 * Math.tan(vFov / 2));
    const d = fitDistance(height, width, VW, VH);
    // The chosen distance must exceed the height-only distance, i.e. width won.
    expect(d).toBeGreaterThan(dH);
  });

  it.each(levels)('fits the whole subject at level %i without cropping', (level) => {
    const { height, width } = subjectFor(level);
    const d = fitDistance(height, width, VW, VH);
    const { halfWidth, halfHeight } = visibleExtents(d, VW, VH);
    expect(halfWidth * 2).toBeGreaterThan(width);
    expect(halfHeight * 2).toBeGreaterThan(height);
  });

  it.each(levels)('keeps the subject reasonably large at level %i', (level) => {
    const { height, width } = subjectFor(level);
    const d = fitDistance(height, width, VW, VH);
    const { halfWidth } = visibleExtents(d, VW, VH);
    // Subject occupies a meaningful share of frame width — not a distant speck.
    expect(width / (halfWidth * 2)).toBeGreaterThan(0.45);
  });

  it('pushes the camera back as levels grow', () => {
    const d = (level: number) => {
      const s = subjectFor(level);
      return fitDistance(s.height, s.width, VW, VH);
    };
    expect(d(10)).toBeGreaterThan(d(5));
    expect(d(20)).toBeGreaterThan(d(10));
  });

  it('respects the near-plane floor on small subjects', () => {
    expect(fitDistance(0.2, 0.2, VW, VH)).toBe(MIN_FIT_DISTANCE);
  });

  it('keeps the current view direction when changing camera distance', () => {
    const target = new THREE.Vector3(0, 2, 0);
    const current = new THREE.Vector3(4, 5, 6); // user-rotated angle
    const next = cameraPositionAtDistance(current, target, 12);
    const beforeDirection = current.clone().sub(target).normalize();
    const afterDirection = next.clone().sub(target).normalize();

    expect(afterDirection.distanceTo(beforeDirection)).toBeLessThan(1e-10);
    expect(next.distanceTo(target)).toBeCloseTo(12);
  });

  it('uses the live OrbitControls ref to preserve the dragged camera angle on zoom', () => {
    expect(sceneSource).toContain('controlsRef={controlsRef}');
    expect(sceneSource).toContain('controlsRef.current');
    expect(sceneSource).toContain('cameraPositionAtDistance(camera.position, currentTarget, distance)');
    expect(sceneSource).toContain('<OrbitControls');
  });

  it('only applies the default camera angle during initialization', () => {
    expect(sceneSource).toMatch(/if \(!hasInitialized\.current\)[\s\S]*?initialDirection/);
    expect(sceneSource).toContain('cameraPositionAtDistance(camera.position, currentTarget, distance)');
  });


  it('needs less distance in landscape than portrait', () => {
    const { height, width } = subjectFor(7);
    expect(fitDistance(height, width, VH, VW)).toBeLessThan(
      fitDistance(height, width, VW, VH)
    );
  });
});
