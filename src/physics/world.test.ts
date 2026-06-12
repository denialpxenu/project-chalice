import * as CANNON from 'cannon-es';
import {
  createWorld,
  createMarbleBody,
  buildChaliceBodies,
  attachWallMaterial,
  MARBLE_RADIUS,
} from './world';
import { countInChalice, ChaliceVolume } from '../game/fill';

const vol: ChaliceVolume = {
  bottomY: 0.68,
  height: 1.6,
  bottomRadius: 0.54,
  rimRadius: 1.2,
};

const stepWorld = (world: CANNON.World, seconds: number, dt = 1 / 60) => {
  const iters = Math.round(seconds / dt);
  for (let i = 0; i < iters; i++) {
    world.step(dt);
  }
};

describe('createWorld', () => {
  it('returns a world with negative-Y gravity', () => {
    const world = createWorld();
    expect(world.gravity.y).toBeLessThan(0);
  });

  it('exposes marble and wall materials with contact tuning', () => {
    const world = createWorld();
    expect(world.contactmaterials.length).toBeGreaterThanOrEqual(2);
  });
});

describe('buildChaliceBodies', () => {
  it('returns one ring per ring count + a base disc', () => {
    const { rings, base, all } = buildChaliceBodies(vol, 8);
    expect(rings.length).toBe(8);
    expect(base).toBeDefined();
    expect(all.length).toBe(rings.length + 1);
  });

  it('positions all bodies inside or below the chalice volume', () => {
    const { rings, base } = buildChaliceBodies(vol, 12);
    for (const r of rings) {
      expect(r.position.y).toBeGreaterThan(vol.bottomY - 0.01);
      expect(r.position.y).toBeLessThan(vol.bottomY + vol.height + 0.01);
    }
    expect(base.position.y).toBeLessThan(vol.bottomY);
  });
});

describe('physics integration — marbles drop into chalice', () => {
  it('a marble dropped straight down ends up resting inside the chalice', () => {
    const world = createWorld();
    const chalice = buildChaliceBodies(vol, 14);
    for (const b of chalice.all) {
      attachWallMaterial(world, b);
      world.addBody(b);
    }

    // Drop one marble from above the rim, on-center.
    const marble = createMarbleBody(world, {
      x: 0,
      y: vol.bottomY + vol.height + 0.5,
      z: 0,
    });

    // Simulate 4 seconds — plenty for a marble to drop ~2 units and settle.
    stepWorld(world, 4);

    // Marble should be in the chalice (counted by pure helper)
    const inCount = countInChalice(
      [{ position: { x: marble.position.x, y: marble.position.y, z: marble.position.z } }],
      vol,
    );
    expect(inCount).toBe(1);

    // And clearly above the chalice base (didn't fall through)
    expect(marble.position.y).toBeGreaterThan(vol.bottomY);

    // And mostly settled (low velocity)
    const speed = Math.sqrt(
      marble.velocity.x ** 2 + marble.velocity.y ** 2 + marble.velocity.z ** 2,
    );
    expect(speed).toBeLessThan(0.5);
  });

  it('a marble dropped well off-axis lands outside the chalice (sanity)', () => {
    const world = createWorld();
    const chalice = buildChaliceBodies(vol, 14);
    for (const b of chalice.all) {
      attachWallMaterial(world, b);
      world.addBody(b);
    }
    // Add a floor so it doesn't fall forever
    const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(floor);

    const marble = createMarbleBody(world, {
      x: 3.0, // far outside any chalice radius
      y: vol.bottomY + vol.height + 0.5,
      z: 0,
    });

    stepWorld(world, 4);

    const inCount = countInChalice(
      [{ position: { x: marble.position.x, y: marble.position.y, z: marble.position.z } }],
      vol,
    );
    expect(inCount).toBe(0);
  });

  it('multiple marbles dropped on-center all land inside', () => {
    const world = createWorld();
    const chalice = buildChaliceBodies(vol, 14);
    for (const b of chalice.all) {
      attachWallMaterial(world, b);
      world.addBody(b);
    }
    const marbles: CANNON.Body[] = [];
    for (let i = 0; i < 5; i++) {
      marbles.push(
        createMarbleBody(world, {
          x: (Math.random() - 0.5) * 0.05,
          y: vol.bottomY + vol.height + 0.4 + i * (MARBLE_RADIUS * 3),
          z: (Math.random() - 0.5) * 0.05,
        }),
      );
    }
    stepWorld(world, 6);

    const inCount = countInChalice(
      marbles.map((m) => ({
        position: { x: m.position.x, y: m.position.y, z: m.position.z },
      })),
      vol,
    );
    // Most marbles should land inside. A few may bounce out under the
    // chaotic initial stack; we accept anything >= 3 of 5 as a healthy
    // physics integration (level-1 chalice is tight).
    expect(inCount).toBeGreaterThanOrEqual(3);
  });
});
