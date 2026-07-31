import * as CANNON from 'cannon-es';
import type { ChaliceVolume } from '../game/fill';

/**
 * Build static cannon-es bodies representing the chalice interior.
 *
 * Strategy: many tall AXIS-ALIGNED-vertical Box "wall slats", each
 * spanning the full chalice height. Each slat is positioned at a wall
 * vertex around the chalice circumference; together they form a polygonal
 * approximation of the chalice profile. We use the AVERAGE radius (between
 * bottom and rim) per slat, then thicken the slats radially so the inner
 * surface is monotone (no inward-pointing edges at the top or bottom).
 *
 * Why this over previous attempts:
 *   - Tilted boxes: cannon-es Sphere↔(rotated Box) at shared-edge contacts
 *     causes solver ping-pong → marble ejection. Vertical boxes only have
 *     Sphere↔(yaw-rotated Box) contacts, which are well-tested.
 *   - Trimesh / ConvexPolyhedron: tunneling / fragile normals respectively.
 *   - Tall slats with high tangential overlap eliminate edge cases between
 *     adjacent slats at the cost of a slightly cylindrical (not flared)
 *     physics surface. The visual chalice mesh still has the flare;
 *     marbles will sit ~5% from the wall at the rim, which is invisible.
 *
 * A solid Box at the base closes the bottom.
 */
export type ChaliceBodies = {
  rings: CANNON.Body[];   // kept name for API stability; now [wall] singleton
  base: CANNON.Body;
  all: CANNON.Body[];
};

const newStaticBody = () => new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC });

const WALL_THICKNESS = 0.5;         // 2.5× marble radius — prevents tunneling
const RADIAL_SEGMENTS = 24;         // slats around Y axis — coarser is fine since they're tall
const TANG_OVERLAP = 1.6;           // 60% tangential overlap so adjacent slats fully cover seams

const chaliceRadiusAtT = (vol: ChaliceVolume, t: number): number => {
  // Kept for backward compat; physics wall is cylindrical so this is only
  // used by the visual mesh path (no callers in world.ts anymore).
  return vol.rimRadius * (0.45 + 0.55 * t * t);
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
void chaliceRadiusAtT;

const buildChaliceWall = (vol: ChaliceVolume): CANNON.Body => {
  const body = newStaticBody();
  body.position.set(0, 0, 0);

  // Wall radius is just vol.rimRadius (we treat the physics chalice as
  // cylindrical). store.ts already maps the visual flared chalice down to
  // a single physRadius before constructing the volume.
  const rWall = vol.rimRadius;
  const yMid = vol.bottomY + vol.height / 2;
  const slatHeight = vol.height * 1.4;       // taller than the chalice — overhang at both ends

  for (let s = 0; s < RADIAL_SEGMENTS; s++) {
    const a = (s + 0.5) * (Math.PI * 2 / RADIAL_SEGMENTS);

    const arcLen = (Math.PI * 2 * rWall) / RADIAL_SEGMENTS;
    const tileTangWidth = arcLen * TANG_OVERLAP;

    // Box center sits OUTSIDE the inner radius by half its thickness so
    // the inner face is exactly at rWall.
    const centerR = rWall + WALL_THICKNESS / 2;
    const px = Math.cos(a) * centerR;
    const pz = Math.sin(a) * centerR;

    const halfExtents = new CANNON.Vec3(
      WALL_THICKNESS / 2,     // local X = radial
      slatHeight / 2,         // local Y = vertical (no tilt)
      tileTangWidth / 2,      // local Z = tangential
    );
    const box = new CANNON.Box(halfExtents);

    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), a);

    body.addShape(box, new CANNON.Vec3(px, yMid, pz), q);
  }

  body.updateMassProperties();
  body.updateBoundingRadius();
  body.aabbNeedsUpdate = true;
  return body;
};

