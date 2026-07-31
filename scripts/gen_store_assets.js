/**
 * Generate Google Play Console store graphics for Marbles Generations.
 *
 * Reuses the same procedural desert scene language as scripts/gen_assets.js so
 * the store listing and the installed app icon agree visually.
 *
 * Requires @napi-rs/canvas (see gen_assets.js header — installed in
 * /tmp/assetgen, deliberately NOT an app dependency).
 *     node scripts/gen_store_assets.js
 *
 * Outputs into store-assets/ (gitignored from the app bundle — these are
 * upload artifacts, not runtime assets):
 *   play-icon-512.png        512x512    Play store icon (32-bit PNG, no alpha)
 *   feature-graphic.png     1024x500    Play feature graphic
 *   screenshot-1.png        1080x1920   "early level" portrait phone screenshot
 *   screenshot-2.png        1080x1920   "late level / cooperative" screenshot
 *   screenshot-3.png        1080x1920   splash screen
 */

const path = require('path');
const fs = require('fs');

let createCanvas;
try {
  ({ createCanvas } = require('@napi-rs/canvas'));
} catch {
  ({ createCanvas } = require('/tmp/assetgen/node_modules/@napi-rs/canvas'));
}

const OUT = path.join(__dirname, '..', 'store-assets');

const SKY_TOP = '#1B5E96';
const SKY_HORIZON = '#9CC7EE';
const SAND = '#E3C08D';
const SAND_SHADOW = '#C6A373';
const SAND_FAR = '#D8B78A';
const MARBLE_WHITE = '#F8F6F0';
const MARBLE_VEIN = '#C4C6CB';
const MARBLE_SHADE = '#D6D3CB';
const GLASS = '#CFE8EF';
const AMBER = '#D98324';
const BLEACH = '#FFF8EC';
const MARBLE_COLORS = ['#22D3EE', '#A78BFA', '#FB7185', '#FBBF24', '#34D399'];

function skyGradient(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, SKY_TOP);
  g.addColorStop(1, SKY_HORIZON);
  return g;
}

