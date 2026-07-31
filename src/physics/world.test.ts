import * as CANNON from 'cannon-es';
import {
  createWorld,
  createMarbleBody,
  buildChaliceBodies,
  attachWallMaterial,
  MARBLE_RADIUS,
} from './world';
import { countInChalice, ChaliceVolume } from '../game/fill';

// Test fixture must match the cylindrical physics-wall convention used
// in src/state/store.ts volumeFromConfig — physRadius = visualRim * 0.5875.
// Visual rim 0.7 → physRadius 0.41. countInChalice expects cylindrical
// volume so bottomRadius == rimRadius.
const vol: ChaliceVolume = {
  bottomY: 0.68,
  height: 1.0,
  bottomRadius: 0.41,
  rimRadius: 0.41,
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
  it('returns one wall body + a base body', () => {
    const { rings, base, all } = buildChaliceBodies(vol, 8);
    // Single multi-shape wall body now (previously stacked rings).
    expect(rings.length).toBe(1);
    expect(rings[0].shapes.length).toBeGreaterThan(0); // many slat shapes
    expect(base).toBeDefined();
    expect(all.length).toBe(2);
  });

  it('positions wall+base bodies sensibly relative to the chalice volume', () => {
    const { rings, base } = buildChaliceBodies(vol, 12);
    // Wall body sits at the origin (its shapes are offset internally per tile)
    for (const r of rings) {
      expect(r.position.x).toBe(0);
      expect(r.position.z).toBe(0);
    }
    // Base sits just under the chalice bottom
    expect(base.position.y).toBeLessThan(vol.bottomY);
    expect(base.position.y).toBeGreaterThan(vol.bottomY - 0.5);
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
    // With thickened walls (WALL_THICKNESS=0.18, 40 segs/ring) and chunky
    // marbles (R=0.18), no marble should escape. All 5 should land inside.
    // Physics cup is now cylindrical at the chalice's mid-radius (see
    // src/physics/world.ts comment). Marbles dropped on-center either
    // settle inside or mound up above the rim within the same radius.
    // countInChalice's OVERFLOW_HEADROOM allows marbles up to 4 marble-radii
    // above the rim to count toward fill. All 5 must register one way or
    // the other — none should escape.
    expect(inCount).toBe(5);
    // No marble fell through to a negative Y (deep below the base disc)
    for (const m of marbles) {
      expect(m.position.y).toBeGreaterThan(vol.bottomY - 0.3);
    }
  });

  it('marbles SHOVED tangentially into the wall do not escape (no seam clipping)', () => {
    // Regression: with segmented box walls, marbles leaning against the
    // wall at high speed could clip through the seam between adjacent
    // vertical rings (cone-taper step). Trimesh walls must hold.
    const world = createWorld();
    const chalice = buildChaliceBodies(vol, 14);
    for (const b of chalice.all) {
      attachWallMaterial(world, b);
      world.addBody(b);
    }
    const marbles: CANNON.Body[] = [];
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const b = createMarbleBody(world, {
        x: Math.cos(angle) * 0.15,
        y: vol.bottomY + vol.height * 0.5,
        z: Math.sin(angle) * 0.15,
      });
      // Strong outward radial kick — directly into the wall
      b.velocity.set(Math.cos(angle) * 4, 0, Math.sin(angle) * 4);
      marbles.push(b);
    }
    stepWorld(world, 3);

    // Every marble must remain inside the chalice column (no escapes)
    for (const m of marbles) {
      const horiz = Math.sqrt(m.position.x ** 2 + m.position.z ** 2);
      // Must still be within rim radius (with small overshoot tolerance
      // from a marble pressed up against the wall, which is OK)
      expect(horiz).toBeLessThan(vol.rimRadius + 0.05);
      // And not fallen through the base
      expect(m.position.y).toBeGreaterThan(vol.bottomY - 0.3);
    }
  });
});


describe('per-level marble radius (Marbles Generations shrink lever)', () => {
  it('createMarbleBody defaults to MARBLE_RADIUS', () => {
    const world = createWorld();
    const b = createMarbleBody(world, { x: 0, y: 5, z: 0 });
    const shape = b.shapes[0] as CANNON.Sphere;
    expect(shape.radius).toBeCloseTo(MARBLE_RADIUS, 6);
  });

  it('createMarbleBody honours an explicit radius', () => {
    const world = createWorld();
    const b = createMarbleBody(world, { x: 0, y: 5, z: 0 }, 0.11);
    const shape = b.shapes[0] as CANNON.Sphere;
    expect(shape.radius).toBeCloseTo(0.11, 6);
  });

  it('mass scales with volume so small marbles are not boulders', () => {
    const world = createWorld();
    const big = createMarbleBody(world, { x: 0, y: 5, z: 0 }, 0.18);
    const small = createMarbleBody(world, { x: 0, y: 5, z: 0 }, 0.09);
    // half the radius => 1/8 the volume => 1/8 the mass
    expect(small.mass / big.mass).toBeCloseTo(1 / 8, 3);
  });
});
