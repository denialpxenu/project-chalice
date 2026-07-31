import * as THREE from 'three';

/**
 * Procedural polished-marble texture, generated as a THREE.DataTexture.
 *
 * WHY DataTexture AND NOT CANVAS
 * ------------------------------
 * React Native has no DOM, so `document.createElement('canvas')` — the usual
 * trick for procedural three.js textures — is unavailable. AGENTS.md notes that
 * textures on RN must come through expo-asset, but that only applies to *file*
 * assets; a DataTexture is built from a raw Uint8Array in JS and never touches
 * the asset pipeline or the network, so it works on device with no loader.
 *
 * The veining is classic Perlin-turbulence marble:
 *     v = sin( (x + turbulence(x,y) * warp) * frequency )
 * ...remapped to a white/grey ramp with a few darker grey vein cores.
 *
 * Cost: SIZE^2 samples of 4-octave value noise, once, at mount. 256^2 = 65k
 * samples runs in a few ms and the result is cached at module scope so remounting
 * the pedestal is free.
 */

const SIZE = 256;

/* ---------- deterministic value noise (no Math.random anywhere) ---------- */

/** Integer hash -> [0,1). Deterministic across platforms (all 32-bit int ops). */
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

/** Fractal sum, 4 octaves. Returns roughly [0,1). */
function turbulence(x: number, y: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    sum += valueNoise(x * freq, y * freq) * amp;
    freq *= 2.13;
    amp *= 0.5;
  }
  return sum;
}

/* ------------------------------- generation ------------------------------- */

type MarbleMaps = {
  map: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
};

let cached: MarbleMaps | null = null;

function makeTexture(data: Uint8Array, colorSpace: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter; // no mipmaps: avoids generateMipmaps on a
  // non-power-of-two-safe path under expo-gl, and the texture is viewed close up.
  tex.generateMipmaps = false;
  if (colorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build (or return the cached) marble albedo + roughness maps.
 * Albedo: near-white Carrara base with cool grey veins.
 * Roughness: veins are very slightly rougher than the polished field, which is
 * what actually sells "polished stone" over "grey plastic" under a hard sun.
 */
export function getMarbleMaps(): MarbleMaps {
  if (cached) return cached;

  const albedo = new Uint8Array(SIZE * SIZE * 4);
  const rough = new Uint8Array(SIZE * SIZE * 4);

  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const u = (i / SIZE) * 6;
      const v = (j / SIZE) * 6;

      const t = turbulence(u * 1.4, v * 1.4);

      // Primary vein system: diagonal bands warped by turbulence.
      const band = Math.sin((u * 2.6 + v * 1.1 + t * 5.2) * Math.PI);
      // vein = 1 at the vein core, 0 in the clean field.
      const vein = Math.pow(1 - Math.min(1, Math.abs(band)), 7);

      // Secondary finer capillary veins, weaker and higher frequency.
      const band2 = Math.sin((u * 7.3 - v * 4.1 + t * 9.0) * Math.PI);
      const vein2 = Math.pow(1 - Math.min(1, Math.abs(band2)), 14) * 0.45;

      // Broad cloudy grey mottling so the clean field isn't a flat swatch.
      const cloud = (t - 0.5) * 0.06;

      const veinAmt = Math.min(1, vein + vein2);

      // White field 0.94 -> cool grey vein core 0.52
      let lum = 0.94 + cloud - veinAmt * 0.42;
      lum = Math.max(0, Math.min(1, lum));

      // Veins skew very slightly blue-grey; the field skews warm-white.
      const r = lum * (1 - veinAmt * 0.03);
      const g = lum * (1 - veinAmt * 0.01);
      const b = lum * (1 + veinAmt * 0.04) * 0.995;

      const o = (j * SIZE + i) * 4;
      albedo[o] = Math.round(Math.min(1, r) * 255);
      albedo[o + 1] = Math.round(Math.min(1, g) * 255);
      albedo[o + 2] = Math.round(Math.min(1, b) * 255);
      albedo[o + 3] = 255;

      // Polished field ~0.18, vein cores ~0.34. Mean lands near the 0.25 target.
      const rr = Math.round((0.18 + veinAmt * 0.16) * 255);
      rough[o] = rr;
      rough[o + 1] = rr;
      rough[o + 2] = rr;
      rough[o + 3] = 255;
    }
  }

  cached = {
    map: makeTexture(albedo, true),
    // Roughness is data, not colour — must stay in linear/no-colour-space.
    roughnessMap: makeTexture(rough, false),
  };
  return cached;
}

/** Test seam: lets unit tests assert determinism without a GL context. */
export const __marbleInternals = { turbulence, valueNoise, hash2, SIZE };
