import React, { useMemo } from 'react';
import * as THREE from 'three';

/**
 * SettledFill — the mass of marbles below the surface, drawn as volume.
 *
 * Replaces one-body-per-marble for the settled portion of the vessel. See
 * src/game/staticFill.ts for why: physics measured 21.13 ms/step at 900 bodies
 * (over the 16.7 ms frame budget), and the body cap made taps produce no visible
 * marble at all, so the glass looked nearly empty while the HUD read nearly full.
 *
 * ============================================================================
 * WHY A DIMPLED CYLINDER AND NOT A SMOOTH ONE
 * ============================================================================
 * A smooth cylinder of marble colour reads as coloured LIQUID, not as a pile of
 * spheres — which would make the vessel look like it holds paint and break the
 * one thing the game is about. Two cheap tricks keep it reading as marbles:
 *
 *   1. The TOP FACE is a sphere-studded disc: a small instanced cap of real
 *      marble geometry sits on the surface, so the boundary the player actually
 *      looks at is made of marbles.
 *   2. The SIDE is vertex-coloured with per-facet variation from the same marble
 *      palette, so through the glass it reads as many discrete objects rather
 *      than one solid.
 *
 * Cost is a handful of draw calls and a few hundred triangles, independent of the
 * marble count — which is the entire point.
 *
 * ============================================================================
 * WHY IT IS DRAWN SLIGHTLY INSIDE THE GLASS
 * ============================================================================
 * The radius is inset a fraction below the interior radius. Coincident surfaces
 * z-fight under expo-gl, and a fill mesh exactly at the wall radius shimmers
 * along the contact line as the camera orbits. The inset is smaller than one
 * marble radius so it does not read as a gap.
 */

import { useSkinStore } from '../skins/skinStore';
import { marbleSkin } from '../skins/skinDefs';

/** Keep the fill just clear of the glass to avoid z-fighting on the wall. */
const WALL_INSET = 0.985;

/** Radial facets. 24 reads as round through refracting glass at this scale. */
const RADIAL_SEGMENTS = 24;

export type SettledFillProps = {
  /** World Y of the vessel interior floor. */
  bottomY: number;
  /** World Y of the settled surface. */
  surfaceY: number;
  /** Interior radius at the surface. */
  surfaceRadius: number;
  /** Interior radius at the floor. */
  bottomRadius: number;
  /** Marble radius for this level — sizes the studs on the top face. */
  marbleRadius: number;
  /** Draw the studded top cap. Disabled on the low tier. */
  studs: boolean;
  /** Shadow participation follows the quality tier. */
  shadows: boolean;
};

