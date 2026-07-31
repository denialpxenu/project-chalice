import React, { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber/native';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { useGameStore } from '../state/store';

type MarbleSwarmProps = {
  bodies: CANNON.Body[];
};

const MARBLE_COLORS = ['#22D3EE', '#A78BFA', '#FB7185', '#FBBF24', '#34D399'];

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
  const dummy = useMemo(() => new THREE.Object3D(), []);
  // Allocate a big upper bound; we'll only set the first `bodies.length` slots.
  const CAPACITY = 2000;

  // Per-instance color buffer (one color per marble, picked at index time)
  const colorAttr = useMemo(() => {
    const arr = new Float32Array(CAPACITY * 3);
    for (let i = 0; i < CAPACITY; i++) {
      const c = new THREE.Color(MARBLE_COLORS[i % MARBLE_COLORS.length]);
      arr[i * 3 + 0] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    return new THREE.InstancedBufferAttribute(arr, 3);
  }, []);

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
      castShadow
      receiveShadow
      frustumCulled={false}
    >
      <sphereGeometry key={marbleRadius} args={[marbleRadius, 14, 14]}>
        <instancedBufferAttribute attach="attributes-color" args={[colorAttr.array, 3]} />
      </sphereGeometry>
      <meshStandardMaterial
        vertexColors
        metalness={0.4}
        roughness={0.3}
      />
    </instancedMesh>
  );
}
