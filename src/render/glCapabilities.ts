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
 * True if multisampled renderbuffer storage actually works.
 *
 * THIS IS THE ONE THAT MATTERS. expo-gl EXPOSES `renderbufferStorageMultisample`
 * but its implementation throws:
 *
 *   Error: Exception in HostFunction: EXGL: renderbufferStorageMultisample()
 *   isn't implemented yet!
 *
 * three's transmission render target is created with `samples: 4`, so
 * `renderTransmissionPass()` -> `setupRenderTarget()` hits it on the first frame
 * that a transmissive material is visible, and the throw propagates out of the
 * RAF loop and kills the app. A presence check (`typeof fn === 'function'`) is
 * NOT enough — the function exists, it just throws. We must actually invoke it.
 */
export function supportsMultisampleRenderbuffer(
  gl: THREE.WebGLRenderer | null | undefined
): boolean {
  try {
    const ctx: any = gl?.getContext?.();
    if (!ctx || typeof ctx.renderbufferStorageMultisample !== 'function') return false;

    const rb = ctx.createRenderbuffer?.();
    if (!rb) return false;
    const prev = ctx.getParameter?.(ctx.RENDERBUFFER_BINDING) ?? null;
    try {
      ctx.bindRenderbuffer(ctx.RENDERBUFFER, rb);
      // Smallest possible allocation; we only care whether it throws.
      ctx.renderbufferStorageMultisample(ctx.RENDERBUFFER, 4, ctx.RGBA8, 1, 1);
      // Some implementations report failure via getError instead of throwing.
      const err = ctx.getError?.();
      return !err;
    } finally {
      try {
        ctx.bindRenderbuffer(ctx.RENDERBUFFER, prev);
        ctx.deleteRenderbuffer(rb);
      } catch {
        /* cleanup is best-effort */
      }
    }
  } catch {
    // expo-gl throws here — exactly the crash we are preventing.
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
 *   3. MULTISAMPLED renderbuffer storage, because the target is created with
 *      `samples: 4`. expo-gl throws on this. This was the actual crash.
 * If either of the first two is missing the shader fails to link and the mesh
 * renders BLACK; if the third is missing the app HARD CRASHES. So we probe all.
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
    if (!has('EXT_color_buffer_half_float') && !has('EXT_color_buffer_float')) {
      return false;
    }
    return supportsMultisampleRenderbuffer(gl);
  } catch {
    return false;
  }
}
