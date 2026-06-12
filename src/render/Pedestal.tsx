import React from 'react';

type PedestalProps = {
  position?: [number, number, number];
  radius?: number;
  height?: number;
};

/**
 * The pedestal the chalice rests on.
 * Cylindrical with subtle bevel via a thin top disc.
 */
export function Pedestal({
  position = [0, 0, 0],
  radius = 1.8,
  height = 0.6,
}: PedestalProps) {
  return (
    <group position={position}>
      {/* Main column */}
      <mesh position={[0, height / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius * 1.05, height, 32]} />
        <meshStandardMaterial color="#1E293B" metalness={0.4} roughness={0.6} />
      </mesh>
      {/* Top disc */}
      <mesh position={[0, height + 0.04, 0]} receiveShadow>
        <cylinderGeometry args={[radius * 1.02, radius * 1.02, 0.08, 32]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>
    </group>
  );
}