export const buildChaliceBodies = (vol: ChaliceVolume, _rings = 14): ChaliceBodies => {
  void _rings;
  const wallBody = buildChaliceWall(vol);

  // Base: a solid Box flat under the chalice opening, sized at the wall radius
  // so marbles can't roll between the bottom edge of the slats and the floor.
  const rBaseClosure = vol.rimRadius + WALL_THICKNESS;
  const baseBody = newStaticBody();
  baseBody.position.set(0, vol.bottomY - 0.04, 0);
  const baseShape = new CANNON.Box(
    new CANNON.Vec3(rBaseClosure, 0.04, rBaseClosure),
  );
  baseBody.addShape(baseShape);
  baseBody.updateMassProperties();
  baseBody.updateBoundingRadius();
  baseBody.aabbNeedsUpdate = true;

  return {
    rings: [wallBody],
    base: baseBody,
    all: [wallBody, baseBody],
  };
};

/**
 * Build a fresh physics world.
 *
 * - Gravity: -Y at 9.82 (real units; chalice is sized in roughly meter-scale)
 * - Broadphase: NaiveBroadphase (fine for <500 bodies)
 * - Step manually from useFrame at 1/60s with sub-steps.
 */
export const createWorld = (solverIterations = 12): CANNON.World => {
  const world = new CANNON.World();
  world.gravity.set(0, -9.82, 0);
  world.broadphase = new CANNON.NaiveBroadphase();
  world.allowSleep = true;
  // Tune solver for stable contacts on a compact stack of marbles.
  // Iteration count is the main physics/frame-rate lever exposed by the graphics
  // quality setting — see src/render/quality.ts.
  (world.solver as unknown as { iterations: number }).iterations =
    solverIterations;
  world.defaultContactMaterial.contactEquationStiffness = 1e8;
  world.defaultContactMaterial.contactEquationRelaxation = 3;

  const marbleMaterial = new CANNON.Material('marble');
  const wallMaterial = new CANNON.Material('wall');
  const marbleWall = new CANNON.ContactMaterial(marbleMaterial, wallMaterial, {
    friction: 0.25,
    restitution: 0.15,
    // Default stiffness — overly stiff walls cause the rotated-box solver
    // to ping-pong at high marble speeds (verified via shove-into-wall test).
  });
  const marbleMarble = new CANNON.ContactMaterial(marbleMaterial, marbleMaterial, {
    friction: 0.2,
    restitution: 0.1,
    contactEquationStiffness: 5e7,    // stiffer = less inter-marble penetration
    contactEquationRelaxation: 3,
  });
  world.addContactMaterial(marbleWall);
  world.addContactMaterial(marbleMarble);
  (world as unknown as { _marbleMaterial: CANNON.Material })._marbleMaterial = marbleMaterial;
  (world as unknown as { _wallMaterial: CANNON.Material })._wallMaterial = wallMaterial;
  return world;
};

/**
 * Baseline marble radius — the size used for levels 1..INFLECTION_LEVEL.
 * From level 7 the marbles shrink; see getMarbleRadius() in game/leveling.ts.
 * leveling.test.ts asserts these two constants stay in sync.
 */
export const MARBLE_RADIUS = 0.18;

/** Density constant chosen so a baseline 0.18 marble weighs the original 0.05. */
const MARBLE_DENSITY = 0.05 / ((4 / 3) * Math.PI * Math.pow(MARBLE_RADIUS, 3));

export const createMarbleBody = (
  world: CANNON.World,
  position: { x: number; y: number; z: number },
  radius: number = MARBLE_RADIUS,
): CANNON.Body => {
  const shape = new CANNON.Sphere(radius);
  // Mass scales with volume. Holding mass constant while shrinking the radius
  // would make late-game marbles behave like lead shot — they'd punch through
  // contact constraints and tunnel out of the vessel.
  const body = new CANNON.Body({
    mass: MARBLE_DENSITY * (4 / 3) * Math.PI * Math.pow(radius, 3),
    shape,
    material: (world as unknown as { _marbleMaterial: CANNON.Material })._marbleMaterial,
    linearDamping: 0.05,
    angularDamping: 0.1,
    allowSleep: true,
    sleepSpeedLimit: 0.05,
    sleepTimeLimit: 0.5,
  });
  body.position.set(position.x, position.y, position.z);
  world.addBody(body);
  return body;
};

export const attachWallMaterial = (world: CANNON.World, body: CANNON.Body): void => {
  body.material = (world as unknown as { _wallMaterial: CANNON.Material })._wallMaterial;
};
