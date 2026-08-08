import React, { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber/native';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { useGameStore } from '../state/store';
import { useSettingsStore } from '../state/settingsStore';
import { useSkinStore } from '../skins/skinStore';
import { marbleSkin } from '../skins/skinDefs';
import { getQualityProfile } from './quality';

type MarbleSwarmProps = {
  bodies: CANNON.Body[];
};

/**
 * Renders all marble bodies using a single InstancedMesh for performance.
 * Each frame we read the cannon body positions/quaternions and copy them
 * into the instance matrix buffer.
 *
 * Why instanced: 500+ marbles as individual <mesh> nodes drops below 30 fps
 * on mid-range Android. One InstancedMesh keeps it at 60.
 */
export function MarbleSwarm({ bodies }: MarbleSwarmProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  // Per-level radius — marbles shrink after the inflection level so each one is
  // a proportionally smaller share of the vessel. Keying the geometry on it
  // forces a rebuild when the level changes.
  const marbleRadius = useGameStore((s) => s.marbleRadius);
  const quality = useSettingsStore((s) => s.quality);
  const profile = getQualityProfile(quality);
  /**
   * Skin pack for this world's marbles. Subscribing to only the key keeps this
   * component off the skin store's other churn; the pack itself is resolved via
   * marbleSkin(), which fails soft to the default for unknown/stale keys.
   */
  const marbleKey = useSkinStore((s) => s.selection.marble);
  const skin = marbleSkin(marbleKey);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  // Allocate a big upper bound; we'll only set the first `bodies.length` slots.
  const CAPACITY = 2000;

  // Per-instance color buffer (one color per marble, picked at index time).
  // Keyed on the palette so a skin change refills the buffer.
  const colorAttr = useMemo(() => {
    const arr = new Float32Array(CAPACITY * 3);
    for (let i = 0; i < CAPACITY; i++) {
      const c = new THREE.Color(skin.palette[i % skin.palette.length]);
      arr[i * 3 + 0] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    return new THREE.InstancedBufferAttribute(arr, 3);
  }, [skin.palette]);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const n = Math.min(bodies.length, CAPACITY);
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      dummy.position.set(b.position.x, b.position.y, b.position.z);
      dummy.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, CAPACITY]}
      castShadow={profile.shadows}
      receiveShadow={profile.shadows}
      frustumCulled={false}
    >
      {/* Geometry is keyed on BOTH radius and segment count so switching the
          graphics tier actually rebuilds the buffer rather than keeping the old
          high-poly one alive — otherwise the toggle would change nothing. */}
      <sphereGeometry
        key={`${marbleRadius}:${profile.marbleSegments}`}
        args={[marbleRadius, profile.marbleSegments, profile.marbleSegments]}
      >
        <instancedBufferAttribute attach="attributes-color" args={[colorAttr.array, 3]} />
      </sphereGeometry>
      <meshStandardMaterial
        vertexColors
        // Skin surface params. The low quality tier damps metalness the same
        // proportion the old constants did (0.25/0.4), because without shadows
        // a fully metallic surface reads as flat grey under the desert light.
        metalness={profile.shadows ? skin.metalness : skin.metalness * 0.625}
        roughness={skin.roughness}
        flatShading={!profile.shadows && profile.marbleSegments <= 8}
      />
    </instancedMesh>
  );
}
