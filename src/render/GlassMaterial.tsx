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
    //
    // TUNING NOTE: opacity was 0.28, which over bright desert sand read as milky
    // frosted glass rather than clear glass — the vessel looked like a solid
    // ceramic pot on device. Clear glass in a bright scene is mostly INVISIBLE
    // except at its edges, so the body is now much more transparent and the read
    // comes from a strong specular rim instead.
    const m = new THREE.MeshPhysicalMaterial({
      color: GLASS_TINT,
      transparent: true,
      opacity: 0.13,
      roughness: 0.02,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      // Specular boost stands in for the missing refraction so the silhouette
      // still catches the sun on the rim.
      specularIntensity: 1,
      reflectivity: 0.7,
      // Rim-light the silhouette. Without transmission this is the main cue that
      // there is a solid glass surface there at all.
      sheen: 1,
      sheenRoughness: 0.25,
      sheenColor: new THREE.Color('#ffffff'),
      side: THREE.DoubleSide,
      // depthWrite off prevents the near wall from z-occluding the marbles and
      // the far wall behind it.
      depthWrite: false,
    });
    m.name = 'glass-fallback';
    return m;
  }, [gl]);
}
