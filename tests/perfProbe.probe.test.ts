/**
 * Physics cost measurement. Not a pass/fail test — prints a table.
 * Run: npx jest tests/perfProbe.probe.test.ts --silent=false
 */
import * as CANNON from 'cannon-es';
import { createWorld, createMarbleBody, buildChaliceBodies, attachWallMaterial } from '../src/physics/world';
import { getLevelConfig, getMarbleRadius, BOTTOM_RADIUS_RATIO } from '../src/game/leveling';

const INTERIOR_INSET = 0.94;

const volumeFor = (level: number) => {
  const c = getLevelConfig(level);
  const interior = c.radius * INTERIOR_INSET;
  return {
    bottomY: 0.68,
    height: c.height,
    bottomRadius: interior,
    rimRadius: interior,
  };
};

const timeSteps = (bodyCount: number, level: number, iterations: number, steps = 60) => {
  const vol = volumeFor(level);
  const world = createWorld(iterations);
  const chalice = buildChaliceBodies(vol as any, 14);
  for (const b of chalice.all) {
    attachWallMaterial(world, b);
    world.addBody(b);
  }
  const r = getMarbleRadius(level);
  for (let i = 0; i < bodyCount; i++) {
    const ang = i * 2.39996;
    const rad = (vol.rimRadius - r * 1.6) * Math.sqrt((i % 24) / 24);
    createMarbleBody(
      world,
      { x: Math.cos(ang) * rad, y: vol.bottomY + vol.height + 0.6 + (i % 24) * r * 2.2, z: Math.sin(ang) * rad },
      r,
    );
  }
  // Settle first so we measure the resting/contact-heavy case, which is what the
  // player actually sits in once the vessel is partly full.
  for (let i = 0; i < 120; i++) world.step(1 / 60, 1 / 60, 3);

  const t0 = process.hrtime.bigint();
  for (let i = 0; i < steps; i++) world.step(1 / 60, 1 / 60, 3);
  const t1 = process.hrtime.bigint();
  return Number(t1 - t0) / 1e6 / steps; // ms per step
};

describe('physics cost probe', () => {
  it('measures ms/step vs body count', () => {
    console.log('\n bodies | lvl | iters |  ms/step | budget16.7 | verdict');
    console.log('--------+-----+-------+----------+------------+---------');
    const cases: Array<[number, number, number]> = [
      [50, 3, 10], [100, 6, 10], [157, 6, 10], [238, 7, 10],
      [341, 8, 10], [400, 10, 6], [624, 10, 10], [900, 12, 10],
    ];
    for (const [n, lvl, it] of cases) {
      const ms = timeSteps(n, lvl, it);
      const pct = (ms / 16.7) * 100;
      const verdict = ms > 16.7 ? 'OVER BUDGET' : ms > 8 ? 'tight' : 'ok';
      console.log(
        `${String(n).padStart(7)} |${String(lvl).padStart(4)} |${String(it).padStart(6)} |` +
        `${ms.toFixed(2).padStart(9)} |${(pct.toFixed(0) + '%').padStart(11)} | ${verdict}`,
      );
    }
    expect(true).toBe(true);
  }, 300000);

  it('measures solver iteration sensitivity at 341 bodies', () => {
    console.log('\n iters |  ms/step');
    console.log('-------+----------');
    for (const it of [4, 6, 10]) {
      console.log(`${String(it).padStart(6)} |${timeSteps(341, 8, it).toFixed(2).padStart(9)}`);
    }
    expect(true).toBe(true);
  }, 300000);
});