export function SettledFill({
  bottomY,
  surfaceY,
  surfaceRadius,
  bottomRadius,
  marbleRadius,
  studs,
  shadows,
}: SettledFillProps) {
  const height = Math.max(0, surfaceY - bottomY);

  /**
   * The settled column stands in for real marbles, so it MUST use the same
   * skin palette as MarbleSwarm — a cobalt swarm settling into an amber column
   * would read as the fill "eating" the player's paid skin.
   */
  const marbleKey = useSkinStore((s) => s.selection.marble);
  const skin = marbleSkin(marbleKey);
  const palette = skin.palette;

  /**
   * Per-facet colour variation, so the side reads as many marbles rather than one
   * solid mass. Built once per geometry rather than per frame — the palette is
   * static and this runs on the JS thread.
   */
  const geometry = useMemo(() => {
    if (height <= 0) return null;
    const geo = new THREE.CylinderGeometry(
      surfaceRadius * WALL_INSET,
      bottomRadius * WALL_INSET,
      height,
      RADIAL_SEGMENTS,
      Math.max(2, Math.round(height / Math.max(0.05, marbleRadius * 2))),
      true, // open ended — the top cap is the studded disc, the base is hidden
    );
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i += 1) {
      // Quantise by position so adjacent vertices of a facet share a colour,
      // giving discrete patches instead of a smooth gradient.
      const qx = Math.round(pos.getX(i) / Math.max(0.03, marbleRadius));
      const qy = Math.round(pos.getY(i) / Math.max(0.03, marbleRadius * 2));
      const qz = Math.round(pos.getZ(i) / Math.max(0.03, marbleRadius));
      const idx = Math.abs(qx * 73 + qy * 151 + qz * 37) % palette.length;
      c.set(palette[idx]);
      // Darken with depth: a pile is self-shadowing, and an evenly lit column
      // reads as a glowing tube.
      const t = (pos.getY(i) + height / 2) / Math.max(1e-6, height);
      const shade = 0.55 + 0.45 * t;
      colors[i * 3 + 0] = c.r * shade;
      colors[i * 3 + 1] = c.g * shade;
      colors[i * 3 + 2] = c.b * shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }, [height, surfaceRadius, bottomRadius, marbleRadius, palette]);

  /**
   * Studded top cap: a ring-packed disc of real marble spheres at the surface.
   *
   * This is the surface the player looks at, so it is worth actual geometry. Count
   * is bounded by area/marble footprint and hard-capped, so it stays constant-cost
   * as the vessel grows.
   */
  const studMatrices = useMemo(() => {
    if (!studs || height <= 0) return [];
    const r = surfaceRadius * WALL_INSET;
    const step = marbleRadius * 1.9;
    const out: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const MAX_STUDS = 260;
    // Concentric rings — a golden-angle spiral leaves visible voids at low counts.
    for (let ring = 0; ring * step < r && out.length < MAX_STUDS; ring += 1) {
      const ringR = ring * step;
      const perRing = ring === 0 ? 1 : Math.max(6, Math.floor((2 * Math.PI * ringR) / step));
      for (let i = 0; i < perRing && out.length < MAX_STUDS; i += 1) {
        const a = (i / perRing) * Math.PI * 2 + ring * 0.6;
        // Slight vertical jitter so the surface is not a mirror-flat plane.
        const jitter = ((ring * 7 + i * 13) % 5) / 5 - 0.5;
        dummy.position.set(
          Math.cos(a) * ringR,
          surfaceY - marbleRadius * 0.35 + jitter * marbleRadius * 0.4,
          Math.sin(a) * ringR,
        );
        dummy.rotation.set(a, ring, i);
        dummy.updateMatrix();
        out.push(dummy.matrix.clone());
      }
    }
    return out;
  }, [studs, height, surfaceRadius, surfaceY, marbleRadius]);

  const studColors = useMemo(() => {
    const arr = new Float32Array(Math.max(1, studMatrices.length) * 3);
    const c = new THREE.Color();
    for (let i = 0; i < studMatrices.length; i += 1) {
      c.set(palette[(i * 3) % palette.length]);
      arr[i * 3 + 0] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    return arr;
  }, [studMatrices, palette]);

  if (!geometry || height <= 0) return null;

  return (
    <group>
      {/* Settled column. Positioned at its midpoint: CylinderGeometry is centred. */}
      <mesh
        geometry={geometry}
        position={[0, bottomY + height / 2, 0]}
        castShadow={false}
        receiveShadow={shadows}
      >
        <meshStandardMaterial
          vertexColors
          metalness={0.25}
          roughness={0.45}
          flatShading
        />
      </mesh>

      {studMatrices.length > 0 && (
        <instancedMesh
          args={[undefined, undefined, studMatrices.length]}
          castShadow={shadows}
          receiveShadow={shadows}
          frustumCulled={false}
          ref={(mesh) => {
            if (!mesh) return;
            for (let i = 0; i < studMatrices.length; i += 1) {
              mesh.setMatrixAt(i, studMatrices[i]);
            }
            mesh.count = studMatrices.length;
            mesh.instanceMatrix.needsUpdate = true;
          }}
        >
          <sphereGeometry args={[marbleRadius, 8, 8]}>
            <instancedBufferAttribute attach="attributes-color" args={[studColors, 3]} />
          </sphereGeometry>
          <meshStandardMaterial vertexColors metalness={0.35} roughness={0.3} />
        </instancedMesh>
      )}
    </group>
  );
}
