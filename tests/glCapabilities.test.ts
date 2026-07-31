import {
  supportsMultisampleRenderbuffer,
  supportsTransmission,
} from '../src/render/glCapabilities';

/**
 * REGRESSION GUARD: EXGL multisample crash
 * ----------------------------------------
 * Device crash, confirmed via adb logcat:
 *
 *   JavascriptException: Error: Exception in HostFunction:
 *   EXGL: renderbufferStorageMultisample() isn't implemented yet!
 *     setupRenderTarget -> renderTransmissionPass -> loop
 *
 * The original probe only checked for WebGL2 duck-typing + float extensions,
 * all of which expo-gl DOES provide. It never called the one function that
 * throws. A presence check is useless here: `typeof fn === 'function'` is true,
 * the function just throws when invoked. So the probe must actually invoke it.
 */

/** Minimal fake GL context. `msBehaviour` controls the risky call. */
function makeGL(opts: {
  webgl2?: boolean;
  halfFloat?: boolean;
  msBehaviour?: 'ok' | 'throw' | 'missing' | 'glerror';
}) {
  const { webgl2 = true, halfFloat = true, msBehaviour = 'ok' } = opts;

  const ctx: Record<string, unknown> = {
    RENDERBUFFER: 0x8d41,
    RENDERBUFFER_BINDING: 0x8ca7,
    RGBA8: 0x8058,
    createRenderbuffer: () => ({}),
    bindRenderbuffer: () => undefined,
    deleteRenderbuffer: () => undefined,
    getParameter: () => null,
    getError: () => (msBehaviour === 'glerror' ? 1282 : 0),
    getExtension: (n: string) =>
      halfFloat && n === 'EXT_color_buffer_half_float' ? {} : null,
  };

  if (webgl2) {
    ctx.texStorage2D = () => undefined;
    ctx.drawBuffers = () => undefined;
  }

  if (msBehaviour !== 'missing') {
    ctx.renderbufferStorageMultisample = () => {
      if (msBehaviour === 'throw') {
        throw new Error(
          "Exception in HostFunction: EXGL: renderbufferStorageMultisample() isn't implemented yet!"
        );
      }
    };
  }

  return { getContext: () => ctx } as never;
}

describe('glCapabilities — multisample probe', () => {
  it('detects a THROWING renderbufferStorageMultisample (the expo-gl case)', () => {
    expect(supportsMultisampleRenderbuffer(makeGL({ msBehaviour: 'throw' }))).toBe(false);
  });

  it('detects a missing renderbufferStorageMultisample', () => {
    expect(supportsMultisampleRenderbuffer(makeGL({ msBehaviour: 'missing' }))).toBe(false);
  });

  it('detects failure reported via getError instead of a throw', () => {
    expect(supportsMultisampleRenderbuffer(makeGL({ msBehaviour: 'glerror' }))).toBe(false);
  });

  it('returns true when multisampling genuinely works', () => {
    expect(supportsMultisampleRenderbuffer(makeGL({ msBehaviour: 'ok' }))).toBe(true);
  });

  it('handles null/undefined renderers without throwing', () => {
    expect(supportsMultisampleRenderbuffer(null)).toBe(false);
    expect(supportsMultisampleRenderbuffer(undefined)).toBe(false);
  });
});

describe('glCapabilities — transmission gate', () => {
  it('REFUSES transmission when multisampling throws, even with WebGL2 + half-float', () => {
    // This is the exact expo-gl shape that shipped and crashed: every other
    // signal looks capable.
    const gl = makeGL({ webgl2: true, halfFloat: true, msBehaviour: 'throw' });
    expect(supportsTransmission(gl)).toBe(false);
  });

  it('refuses transmission without a float colour buffer extension', () => {
    expect(supportsTransmission(makeGL({ halfFloat: false }))).toBe(false);
  });

  it('refuses transmission on a non-WebGL2 context', () => {
    expect(supportsTransmission(makeGL({ webgl2: false }))).toBe(false);
  });

  it('allows transmission only when everything is genuinely supported', () => {
    expect(supportsTransmission(makeGL({}))).toBe(true);
  });
});
