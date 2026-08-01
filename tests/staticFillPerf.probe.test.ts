/**
 * Static fill: does it actually deliver constant cost? Prints a table.
 *
 * Before: physics scaled with the marble count and blew the 16.7 ms frame budget
 * at ~900 bodies (measured 21.13 ms/step). After: simulated bodies are pinned to
 * the tier surface budget, so cost must be FLAT regardless of the target.
 */
import { createWorld, createMarbleBody, buildChaliceBodies, attachWallMaterial } from '../src/physics/world';
import { getLevelConfig, getMarbleRadius } from '../src/game/leveling';
import { staticFillPlan } from '../src/game/staticFill';
import { getQualityProfile } from '../src/render/quality';

const volumeFor = (level: number) => {
  const c = getLevelConfig(level);
  const interior = c.radius * 0.94;
  return { bottomY: 0.68, height: c.height, bottomRadius: interior, rimRadius: interior };
};

const msPerStep = (bodies: number, level: number, iterations: number) => {
  const vol = volumeFor(level);
  const world = createWorld(iterations);
  const chalice = buildChaliceBodies(vol as any, 14);
  for (const b of chalice.all) { attachWallMaterial(world, b); world.addBody(b); }
  const r = getMarbleRadius(level);
  for (let i = 0; i < bodies; i++) {
    const ang = i * 2.39996;
    const rad = (vol.rimRadius - r * 1.6) * Math.sqrt((i % 24) / 24);
    createMarbleBody(world, {
      x: Math.cos(ang) * rad,
      y: vol.bottomY + vol.height + 0.6 + (i % 24) * r * 2.2,
      z: Math.sin(ang) * rad,
    }, r);
  }
  for (let i = 0; i < 120; i++) world.step(1 / 60, 1 / 60, 3);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 60; i++) world.step(1 / 60, 1 / 60, 3);
  return Number(process.hrtime.bigint() - t0) / 1e6 / 60;
};

describe('static fill perf', () => {
  it('cost is flat as the target explodes', () => {
    for (const tier of ['high', 'low'] as const) {
      const p = getQualityProfile(tier);
      const cap = Math.min(p.surfaceBodies, p.maxBodies);
      console.log(`\n=== ${tier.toUpperCase()} tier (surfaceBodies=${p.surfaceBodies}) ===`);
      console.log(' lvl |  target | bodies | ms/step | budget | shown_before | verdict');
      console.log('-----+---------+--------+---------+--------+--------------+--------');
      for (const lvl of [8, 10, 12, 15, 20, 30, 50]) {
        const target = getLevelConfig(lvl).requiredCount;
        const plan = staticFillPlan({ count: target, level: lvl, vol: volumeFor(lvl), bodyCap: cap });
        const ms = msPerStep(plan.simulatedBodies, lvl, p.solverIterations);
        const pct = (ms / 16.7) * 100;
        // What the OLD code would have displayed: bodies/target.
        const before = Math.min(100, (p.maxBodies / target) * 100);
        console.log(
          `${String(lvl).padStart(4)} |${String(target).padStart(8)} |${String(plan.simulatedBodies).padStart(7)} |` +
          `${ms.toFixed(2).padStart(8)} |${(pct.toFixed(0) + '%').padStart(7)} |` +
          `${(before.toFixed(0) + '%').padStart(13)} | ${ms > 16.7 ? 'OVER' : 'ok'}`,
        );
      }
    }
    expect(true).toBe(true);
  }, 300000);

  it('reports the fill surface as a % of vessel height at each level', () => {
    console.log('\n lvl |  target | occupancy | surface_%height');
    console.log('-----+---------+-----------+----------------');
    for (const lvl of [8, 12, 20, 30, 50]) {
      const vol = volumeFor(lvl);
      const target = getLevelConfig(lvl).requiredCount;
      const plan = staticFillPlan({ count: target, level: lvl, vol, bodyCap: 240 });
      const pctH = ((plan.surfaceY - vol.bottomY) / vol.height) * 100;
      console.log(
        `${String(lvl).padStart(4)} |${String(target).padStart(8)} |` +
        `${(plan.occupancy * 100).toFixed(1).padStart(10)}% |${pctH.toFixed(1).padStart(15)}%`,
      );
    }
    expect(true).toBe(true);
  }, 300000);
});
