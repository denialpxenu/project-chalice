import React, { useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber/native';
import { supportsTransmission } from './glCapabilities';

/**
 * Glass material for the vessel, with a hard runtime fallback.
 *
 * RISKY FEATURE — MeshPhysicalMaterial.transmission
 * -------------------------------------------------
 * three's transmission path needs a half-float backbuffer copy and `textureLod()`
 * in the fragment shader, i.e. real WebGL2 + EXT_color_buffer_(half_)float.
 * expo-gl does not reliably provide both, and when the shader fails to link the
 * mesh renders SOLID BLACK — the worst possible outcome for a glass container.
 *
 * So we probe the actual GL context (see glCapabilities.ts) and pick:
 *
 *   PATH A (capable): true refractive glass. transmission 0.95, ior 1.5,
 *                     thickness, faint aqua tint.
 *   PATH B (fallback): NO transmission at all. Plain alpha-blended physical
 *                      material with high clearcoat + strong specular so it
 *                      still reads as glass via highlights and edge falloff
 *                      rather than refraction. This is the path most Android
 *                      devices under expo-gl will take.
 *
 * Both paths avoid envMap entirely — a PMREM/cubeUV environment is another
 * expo-gl shader-compile risk, and without an HDRI there is nothing to reflect.
 * Highlights come from the punctual lights in ChaliceScene instead.
 */

/** Faint cool tint so the glass is not invisible against the bright sky. */
const GLASS_TINT = '#CFE8EF';

export function useGlassMaterial(): THREE.Material {
  const gl = useThree((s) => s.gl);

  return useMemo(() => {
    const capable = supportsTransmission(gl);

    if (capable) {
      // PATH A — real refractive glass.
      const m = new THREE.MeshPhysicalMaterial({
        color: GLASS_TINT,
        transmission: 0.95,
        thickness: 0.35,
        ior: 1.5,
        roughness: 0.06,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 1,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      m.name = 'glass-transmission';
      return m;
    }

    // PATH B — fallback. Alpha-blended, no transmission, no env map.
    const m = new THREE.MeshPhysicalMaterial({
      color: GLASS_TINT,
      transparent: true,
      opacity: 0.28,
      roughness: 0.05,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      // Specular boost stands in for the missing refraction so the silhouette
      // still catches the sun on the rim.
      specularIntensity: 1,
      reflectivity: 0.55,
      side: THREE.DoubleSide,
      // depthWrite off prevents the near wall from z-occluding the marbles and
      // the far wall behind it.
      depthWrite: false,
    });
    m.name = 'glass-fallback';
    return m;
  }, [gl]);
}
