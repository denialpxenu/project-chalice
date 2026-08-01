/**
 * Reconcile burst cost. Not pass/fail — prints a table.
 * The reported symptom is "delay in dropping all the marbles", which points at
 * the catch-up path rather than the per-tap path.
 */
import { createWorld, createMarbleBody, buildChaliceBodies, attachWallMaterial } from '../src/physics/world';
import { getLevelConfig, getMarbleRadius } from '../src/game/leveling';
import { MAX_SPAWNS_PER_RECONCILE } from '../src/net/sync';

const volumeFor = (level: number) => {
  const c = getLevelConfig(level);
  const interior = c.radius * 0.94;
  return { bottomY: 0.68, height: c.height, bottomRadius: interior, rimRadius: interior };
};

const measureBurst = (level: number, burst: number) => {
  const vol = volumeFor(level);
  const world = createWorld(10);
  const chalice = buildChaliceBodies(vol as any, 14);
  for (const b of chalice.all) { attachWallMaterial(world, b); world.addBody(b); }
  const r = getMarbleRadius(level);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < burst; i++) {
    const ang = i * 2.39996;
    const rad = (vol.rimRadius - r * 1.6) * Math.sqrt((i % 24) / 24);
    createMarbleBody(world, {
      x: Math.cos(ang) * rad,
      y: vol.bottomY + vol.height + 0.6 + (i % 24) * r * 2.2,
      z: Math.sin(ang) * rad,
    }, r);
  }
  const t1 = process.hrtime.bigint();
  // One physics step immediately after the burst — the frame the player feels.
  const t2 = process.hrtime.bigint();
  world.step(1 / 60, 1 / 60, 3);
  const t3 = process.hrtime.bigint();
  return {
    createMs: Number(t1 - t0) / 1e6,
    firstStepMs: Number(t3 - t2) / 1e6,
  };
};

describe('reconcile burst probe', () => {
  it('reports the cost of one reconcile call', () => {
    console.log(`\nMAX_SPAWNS_PER_RECONCILE = ${MAX_SPAWNS_PER_RECONCILE}, interval 250ms`);
    console.log(`=> ceiling ${MAX_SPAWNS_PER_RECONCILE * 4} marbles/sec of catch-up\n`);
    console.log(' lvl |  target | burst | create_ms | 1st_step_ms | catchup_s');
    console.log('-----+---------+-------+-----------+-------------+----------');
    for (const lvl of [6, 7, 8, 10, 12, 15, 20]) {
      const target = getLevelConfig(lvl).requiredCount;
      const burst = Math.min(MAX_SPAWNS_PER_RECONCILE, target);
      const { createMs, firstStepMs } = measureBurst(lvl, burst);
      const catchup = target / (MAX_SPAWNS_PER_RECONCILE * 4);
      console.log(
        `${String(lvl).padStart(4)} |${String(target).padStart(8)} |${String(burst).padStart(6)} |` +
        `${createMs.toFixed(1).padStart(10)} |${firstStepMs.toFixed(1).padStart(12)} |` +
        `${catchup.toFixed(1).padStart(9)}`,
      );
    }
    expect(true).toBe(true);
  }, 300000);
});
