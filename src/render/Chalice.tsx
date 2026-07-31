import React, { useMemo } from 'react';
import * as THREE from 'three';
import { useGlassMaterial } from './GlassMaterial';

type ChaliceProps = {
  radius: number;       // physics-aligned inner radius (matches cannon-es wall)
  height: number;
  position?: [number, number, number];
};

/**
 * Procedurally generated chalice mesh.
 *
 * MUST visually match the cylindrical physics wall in src/physics/world.ts.
 * Profile is near-vertical (5% inward taper at the base for a subtle cup
 * silhouette) so marbles resting against the physics wall don't appear
 * to clip through the visible mesh.
 *
 *   - Inner radius is `radius` (passed in already scaled to physRadius
 *     by store.ts volumeFromConfig).
 *   - Outer rim flares slightly outward for a finished lip.
 *   - Bottom curls slightly inward toward a stem-like base.
 */
export function Chalice({
  radius,
  height,
  position = [0, 0, 0],
}: ChaliceProps) {
  // Glass material with a runtime transmission-capability probe + fallback.
  // See GlassMaterial.tsx — transmission renders BLACK if the shader fails to
  // link under expo-gl, so it is gated behind an actual GL extension check.
  const glass = useGlassMaterial();
  const geometry = useMemo(() => {
    const points: THREE.Vector2[] = [];
    const segments = 24;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const y = t * height;
      // Slight inward curl at the very bottom (0 → 5%) so it looks like
      // a cup, not a tube. Above 15% height the wall is straight at `radius`.
      // The very top (last 5%) flares outward a touch for a finished rim.
      let r: number;
      if (t < 0.15) {
        // 0.95 → 1.0 over the bottom 15%
        r = radius * (0.95 + 0.05 * (t / 0.15));
      } else if (t > 0.95) {
        // 1.0 → 1.05 over the top 5% (decorative rim)
        r = radius * (1.0 + 0.05 * ((t - 0.95) / 0.05));
      } else {
        r = radius;
      }
      points.push(new THREE.Vector2(r, y));
    }
    return new THREE.LatheGeometry(points, 48);
  }, [radius, height]);

  return (
    <group position={position}>
      {/* renderOrder + the material's depthWrite:false keep the near wall from
          z-occluding the marbles inside the vessel. */}
      <mesh geometry={geometry} material={glass} renderOrder={2} castShadow={false} />
    </group>
  );
}
