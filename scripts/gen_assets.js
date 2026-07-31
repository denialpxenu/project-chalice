/**
 * Generate desert-themed app assets for Marbles Generations.
 *
 * Scene: a glass vessel holding coloured marbles, standing on a white marble
 * pedestal, in open desert under a clear blue sky.
 *
 * Fully procedural (no network, no source art) and deterministic.
 *
 * Requires @napi-rs/canvas. The WSL image has no pip and no sudo, so this is
 * installed in a scratch dir outside the app's dependency tree:
 *     mkdir -p /tmp/assetgen && cd /tmp/assetgen && npm install @napi-rs/canvas
 *     node <this file>
 * It is deliberately NOT an app devDependency — it is a native module and would
 * pollute the EAS Build dependency install.
 *
 * Outputs into assets/:
 *   icon.png            1024  full scene w/ sky + ground
 *   adaptive-icon.png   1024  foreground only, inside Android mask safe zone
 *   splash-icon.png     1024  vessel + pedestal, transparent bg
 *   favicon.png           48  full scene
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

// Palette — matches src/render/desertPalette.ts and src/components/Splash.tsx
const SKY_TOP = '#1B5E96';
const SKY_HORIZON = '#9CC7EE';
const SAND = '#E3C08D';
const SAND_SHADOW = '#C6A373';
const SAND_FAR = '#D8B78A';
const MARBLE_WHITE = '#F8F6F0';
const MARBLE_VEIN = '#C4C6CB';
const MARBLE_SHADE = '#D6D3CB';
const GLASS = '#CFE8EF';
const MARBLE_COLORS = ['#22D3EE', '#A78BFA', '#FB7185', '#FBBF24', '#34D399'];

const HORIZON = 0.62;

function drawScene(size, { background = true, scale = 1.0, ground = true } = {}) {
  const S = size;
  const canvas = createCanvas(S, S);
  const ctx = canvas.getContext('2d');

  // Coordinate helpers. Vertical scaling is anchored at the pedestal base so
  // the object stays "standing" rather than drifting when scaled down.
  const BASE_ANCHOR = 0.8;
  const X = (v) => 0.5 * S + (v - 0.5) * S * scale;
  const Y = (v) => (BASE_ANCHOR + (v - BASE_ANCHOR) * scale) * S;

  const ellipse = (cx, cy, rx, ry) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
  };

  if (background) {
    // Sky gradient
    const g = ctx.createLinearGradient(0, 0, 0, S * HORIZON);
    g.addColorStop(0, SKY_TOP);
    g.addColorStop(1, SKY_HORIZON);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, ground ? S * HORIZON : S);

    if (!ground) {
      // Flat sky fill for the adaptive icon: no horizon line, because OEM mask
      // shapes clip at arbitrary angles and a hard line reads as a defect.
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }

    // Sun glow, upper right
    const sx = 0.78 * S;
    const sy = 0.16 * S;
    const sr = 0.1 * S;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 4.2);
    glow.addColorStop(0, 'rgba(255,248,236,0.95)');
    glow.addColorStop(0.18, 'rgba(255,248,236,0.55)');
    glow.addColorStop(1, 'rgba(255,248,236,0)');
    ctx.fillStyle = glow;
    ellipse(sx, sy, sr * 4.2, sr * 4.2);
    ctx.fill();

    if (ground) {
      // Distant dunes straddling the horizon
      ctx.fillStyle = SAND_FAR;
      ellipse(0.075 * S, HORIZON * S + 0.065 * S, 0.375 * S, 0.155 * S);
      ctx.fill();
      ellipse(0.95 * S, HORIZON * S + 0.065 * S, 0.4 * S, 0.135 * S);
      ctx.fill();

      // Sand floor
      ctx.fillStyle = SAND;
      ctx.fillRect(0, HORIZON * S, S, S * (1 - HORIZON));

      // Near dune crest for depth
      ctx.fillStyle = SAND_SHADOW;
      ellipse(0.5 * S, 1.125 * S, 0.75 * S, 0.325 * S);
      ctx.fill();

      // Soft contact shadow under the pedestal
      const shg = ctx.createRadialGradient(
        X(0.55), Y(0.81), 0, X(0.55), Y(0.81), 0.32 * S * scale
      );
      shg.addColorStop(0, 'rgba(120,92,58,0.45)');
      shg.addColorStop(1, 'rgba(120,92,58,0)');
      ctx.fillStyle = shg;
      ellipse(X(0.55), Y(0.81), 0.32 * S * scale, 0.055 * S * scale);
      ctx.fill();
    }
  }

  // ---------------- pedestal ----------------
  const pedTop = 0.735;
  const pedBot = 0.815;

  ctx.fillStyle = MARBLE_WHITE;
  ctx.beginPath();
  ctx.moveTo(X(0.375), Y(pedTop));
  ctx.lineTo(X(0.625), Y(pedTop));
  ctx.lineTo(X(0.655), Y(pedBot));
  ctx.lineTo(X(0.345), Y(pedBot));
  ctx.closePath();
  ctx.fill();

  // Shaded right face
  ctx.fillStyle = MARBLE_SHADE;
  ctx.beginPath();
  ctx.moveTo(X(0.545), Y(pedTop));
  ctx.lineTo(X(0.625), Y(pedTop));
  ctx.lineTo(X(0.655), Y(pedBot));
  ctx.lineTo(X(0.565), Y(pedBot));
  ctx.closePath();
  ctx.fill();

  // Veining
  ctx.strokeStyle = MARBLE_VEIN;
  ctx.lineWidth = Math.max(1, S * 0.0035 * scale);
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.moveTo(X(0.41), Y(pedTop + 0.012));
  ctx.lineTo(X(0.47), Y(pedBot - 0.008));
  ctx.stroke();
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.moveTo(X(0.5), Y(pedTop + 0.02));
  ctx.lineTo(X(0.54), Y(pedBot - 0.02));
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Top slab
  ctx.fillStyle = MARBLE_WHITE;
  ellipse(X(0.5), Y(pedTop - 0.003), 0.165 * S * scale, 0.025 * S * scale);
  ctx.fill();
  ctx.fillStyle = '#FFFEFA';
  ellipse(X(0.5), Y(pedTop - 0.013), 0.165 * S * scale, 0.023 * S * scale);
  ctx.fill();

  // ---------------- glass vessel ----------------
  const rimY = 0.455;
  const baseY = 0.735;
  const rimL = 0.315, rimR = 0.685;
  const baseL = 0.395, baseR = 0.605;

  // Body
  ctx.fillStyle = GLASS;
  ctx.globalAlpha = 0.38;
  ctx.beginPath();
  ctx.moveTo(X(rimL), Y(rimY));
  ctx.lineTo(X(rimR), Y(rimY));
  ctx.lineTo(X(baseR), Y(baseY));
  ctx.lineTo(X(baseL), Y(baseY));
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Marbles inside — widest rows at the bottom
  const rows = [
    [0.700, 4, 0.052],
    [0.646, 5, 0.055],
    [0.590, 5, 0.058],
    [0.534, 4, 0.058],
  ];
  let ci = 0;
  for (const [ry, count, rad] of rows) {
    const t = (ry - rimY) / (baseY - rimY);
    const halfSpan =
      ((rimR - rimL) / 2) * (1 - t) + ((baseR - baseL) / 2) * t - rad * 0.55;
    for (let k = 0; k < count; k++) {
      const fx = count === 1 ? 0 : (k / (count - 1) - 0.5) * 2;
      const mx = 0.5 + fx * halfSpan;
      ctx.fillStyle = MARBLE_COLORS[ci % MARBLE_COLORS.length];
      ci++;
      ellipse(X(mx), Y(ry), rad * S * scale * 0.5, rad * S * scale * 0.5);
      ctx.fill();
      // Specular highlight
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ellipse(
        X(mx - rad * 0.34), Y(ry - rad * 0.38),
        rad * S * scale * 0.14, rad * S * scale * 0.14
      );
      ctx.fill();
    }
  }

  // Front sheen across the glass
  ctx.fillStyle = 'rgba(255,255,255,0.30)';
  ctx.beginPath();
  ctx.moveTo(X(rimL + 0.03), Y(rimY + 0.02));
  ctx.lineTo(X(rimL + 0.086), Y(rimY + 0.02));
  ctx.lineTo(X(baseL + 0.07), Y(baseY - 0.03));
  ctx.lineTo(X(baseL + 0.026), Y(baseY - 0.03));
  ctx.closePath();
  ctx.fill();

  // Rim opening + side outlines
  const lw = Math.max(2, S * 0.007 * scale);
  ctx.lineWidth = lw;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ellipse(X(0.5), Y(rimY), ((rimR - rimL) / 2) * S * scale, 0.03 * S * scale);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.68)';
  ctx.beginPath();
  ctx.moveTo(X(rimL), Y(rimY));
  ctx.lineTo(X(baseL), Y(baseY));
  ctx.moveTo(X(rimR), Y(rimY));
  ctx.lineTo(X(baseR), Y(baseY));
  ctx.stroke();

  return canvas;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const jobs = [
    ['icon.png', 1024, { background: true, scale: 1.0, ground: true }],
    // Android masks adaptive icons to circle/squircle/etc. Keep the art inside
    // the centre safe zone (~66%) and skip the ground line entirely.
    ['adaptive-icon.png', 1024, { background: true, scale: 0.62, ground: false }],
    ['splash-icon.png', 1024, { background: false, scale: 0.92, ground: false }],
    ['favicon.png', 48, { background: true, scale: 1.0, ground: true }],
  ];
  for (const [name, size, opts] of jobs) {
    const canvas = drawScene(size, opts);
    const buf = canvas.toBuffer('image/png');
    const p = path.join(OUT, name);
    fs.writeFileSync(p, buf);
    console.log(`wrote ${p} (${size}x${size}, ${buf.length} bytes)`);
  }
}

main();
