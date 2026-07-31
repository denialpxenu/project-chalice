import type * as THREE from 'three';

/**
 * Runtime GL capability probing for expo-gl.
 *
 * WHY THIS EXISTS
 * ---------------
 * We are not in a browser. `expo-gl` exposes an ES2.0/ES3.0 context depending on
 * device + expo-gl version, and three.js r18x hardcodes
 * `renderer.capabilities.isWebGL2 = true` "for backwards compatibility" — so that
 * flag is a lie and cannot be trusted to gate WebGL2-only features.
 *
 * We instead duck-type the raw context and probe for the specific extension
 * three needs.
 */

/** True if the underlying context actually exposes the WebGL2 API surface. */
export function isRealWebGL2(gl: THREE.WebGLRenderer | null | undefined): boolean {
  try {
    const ctx: any = gl?.getContext?.();
    if (!ctx) return false;
    // texStorage2D / drawBuffers only exist on WebGL2 contexts.
    return typeof ctx.texStorage2D === 'function' && typeof ctx.drawBuffers === 'function';
  } catch {
    return false;
  }
}

/**
 * True if MeshPhysicalMaterial.transmission can be expected to render.
 *
 * RISKY FEATURE — see Chalice.tsx.
 * three's transmission path needs:
 *   1. a half-float backbuffer copy (`transmissionRenderTarget`, HalfFloatType)
 *      -> requires WebGL2 + EXT_color_buffer_(half_)float
 *   2. `textureLod()` in transmission_pars_fragment.glsl
 *      -> GLSL3 / WebGL2 (or EXT_shader_texture_lod on GL1, which expo-gl
 *         does not reliably advertise)
 * If either is missing the shader fails to link and the mesh renders BLACK,
 * which is the single worst outcome for a glass container. So we probe.
 */
export function supportsTransmission(gl: THREE.WebGLRenderer | null | undefined): boolean {
  if (!isRealWebGL2(gl)) return false;
  try {
    const ctx: any = gl!.getContext();
    const has = (name: string) => {
      try {
        return !!ctx.getExtension(name);
      } catch {
        return false;
      }
    };
    return has('EXT_color_buffer_half_float') || has('EXT_color_buffer_float');
  } catch {
    return false;
  }
}
