import React from 'react';
import { getMarbleMaps } from './marbleTexture';

type PedestalProps = {
  position?: [number, number, number];
  radius?: number;
  height?: number;
};

/**
 * The pedestal the vessel rests on — polished white/grey marble.
 *
 * Albedo + roughness maps are procedurally generated DataTextures (see
 * marbleTexture.ts) because React Native has no DOM canvas. Veining comes from
 * 4-octave value-noise turbulence, so no asset pipeline or network fetch is
 * involved and the maps are cached at module scope.
 *
 * Material intent: Carrara marble. Near-white base with cool grey veins,
 * roughness ~0.25 with the veins slightly rougher than the field (so veins read
 * under the sun highlight), plus a light clearcoat for the polished surface.
 * metalness stays 0 — marble is a dielectric; any metalness reads as grey
 * plastic or pewter.
 */
export function Pedestal({
  position = [0, 0, 0],
  radius = 1.8,
  height = 0.6,
}: PedestalProps) {
  const { map, roughnessMap } = getMarbleMaps();

  return (
    <group position={position}>
      {/* Main column */}
      <mesh position={[0, height / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius * 1.05, height, 48]} />
        <meshPhysicalMaterial
          map={map}
          roughnessMap={roughnessMap}
          color="#FFFFFF"
          roughness={0.25}
          metalness={0}
          clearcoat={0.45}
          clearcoatRoughness={0.18}
        />
      </mesh>
      {/* Top disc — slightly more polished than the column */}
      <mesh position={[0, height + 0.04, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[radius * 1.02, radius * 1.02, 0.08, 48]} />
        <meshPhysicalMaterial
          map={map}
          roughnessMap={roughnessMap}
          color="#FFFFFF"
          roughness={0.18}
          metalness={0}
          clearcoat={0.6}
          clearcoatRoughness={0.12}
        />
      </mesh>
    </group>
  );
}
