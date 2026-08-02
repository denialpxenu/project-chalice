/**
 * Generate the app icon for Marble Universe: a single shiny traditional marble.
 *
 * WHY THIS REPLACES THE SCENE ICON
 * -------------------------------
 * gen_assets.js draws the whole vessel-on-pedestal-in-desert scene. At 1024 that
 * reads beautifully; at the ~48-96px a launcher actually renders, the vessel,
 * pedestal, horizon and five marbles collapse into brown mush. An icon has one
 * job: be identifiable at thumbnail size. So this draws ONE object, centred,
 * filling the frame — a classic cat's-eye glass marble.
 *
 * gen_assets.js is deliberately left in place; it still generates the splash
 * art, where the full scene is the right choice and there is room for it.
 *
 * WHAT MAKES A GLASS SPHERE READ AS GLASS
 * ---------------------------------------
 * Not one gradient. Five layered cues, in draw order:
 *   1. A base radial gradient offset toward the light, so the sphere is lit from
 *      a consistent upper-left source rather than glowing uniformly.
 *   2. A cat's-eye vane — the twisted opaque ribbon suspended inside a
 *      traditional marble. This is the single most recognisable cue that it is a
 *      MARBLE and not a billiard ball or a planet.
 *   3. Caustic light: a bright pool at the lower right where light has passed
 *      THROUGH the glass and converged. Without it a sphere looks solid.
 *   4. A rim/Fresnel band, brighter at the edge, because glass reflects most
 *      strongly at grazing angles.
 *   5. Two specular highlights — one large soft, one small sharp. Real glass
 *      shows both, and the small sharp one is what the eye reads as "wet" or
 *      "polished". A single highlight looks matte.
 *
 * Requires @napi-rs/canvas. The WSL image has no pip and no sudo, so it is
 * installed in a scratch dir OUTSIDE the app's dependency tree:
 *     mkdir -p /tmp/assetgen && cd /tmp/assetgen && npm install @napi-rs/canvas
 *     node scripts/gen_marble_icon.js
 * Deliberately NOT an app devDependency: it is a native module and would pollute
 * the EAS Build dependency install.
 *
 * Outputs into assets/:
 *   icon.png            1024  marble on a deep sky field
 *   adaptive-icon.png   1024  marble inside the Android mask safe zone
 *   favicon.png           48  same, tiny
 *
 * Deterministic: the vane geometry uses a fixed seed, so re-running produces
 * byte-identical output and does not create noise in git.
 */

const path = require('path');
const fs = require('fs');

let createCanvas;
try {
  ({ createCanvas } = require('@napi-rs/canvas'));
} catch {
  ({ createCanvas } = require('/tmp/assetgen/node_modules/@napi-rs/canvas'));
}

const OUT = path.join(__dirname, '..', 'assets');

// Palette. Backdrop matches the app's sky (Splash.tsx PALETTE.skyDeep) so the
// icon and the launch screen feel like the same product.
const BG_TOP = '#123F66'; // deep zenith blue
const BG_BOTTOM = '#0B2340';

// The marble itself: a cool blue-green glass, warm amber vane. The amber is the
// app's accent colour (PALETTE.amber #D98324), which ties the icon to the UI.
const GLASS_LIGHT = '#EAFBFF';
const GLASS_MID = '#7FD4E8';
const GLASS_DEEP = '#1E6E90';
const GLASS_SHADOW = '#0C3D55';
const VANE_CORE = '#FFF3DA';
const VANE_MID = '#F0A93C';
const VANE_EDGE = '#C2661B';

/**
 * Light direction, as a fraction of the radius from centre. Upper-left is the
 * convention every OS icon set uses; matching it makes the marble sit correctly
 * alongside other icons on a home screen.
 */
const LX = -0.34;
const LY = -0.38;