function sun(ctx, x, y, r) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4.2);
  g.addColorStop(0, 'rgba(255,248,236,0.95)');
  g.addColorStop(0.18, 'rgba(255,248,236,0.5)');
  g.addColorStop(1, 'rgba(255,248,236,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, r * 4.2, r * 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Desert backdrop: sky, sun, distant dunes, sand, near crest. */
function backdrop(ctx, W, H, horizon) {
  const hy = H * horizon;
  ctx.fillStyle = skyGradient(ctx, W, hy);
  ctx.fillRect(0, 0, W, hy);
  sun(ctx, W * 0.8, H * 0.1, Math.min(W, H) * 0.06);

  ctx.fillStyle = SAND_FAR;
  ctx.beginPath();
  ctx.ellipse(W * 0.08, hy + H * 0.03, W * 0.38, H * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(W * 0.95, hy + H * 0.03, W * 0.4, H * 0.065, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = SAND;
  ctx.fillRect(0, hy, W, H - hy);

  ctx.fillStyle = SAND_SHADOW;
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * (horizon + 0.42), W * 0.78, H * 0.20, 0, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Vessel on pedestal.
 * cx/baseY in pixels, `size` is the vessel+pedestal height in pixels.
 * `rows` describes the marble fill: [heightFraction, count] pairs.
 * `marbleScale` shrinks individual marbles (used for the late-game shot).
 */
function vesselOnPedestal(ctx, cx, baseY, size, rows, marbleScale = 1) {
  const w = size * 0.78;
  const pedH = size * 0.20;
  const cupH = size * 0.62;
  const pedTopY = baseY - pedH;
  // Rest the cup ON TOP of the pedestal slab, overlapping it very slightly so
  // the two read as touching. The slab is an ellipse centred on pedTopY with a
  // vertical radius of pedH*0.20: clearing it fully leaves a visible floating
  // gap, sinking into it looks like the glass is embedded in the marble.
  const cupBaseY = pedTopY - pedH * 0.02;
  const rimY = cupBaseY - cupH;

  // Contact shadow
  const sh = ctx.createRadialGradient(cx, baseY, 0, cx, baseY, w * 0.9);
  sh.addColorStop(0, 'rgba(120,92,58,0.45)');
  sh.addColorStop(1, 'rgba(120,92,58,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, w * 0.9, pedH * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();

  // Pedestal column
  const pTopHalf = w * 0.34;
  const pBotHalf = w * 0.42;
  ctx.fillStyle = MARBLE_WHITE;
  ctx.beginPath();
  ctx.moveTo(cx - pTopHalf, pedTopY);
  ctx.lineTo(cx + pTopHalf, pedTopY);
  ctx.lineTo(cx + pBotHalf, baseY);
  ctx.lineTo(cx - pBotHalf, baseY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = MARBLE_SHADE;
  ctx.beginPath();
  ctx.moveTo(cx + pTopHalf * 0.25, pedTopY);
  ctx.lineTo(cx + pTopHalf, pedTopY);
  ctx.lineTo(cx + pBotHalf, baseY);
  ctx.lineTo(cx + pBotHalf * 0.3, baseY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = MARBLE_VEIN;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = Math.max(1, size * 0.006);
  ctx.beginPath();
  ctx.moveTo(cx - pTopHalf * 0.6, pedTopY + pedH * 0.15);
  ctx.lineTo(cx - pTopHalf * 0.1, baseY - pedH * 0.1);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Pedestal slab
  ctx.fillStyle = '#FFFEFA';
  ctx.beginPath();
  ctx.ellipse(cx, pedTopY, pTopHalf * 1.28, pedH * 0.20, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glass body
  const rimHalf = w * 0.5;
  const cupBaseHalf = w * 0.29;
  ctx.fillStyle = GLASS;
  ctx.globalAlpha = 0.38;
  ctx.beginPath();
  ctx.moveTo(cx - rimHalf, rimY);
  ctx.lineTo(cx + rimHalf, rimY);
  ctx.lineTo(cx + cupBaseHalf, cupBaseY);
  ctx.lineTo(cx - cupBaseHalf, cupBaseY);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Marbles.
  // Clipped to the cup interior: the row width maths alone is not enough to
  // guarantee containment (a wide bottom row on a steeply tapered cup would
  // otherwise poke out through the walls and below the base), so we hard-clip
  // to the same trapezoid used for the glass body.
  const rad = size * 0.052 * marbleScale;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - rimHalf, rimY);
  ctx.lineTo(cx + rimHalf, rimY);
  ctx.lineTo(cx + cupBaseHalf, cupBaseY);
  ctx.lineTo(cx - cupBaseHalf, cupBaseY);
  ctx.closePath();
  ctx.clip();

  let ci = 0;
  for (const [frac, count] of rows) {
    // Sit the lowest row a full radius above the base so marbles rest ON the
    // floor of the cup rather than straddling it.
    const y = cupBaseY - rad - cupH * frac;
    const t = (cupBaseY - y) / cupH; // 0 at base, 1 at rim
    const half = cupBaseHalf + (rimHalf - cupBaseHalf) * t;
    const usable = Math.max(0, half - rad * 1.05);
    for (let k = 0; k < count; k++) {
      const fx = count === 1 ? 0 : (k / (count - 1) - 0.5) * 2;
      const mx = cx + fx * usable;
      ctx.fillStyle = MARBLE_COLORS[ci % MARBLE_COLORS.length];
      ci++;
      ctx.beginPath();
      ctx.ellipse(mx, y, rad, rad, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(mx - rad * 0.34, y - rad * 0.38, rad * 0.26, rad * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Sheen + rim
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(cx - rimHalf * 0.82, rimY + cupH * 0.06);
  ctx.lineTo(cx - rimHalf * 0.52, rimY + cupH * 0.06);
  ctx.lineTo(cx - cupBaseHalf * 0.35, cupBaseY - cupH * 0.06);
  ctx.lineTo(cx - cupBaseHalf * 0.72, cupBaseY - cupH * 0.06);
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = Math.max(2, size * 0.012);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.ellipse(cx, rimY, rimHalf, cupH * 0.075, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.68)';
  ctx.beginPath();
  ctx.moveTo(cx - rimHalf, rimY);
  ctx.lineTo(cx - cupBaseHalf, cupBaseY);
  ctx.moveTo(cx + rimHalf, rimY);
  ctx.lineTo(cx + cupBaseHalf, cupBaseY);
  ctx.stroke();
}

/* ------------------------------ deliverables ------------------------------ */

function playIcon512() {
  const S = 512;
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  // Play store icon must be fully opaque.
  ctx.fillStyle = skyGradient(ctx, S, S * 0.62);
  ctx.fillRect(0, 0, S, S);
  backdrop(ctx, S, S, 0.62);
  vesselOnPedestal(ctx, S * 0.5, S * 0.82, S * 0.66, [
    [0.06, 4], [0.22, 5], [0.38, 5], [0.53, 4],
  ]);
  return c;
}

function featureGraphic() {
  const W = 1024, H = 500;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  backdrop(ctx, W, H, 0.70);

  // Vessel on the right third
  vesselOnPedestal(ctx, W * 0.76, H * 0.88, H * 0.72, [
    [0.06, 4], [0.22, 5], [0.38, 5], [0.53, 4],
  ]);

  // Wordmark on the left
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = BLEACH;
  ctx.font = 'bold 78px sans-serif';
  ctx.fillText('Marbles', W * 0.06, H * 0.42);
  ctx.fillStyle = AMBER;
  ctx.fillText('Generations', W * 0.06, H * 0.60);
  ctx.fillStyle = 'rgba(255,248,236,0.9)';
  ctx.font = '600 30px sans-serif';
  ctx.fillText('Together We Fill The Glass.', W * 0.06, H * 0.74);
  return c;
}

/** Phone screenshot with a mock HUD drawn over the scene. */
function screenshot({ level, inCount, required, rows, marbleScale, banner }) {
  const W = 1080, H = 1920;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  backdrop(ctx, W, H, 0.66);
  vesselOnPedestal(ctx, W * 0.5, H * 0.80, H * 0.52, rows, marbleScale);

  ctx.textBaseline = 'alphabetic';
  // Top bar
  ctx.fillStyle = 'rgba(11,18,32,0.42)';
  ctx.fillRect(0, 0, W, 150);
  ctx.fillStyle = BLEACH;
  ctx.font = 'bold 52px sans-serif';
  ctx.fillText('Marbles Generations', 48, 95);

  // Level + fill counter
  ctx.font = 'bold 44px sans-serif';
  ctx.fillStyle = AMBER;
  ctx.fillText(`LEVEL ${level}`, 48, 232);
  ctx.fillStyle = BLEACH;
  ctx.font = 'bold 40px sans-serif';
  const label = `${inCount} / ${required}`;
  ctx.fillText(label, W - 48 - ctx.measureText(label).width, 232);

  // Progress bar
  const bx = 48, by = 268, bw = W - 96, bh = 20;
  ctx.fillStyle = 'rgba(11,18,32,0.35)';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, bh / 2);
  ctx.fill();
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.roundRect(bx, by, Math.max(bh, bw * (inCount / required)), bh, bh / 2);
  ctx.fill();

  if (banner) {
    ctx.font = 'bold 46px sans-serif';
    const tw = ctx.measureText(banner).width;
    const pad = 40;
    const boxW = tw + pad * 2;
    const bxx = (W - boxW) / 2;
    ctx.fillStyle = 'rgba(11,18,32,0.72)';
    ctx.beginPath();
    ctx.roundRect(bxx, H * 0.40, boxW, 104, 52);
    ctx.fill();
    ctx.fillStyle = BLEACH;
    ctx.fillText(banner, bxx + pad, H * 0.40 + 68);
  }

  // Bottom drop button
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.roundRect(W * 0.5 - 220, H - 260, 440, 128, 64);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 52px sans-serif';
  const t = 'DROP MARBLE';
  ctx.fillText(t, W * 0.5 - ctx.measureText(t).width / 2, H - 178);
  return c;
}

function splashShot() {
  const W = 1080, H = 1920;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  // Matches src/components/Splash.tsx: flat sky + sand horizon band
  ctx.fillStyle = '#2C7FC4';
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = SAND;
  ctx.fillRect(0, H * 0.78, W, H * 0.22);
  ctx.globalAlpha = 1;

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = BLEACH;
  ctx.font = 'bold 96px sans-serif';
  let t = 'Marbles';
  ctx.fillText(t, W / 2 - ctx.measureText(t).width / 2, H * 0.40);
  t = 'Generations';
  ctx.fillText(t, W / 2 - ctx.measureText(t).width / 2, H * 0.48);

  ctx.fillStyle = 'rgba(255,248,236,0.82)';
  ctx.font = '600 40px sans-serif';
  t = 'Together We Fill The Glass.';
  ctx.fillText(t, W / 2 - ctx.measureText(t).width / 2, H * 0.55);

  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.roundRect(W / 2 - 190, H * 0.62, 380, 124, 62);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 50px sans-serif';
  t = 'BEGIN';
  ctx.fillText(t, W / 2 - ctx.measureText(t).width / 2, H * 0.62 + 80);
  return c;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const jobs = [
    ['play-icon-512.png', playIcon512()],
    ['feature-graphic.png', featureGraphic()],
    ['screenshot-1.png', screenshot({
      level: 3, inCount: 44, required: 71,
      rows: [[0.06, 4], [0.20, 5], [0.34, 4]], marbleScale: 1,
    })],
    ['screenshot-2.png', screenshot({
      level: 12, inCount: 618, required: 1042,
      rows: [[0.05, 9], [0.14, 10], [0.23, 10], [0.32, 9], [0.41, 8], [0.50, 6]],
      marbleScale: 0.52, banner: 'INVITE OTHERS TO FILL',
    })],
    ['screenshot-3.png', splashShot()],
  ];
  for (const [name, canvas] of jobs) {
    const p = path.join(OUT, name);
    fs.writeFileSync(p, canvas.toBuffer('image/png'));
    console.log(`wrote ${p} (${canvas.width}x${canvas.height})`);
  }
}

main();
