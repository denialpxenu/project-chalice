import React, { useMemo } from 'react';
import * as THREE from 'three';

type ChaliceProps = {
  radius: number;
  height: number;
  position?: [number, number, number];
  color?: string;
};

/**
 * Procedurally generated chalice mesh.
 *
 * Built with LatheGeometry — a 2D profile rotated around the Y axis.
 * Profile follows the chalice's outer wall from base ring up to rim.
 *
 * Shape: gentle curve from a narrow base to a flared opening at `radius`.
 * Interior height = `height` units; cup sits on a short stem.
 */
export function Chalice({
  radius,
  height,
  position = [0, 0, 0],
  color = '#94A3B8',
}: ChaliceProps) {
  const geometry = useMemo(() => {
    const points: THREE.Vector2[] = [];
    const segments = 24;
    // Profile points (x = radius at that y, y = height up from cup base)
    // y goes from 0 (cup base) to height (rim)
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const y = t * height;
      // Quadratic flare — narrow at base, opens to full radius at rim
      const x = radius * (0.45 + 0.55 * t * t);
      points.push(new THREE.Vector2(x, y));
    }
    return new THREE.LatheGeometry(points, 48);
  }, [radius, height]);

  return (
    <group position={position}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial
          color={color}
          metalness={0.85}
          roughness={0.25}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}
