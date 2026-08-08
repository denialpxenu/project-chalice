import React, { useMemo } from 'react';
import * as THREE from 'three';
import { useSkinStore } from '../skins/skinStore';
import { desertSkin } from '../skins/skinDefs';

/**
 * Open desert floor.
 *
 * Displacement is done ONCE on the CPU at mount (deterministic sine sum, no
 * randomness, no noise library) and baked into a static BufferGeometry. That is
 * deliberate:
 *   - a vertex shader / onBeforeCompile injection would be cheaper per-frame but
 *     is a shader-patching risk under expo-gl, and it would not feed the
 *     shadow-receive depth pass consistently;
 *   - CPU baking is a one-off cost and the geometry is then a plain
 *     PlaneGeometry that three can shadow-map normally.
 *
 * Poly budget: SEGMENTS x SEGMENTS quads. 96 is under the 128 mobile ceiling
 * (~18.6k tris) which is negligible next to the instanced marble swarm.
 */
const SIZE = 140;
const SEGMENTS = 96;

/** Deterministic dune height field. Sum of a few incommensurate sines. */
function duneHeight(x: number, z: number): number {
  return (
    Math.sin(x * 0.085) * 0.62 +
    Math.sin(z * 0.062 + 1.7) * 0.55 +
    Math.sin((x + z) * 0.041 + 0.4) * 0.38 +
    Math.sin(x * 0.21 - z * 0.17) * 0.11
  );
}

/**
 * Falloff so the terrain is dead flat where the pedestal stands. Without this
 * the pedestal appears to float or sink into a dune crest.
 */
function flatCenterFalloff(x: number, z: number): number {
  const r = Math.sqrt(x * x + z * z);
  const inner = 4.5; // fully flat inside this radius
  const outer = 13; // full dune amplitude beyond this radius
  if (r <= inner) return 0;
  if (r >= outer) return 1;
  const t = (r - inner) / (outer - inner);
  return t * t * (3 - 2 * t); // smoothstep
}

export function DesertFloor() {
  /**
   * Skin-driven sand colour. The default pack equals desertPalette's
   * SAND_COLOR (parity-tested), so the fog/horizon agreement that palette file
   * guards is preserved for anyone who has not selected a desert skin.
   */
  const desertKey = useSkinStore((s) => s.selection.desert);
  const skin = desertSkin(desertKey);
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // Local plane is in XY; it gets rotated -PI/2 about X by the caller, which
      // maps local +Z -> world +Y. So displacing local Z raises the ground.
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      // World Z is -local Y after the rotation.
      const h = duneHeight(lx, -ly) * flatCenterFalloff(lx, -ly);
      pos.setZ(i, h);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }, []);

  return (
    <mesh
      geometry={geometry}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0, 0]}
      receiveShadow
    >
      <meshStandardMaterial
        color={skin.sandColor}
        roughness={0.95}
        metalness={0.02}
        // Sand is a diffuse dielectric — flat shading off, no env contribution
        // needed, which also keeps us off the PMREM/cubeUV code path.
      />
    </mesh>
  );
}

/**
 * A handful of low, wide dune silhouettes parked out near the fog line. These
 * exist purely so the ground/sky meeting point reads as rolling terrain rather
 * than a razor-straight plane edge. Fog does most of the work; these give it
 * something to fade.
 *
 * Deterministic layout — no Math.random(), so the scene is identical every launch
 * and safe for snapshot testing.
 */
const FAR_DUNES: Array<{ pos: [number, number, number]; scale: [number, number, number] }> = [
  { pos: [-34, -1.6, -46], scale: [26, 4.2, 18] },
  { pos: [18, -1.4, -52], scale: [32, 5.0, 20] },
  { pos: [48, -1.8, -22], scale: [22, 3.6, 16] },
  { pos: [-52, -1.5, -10], scale: [24, 4.0, 17] },
  { pos: [-14, -1.7, 44], scale: [28, 3.4, 18] },
  { pos: [40, -1.6, 38], scale: [24, 3.8, 16] },
];

export function FarDunes() {
  const desertKey = useSkinStore((s) => s.selection.desert);
  const skin = desertSkin(desertKey);
  return (
    <group>
      {FAR_DUNES.map((d, i) => (
        <mesh key={i} position={d.pos} scale={d.scale}>
          {/* Low-poly hemisphere-ish blob; half the sphere is below the sand. */}
          <sphereGeometry args={[1, 18, 10]} />
          <meshStandardMaterial color={skin.sandFarColor} roughness={1} metalness={0} />
        </mesh>
      ))}
    </group>
  );
}
