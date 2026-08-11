import * as fs from 'fs';
import * as path from 'path';

/**
 * PRODUCTION BUILD HYGIENE
 * ------------------------
 * The debug level +/- buttons drive a purely client-side level override against a
 * shared, server-authoritative fill count. Shipping them to production would be a
 * cheat vector, and the version string is developer scaffolding.
 *
 * Two layers are asserted here:
 *
 *  1. RUNTIME — with EXPO_PUBLIC_APP_VARIANT=production, the variant module
 *     reports production and IS_PREVIEW is false.
 *  2. SOURCE — the debug controls in app/index.tsx are actually GATED on
 *     IS_PREVIEW. A runtime flag nobody reads is worse than no flag, because it
 *     reads as protection while providing none.
 *
 * Layer 2 is a source assertion rather than a render assertion on purpose: Metro
 * inlines process.env.EXPO_PUBLIC_APP_VARIANT at BUILD time, so under Jest the
 * constant is whatever the test process set. Rendering proves nothing about the
 * shipped bundle; the gate's presence in source does.
 *
 * NOTE: the variable MUST keep the EXPO_PUBLIC_ prefix. babel-preset-expo only
 * inlines prefixed names, so a bare APP_VARIANT is never substituted and every
 * gate here silently becomes a no-op on device. See tests/variantInlining.test.ts.
 */

const ROOT = path.resolve(__dirname, '..');

describe('build variant', () => {
  const OLD = process.env.EXPO_PUBLIC_APP_VARIANT;

  afterEach(() => {
    if (OLD === undefined) delete process.env.EXPO_PUBLIC_APP_VARIANT;
    else process.env.EXPO_PUBLIC_APP_VARIANT = OLD;
    jest.resetModules();
  });

  const loadVariant = (v: string | undefined) => {
    if (v === undefined) delete process.env.EXPO_PUBLIC_APP_VARIANT;
    else process.env.EXPO_PUBLIC_APP_VARIANT = v;
    let mod!: typeof import('../src/config/variant');
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      mod = require('../src/config/variant');
    });
    return mod;
  };

  it('reports production when EXPO_PUBLIC_APP_VARIANT=production', () => {
    const m = loadVariant('production');
    expect(m.APP_VARIANT).toBe('production');
    expect(m.IS_PRODUCTION).toBe(true);
    expect(m.IS_PREVIEW).toBe(false);
  });

  it('reports preview for the preview profile', () => {
    const m = loadVariant('preview');
    expect(m.IS_PREVIEW).toBe(true);
    expect(m.IS_PRODUCTION).toBe(false);
  });

  it('treats development as preview-like (debug affordances on)', () => {
    expect(loadVariant('development').IS_PREVIEW).toBe(true);
  });

  it('FAILS CLOSED: an unset variant is production, not preview', () => {
    /**
     * REVERSED 2026-08-01 after finding this had shipped backwards.
     *
     * The original reasoning was that an unset variant means a local
     * `expo start`, so it should get debug tools, and that eas.json setting the
     * value explicitly meant the default "can never silently ship". That second
     * half was wrong: the variable was named APP_VARIANT, which
     * babel-preset-expo does NOT inline (only EXPO_PUBLIC_ names are). So on
     * device the lookup returned undefined, hit this default, and made
     * IS_PREVIEW true IN PRODUCTION — shipping the level-skip cheat rail and
     * printing the fill target the guessing mechanic pays tokens to guess.
     *
     * The two outcomes are not symmetric. Guessing "preview" wrong ships cheat
     * controls and leaks a monetised answer; guessing "production" wrong costs a
     * developer a +/- button until they set the variable. So it fails closed.
     */
    const m = loadVariant(undefined);
    expect(m.IS_PRODUCTION).toBe(true);
    expect(m.IS_PREVIEW).toBe(false);
  });

  it('treats an unrecognised value as production rather than preview', () => {
    // Same fail-closed rule: a typo'd or future profile name must not unlock
    // debug affordances in a shipped build.
    expect(loadVariant('staging').IS_PRODUCTION).toBe(true);
  });
});

describe('debug controls are gated in source', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/index.tsx'), 'utf8');

  it('imports the preview flag', () => {
    expect(src).toMatch(/IS_PREVIEW/);
  });

  it('gates the level skip buttons on IS_PREVIEW', () => {
    // Locate the skipToLevel controls and require a gate before them.
    expect(src).toMatch(/IS_PREVIEW\s*&&[\s\S]{0,400}skipToLevel/);
  });

  it('gates the OTA version string on IS_PREVIEW', () => {
    expect(src).toMatch(/IS_PREVIEW\s*&&[\s\S]{0,200}OTA_TAG/);
  });

  /**
   * The fill TARGET must never be printed unconditionally.
   *
   * `required_count` is the answer to the guessing mechanic, which the server
   * withholds until completion and jitters per-vessel so it cannot be derived.
   * A HUD that prints it hands that answer straight back — for tokens that are
   * also sold for money. The readout must therefore always route through
   * hudFillText(), which takes the variant flag, rather than interpolating
   * fill.required directly into JSX.
   */
  it('never interpolates fill.required directly into the HUD', () => {
    expect(src).not.toMatch(/\{fill\.required\}/);
  });

  it('routes the fill readout through the variant-aware formatter', () => {
    expect(src).toMatch(/hudFillText\(\s*fill\s*,\s*IS_PREVIEW\s*\)/);
  });

  it('has no skipToLevel call site outside the preview gate', () => {
    /**
     * Guards a CHEAT VECTOR: skipToLevel manipulates a server-authoritative
     * shared count, so it must be dead-stripped from production bundles.
     *
     * Line-based rather than regex-block-based: matching a balanced JSX subtree
     * with a regex is brittle and would silently pass.
     *
     * MUST handle MULTIPLE gated blocks. This originally located the FIRST
     * `IS_PREVIEW && (` and assumed the debug rail lived in it — which broke the
     * moment a second preview-only block (the build-id HUD line) was added
     * ABOVE it, reporting the cheat rail as ungated when it had not moved.
     * A guard that fails when unrelated preview UI is added would get
     * "fixed" by loosening it, so it now collects every gate range and asserts
     * each call site falls inside ONE of them.
     */
    const lines = src.split('\n');

    /** Every `IS_PREVIEW && (` block, as [startLine, endLine] pairs. */
    const gates: Array<[number, number]> = [];
    for (let g = 0; g < lines.length; g++) {
      if (!/IS_PREVIEW\s*&&\s*\(/.test(lines[g])) continue;
      const gateIndent = lines[g].search(/\S/);
      let end = lines.length - 1;
      for (let i = g + 1; i < lines.length; i++) {
        const indent = lines[i].search(/\S/);
        if (indent === gateIndent && /^\s*\)\}/.test(lines[i])) {
          end = i;
          break;
        }
      }
      gates.push([g, end]);
    }

    // The parser itself must find something, or every assertion below is vacuous.
    expect(gates.length).toBeGreaterThan(0);

    const callLines = lines
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => /skipToLevel\(/.test(l))
      .map(({ i }) => i);

    expect(callLines.length).toBeGreaterThan(0);
    for (const i of callLines) {
      const inSomeGate = gates.some(([start, end]) => i > start && i < end);
      // Message names the offending line, since "false is not true" on a source
      // guard is otherwise unactionable.
      expect(inSomeGate).toBe(true);
    }
  });
});