function drawMarble(size, { background = true, scale = 1.0 } = {}) {
  const S = size;
  const canvas = createCanvas(S, S);
  const ctx = canvas.getContext('2d');

  const cx = S / 2;
  const cy = S / 2;
  /**
   * 0.46 of the frame, times the caller's scale. Slightly under half leaves a
   * hair of breathing room so the sphere does not look cropped, while still
   * filling the tile — an icon that floats in a sea of background reads as
   * smaller than its neighbours.
   */
  const R = S * 0.46 * scale;

  if (background) {
    const bg = ctx.createLinearGradient(0, 0, 0, S);
    bg.addColorStop(0, BG_TOP);
    bg.addColorStop(1, BG_BOTTOM);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, S, S);
  }

  // ---- contact shadow -----------------------------------------------------
  // Grounds the sphere. Skipped when there is no background, since a shadow
  // floating on transparency looks like a smudge.
  if (background) {
    const sh = ctx.createRadialGradient(cx, cy + R * 0.98, 0, cx, cy + R * 0.98, R * 0.85);
    sh.addColorStop(0, 'rgba(4,14,26,0.55)');
    sh.addColorStop(1, 'rgba(4,14,26,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(cx, cy + R * 0.98, R * 0.82, R * 0.20, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Everything from here is clipped to the sphere.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  // ---- 1. base sphere shading --------------------------------------------
  // Offset toward the light so the terminator falls naturally lower-right.
  const base = ctx.createRadialGradient(
    cx + LX * R * 0.55,
    cy + LY * R * 0.55,
    R * 0.06,
    cx,
    cy,
    R * 1.05,
  );
  base.addColorStop(0.0, GLASS_LIGHT);
  base.addColorStop(0.22, GLASS_MID);
  base.addColorStop(0.62, GLASS_DEEP);
  base.addColorStop(1.0, GLASS_SHADOW);
  ctx.fillStyle = base;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // ---- 2. cat's-eye vane --------------------------------------------------
  /**
   * The twisted ribbon suspended in the glass.
   *
   * TWO EARLIER ATTEMPTS FAILED, BOTH INSTRUCTIVE:
   *
   *  - Faking softness by stamping the same shape 3x at growing size and alpha
   *    produced visible concentric OUTLINES — it read as print misregistration,
   *    not as a refracted edge. Softness has to come from a gradient across the
   *    shape, or from an actual blur, never from offset copies.
   *
   *  - Lobes built from two quadratics meeting head-on come to a sharp POINT at
   *    each tip and at the waist. Sharp corners read as folded paper. A real
   *    vane is a blade with rounded ends.
   *
   * So: one continuous path per lobe using cubic beziers with the control points
   * pulled wide at the tip, which rounds it. Kept narrow (0.30R half-width, down
   * from 0.50R) and short of the rim, so it sits INSIDE a visible thickness of
   * glass rather than filling the sphere like a logo.
   */
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.42);

  /**
   * Across-the-ribbon gradient: dark at both edges, incandescent down the
   * centreline. That is what gives a twisted ribbon its illusion of turning
   * through the light. Perpendicular to the vane's long axis, hence x-oriented
   * while the vane runs vertically.
   */
  const HALF_W = R * 0.155;
  const vaneGrad = ctx.createLinearGradient(-HALF_W, 0, HALF_W, 0);
  vaneGrad.addColorStop(0.0, VANE_EDGE);
  vaneGrad.addColorStop(0.22, VANE_MID);
  vaneGrad.addColorStop(0.48, VANE_CORE);
  vaneGrad.addColorStop(0.74, VANE_MID);
  vaneGrad.addColorStop(1.0, VANE_EDGE);

  const TIP = R * 0.70;

  /**
   * One blade, drawn as a ROTATED ELLIPSE rather than a bezier pair.
   *
   * Third iteration of this shape. Beziers kept producing a sharp point at the
   * tip: two curves converging on a single anchor meet at whatever angle their
   * control handles dictate, and getting a genuinely round cap out of that needs
   * a third segment and careful tangent matching. An ellipse cannot have a
   * corner, so the problem disappears entirely — and a cat's-eye vane really is
   * a stack of lens-shaped blades, so this is closer to the real object anyway.
   *
   * Offset from centre by half its own length so the pair crosses at the waist.
   *
   * ASPECT RATIO IS THE WHOLE GAME. At half-width 0.30R these ellipses were
   * nearly circular and read as four overlapping BLOBS rather than a vane. A
   * blade has to be conspicuously longer than it is wide — 0.155R against a
   * 0.70R half-length, roughly 4.5:1 — before the eye accepts it as a ribbon.
   */
  const blade = (dir, angle, len, wide) => {
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.ellipse(0, dir * len * 0.5, wide, len * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  /**
   * A single crossed pair, not two. The extra rotated pair was meant to imply a
   * twist but simply added mass: four fat lenses overlapping at the centre lost
   * the hourglass silhouette entirely. One slim pair plus the centreline
   * gradient carries the twist on its own.
   */
  ctx.fillStyle = vaneGrad;
  blade(-1, 0, TIP, HALF_W);
  blade(1, 0, TIP, HALF_W);

  /**
   * Refraction softening: a translucent wash of the GLASS colour, strongest at
   * the outer tips where more glass sits between the vane and the viewer.
   *
   * Kept WEAK (0.30 peak, was 0.55). At 0.55 it desaturated the amber into a
   * dull khaki — the vane lost all its warmth and the icon went muddy. Enough to
   * suggest depth, not enough to grey out the only saturated colour present.
   */
  const wash = ctx.createLinearGradient(0, -TIP, 0, TIP);
  wash.addColorStop(0.0, 'rgba(105,195,220,0.30)');
  wash.addColorStop(0.34, 'rgba(120,205,225,0.05)');
  wash.addColorStop(0.5, 'rgba(120,205,225,0.0)');
  wash.addColorStop(0.66, 'rgba(120,205,225,0.05)');
  wash.addColorStop(1.0, 'rgba(105,195,220,0.30)');
  ctx.fillStyle = wash;
  blade(-1, 0, TIP, HALF_W);
  blade(1, 0, TIP, HALF_W);

  ctx.restore();

  // ---- 3. caustic ---------------------------------------------------------
  // Light that passed through the glass and reconverged, opposite the source.
  // This is the cue that says "transparent" rather than "painted sphere".
  const caustic = ctx.createRadialGradient(
    cx - LX * R * 0.62,
    cy - LY * R * 0.62,
    0,
    cx - LX * R * 0.62,
    cy - LY * R * 0.62,
    R * 0.62,
  );
  caustic.addColorStop(0, 'rgba(215,255,255,0.42)');
  caustic.addColorStop(0.55, 'rgba(190,245,255,0.12)');
  caustic.addColorStop(1, 'rgba(190,245,255,0)');
  ctx.fillStyle = caustic;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // ---- 4. Fresnel rim -----------------------------------------------------
  /**
   * Glass reflects hardest at grazing angles, so the very edge stays bright even
   * on the dark side. Confined to the outermost ~8% of the radius: an earlier
   * version spread this from 0.74R outward, which combined with the shell band
   * below to make the sphere read as a hollow BOWL — a bright ring around a
   * recessed interior. A rim highlight has to be a thin lip, not a wide gradient.
   */
  const rim = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R);
  rim.addColorStop(0, 'rgba(255,255,255,0)');
  rim.addColorStop(0.6, 'rgba(206,242,255,0.16)');
  rim.addColorStop(1, 'rgba(240,252,255,0.62)');
  ctx.fillStyle = rim;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  /**
   * Shadow-side darkening. Deliberately OFF-CENTRE (offset away from the light)
   * and elliptical rather than a concentric ring, because a concentric dark band
   * is exactly what produced the bowl illusion. Offsetting it keeps the sphere
   * lit from one direction, which is what makes it read as solid and round.
   */
  const shadeX = cx - LX * R * 0.52;
  const shadeY = cy - LY * R * 0.52;
  const shell = ctx.createRadialGradient(shadeX, shadeY, R * 0.18, shadeX, shadeY, R * 1.12);
  shell.addColorStop(0, 'rgba(6,32,48,0.30)');
  shell.addColorStop(0.55, 'rgba(6,32,48,0.10)');
  shell.addColorStop(1, 'rgba(6,32,48,0)');
  ctx.fillStyle = shell;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // ---- 5. speculars -------------------------------------------------------
  // Large soft highlight: the broad sheen.
  const hx = cx + LX * R;
  const hy = cy + LY * R;
  const soft = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.46);
  soft.addColorStop(0, 'rgba(255,255,255,0.85)');
  soft.addColorStop(0.4, 'rgba(255,255,255,0.28)');
  soft.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = soft;
  ctx.beginPath();
  ctx.ellipse(hx, hy, R * 0.40, R * 0.30, -0.6, 0, Math.PI * 2);
  ctx.fill();

  // Small sharp highlight: the "polished/wet" cue. Kept tight and very bright.
  const sx = cx + LX * R * 1.06;
  const sy = cy + LY * R * 1.04;
  const sharp = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 0.155);
  sharp.addColorStop(0, 'rgba(255,255,255,0.98)');
  sharp.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  sharp.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sharp;
  ctx.beginPath();
  ctx.ellipse(sx, sy, R * 0.135, R * 0.095, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // Tiny secondary glint on the opposite limb — a reflection of the environment.
  // Small enough to be subliminal, but it kills the "CG sphere" flatness.
  const gx = cx - LX * R * 0.72;
  const gy = cy - LY * R * 0.80;
  const glint = ctx.createRadialGradient(gx, gy, 0, gx, gy, R * 0.10);
  glint.addColorStop(0, 'rgba(255,255,255,0.5)');
  glint.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glint;
  ctx.beginPath();
  ctx.arc(gx, gy, R * 0.10, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore(); // release sphere clip

  /**
   * Crisp outer edge. Drawn AFTER the clip is released: an arc stroked inside
   * the clip is halved by it and renders at half width, which looks like a
   * rendering bug rather than a design choice.
   */
  ctx.strokeStyle = 'rgba(228,250,255,0.30)';
  ctx.lineWidth = Math.max(1, R * 0.018);
  ctx.beginPath();
  ctx.arc(cx, cy, R - ctx.lineWidth / 2, 0, Math.PI * 2);
  ctx.stroke();

  return canvas;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const jobs = [
    ['icon.png', 1024, { background: true, scale: 1.0 }],
    /**
     * Android masks adaptive icons to a circle/squircle/teardrop depending on
     * OEM, cropping roughly the outer third of the 108dp canvas.
     *
     * 0.78, not the conventional 0.66. The usual safe-zone figure assumes a
     * rectangular subject whose corners would be sliced off. This subject IS a
     * circle, concentric with every mask shape Android applies, so the mask is
     * sympathetic rather than destructive. At 0.66 the marble sat in a visible
     * moat of background and read noticeably smaller than neighbouring icons on
     * a home screen. Verified circle-masked at 192 and 72px.
     */
    ['adaptive-icon.png', 1024, { background: true, scale: 0.78 }],
    ['favicon.png', 48, { background: true, scale: 1.0 }],
  ];
  for (const [name, size, opts] of jobs) {
    const canvas = drawMarble(size, opts);
    const buf = canvas.toBuffer('image/png');
    const p = path.join(OUT, name);
    fs.writeFileSync(p, buf);
    console.log(`wrote ${p} (${size}x${size}, ${buf.length} bytes)`);
  }
}

main();
