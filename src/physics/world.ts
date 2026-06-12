import * as CANNON from 'cannon-es';
import type { ChaliceVolume } from '../game/fill';

/**
 * Build static cannon-es bodies representing the chalice interior.
 *
 * Strategy: a stacked set of "wall rings". Each ring is ONE rigid body
 * containing many small Box shapes arranged in a circle, each tangent
 * to the chalice wall at its slice. The body sits at the slice's Y
 * midpoint; the boxes are added as multi-shape children of that body.
 *
 * The chalice opens upward, so the wall radius grows from `bottomRadius`
 * at `bottomY` to `rimRadius` at `bottomY + height`.
 *
 * A solid disc at the base closes the bottom so marbles cannot fall through.
 */
export type ChaliceBodies = {
  rings: CANNON.Body[];
  base: CANNON.Body;
  all: CANNON.Body[];
};

const WALL_THICKNESS = 0.06;
const SEGMENTS_PER_RING = 28;

const newStaticBody = () => new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC });

export const buildChaliceBodies = (vol: ChaliceVolume, rings = 14): ChaliceBodies => {
  const ringHeight = vol.height / rings;
  const ringBodies: CANNON.Body[] = [];

  for (let i = 0; i < rings; i++) {
    const tCenter = (i + 0.5) / rings;
    const yCenter = vol.bottomY + tCenter * vol.height;

    const tBottom = i / rings;
    const tTop = (i + 1) / rings;
    const rB = vol.bottomRadius + (vol.rimRadius - vol.bottomRadius) * tBottom;
    const rT = vol.bottomRadius + (vol.rimRadius - vol.bottomRadius) * tTop;
    const rAvg = (rB + rT) / 2;

    const body = newStaticBody();
    body.position.set(0, yCenter, 0);

    // Place box shapes around the circumference, each tangent to the wall.
    for (let s = 0; s < SEGMENTS_PER_RING; s++) {
      const a = (s / SEGMENTS_PER_RING) * Math.PI * 2;
      // Position the box at the wall radius (so its inner face sits at rAvg).
      const innerR = rAvg;
      const boxCenterR = innerR + WALL_THICKNESS * 0.5;
      const px = Math.cos(a) * boxCenterR;
      const pz = Math.sin(a) * boxCenterR;

      // Arc length subtended by one segment at this radius
      const arcLen = (2 * Math.PI * boxCenterR) / SEGMENTS_PER_RING;
      // CANNON.Box uses half-extents. Inflate tangentially so adjacent
      // segments overlap slightly (no escape seams).
      const halfExtents = new CANNON.Vec3(
        WALL_THICKNESS * 0.5,        // radial thickness (X local)
        ringHeight * 0.55,           // vertical height (Y local) — slight overlap with neighbour rings
        arcLen * 0.6,                // tangential width (Z local) — slight overlap with neighbour boxes
      );
      const boxShape = new CANNON.Box(halfExtents);
      const offset = new CANNON.Vec3(px, 0, pz);
      // Orient the box so its X axis points outward (radial).
      const orient = new CANNON.Quaternion();
      orient.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), a);
      body.addShape(boxShape, offset, orient);
    }

    body.updateMassProperties();
    body.updateBoundingRadius();
    body.aabbNeedsUpdate = true;
    ringBodies.push(body);
  }

  // Base: a solid Box flat under the chalice opening, slightly larger than
  // the bottom radius so marbles can't sneak past the lowest ring edge.
  const baseBody = newStaticBody();
  baseBody.position.set(0, vol.bottomY - 0.04, 0);
  const baseShape = new CANNON.Box(
    new CANNON.Vec3(vol.bottomRadius + WALL_THICKNESS, 0.04, vol.bottomRadius + WALL_THICKNESS),
  );
  baseBody.addShape(baseShape);
  baseBody.updateMassProperties();
  baseBody.updateBoundingRadius();
  baseBody.aabbNeedsUpdate = true;

  return {
    rings: ringBodies,
    base: baseBody,
    all: [...ringBodies, baseBody],
  };
};

/**
 * Build a fresh physics world.
 *
 * - Gravity: -Y at 9.82 (real units; chalice is sized in roughly meter-scale)
 * - Broadphase: NaiveBroadphase (fine for <500 bodies)
 * - Step manually from useFrame at 1/60s with sub-steps.
 */
export const createWorld = (): CANNON.World => {
  const world = new CANNON.World();
  world.gravity.set(0, -9.82, 0);
  world.broadphase = new CANNON.NaiveBroadphase();
  world.allowSleep = true;
  // Tune solver for stable contacts on a compact stack of marbles
  (world.solver as unknown as { iterations: number }).iterations = 12;
  world.defaultContactMaterial.contactEquationStiffness = 1e8;
  world.defaultContactMaterial.contactEquationRelaxation = 3;

  const marbleMaterial = new CANNON.Material('marble');
  const wallMaterial = new CANNON.Material('wall');
  const marbleWall = new CANNON.ContactMaterial(marbleMaterial, wallMaterial, {
    friction: 0.15,
    restitution: 0.3,
  });
  const marbleMarble = new CANNON.ContactMaterial(marbleMaterial, marbleMaterial, {
    friction: 0.08,
    restitution: 0.2,
  });
  world.addContactMaterial(marbleWall);
  world.addContactMaterial(marbleMarble);
  (world as unknown as { _marbleMaterial: CANNON.Material })._marbleMaterial = marbleMaterial;
  (world as unknown as { _wallMaterial: CANNON.Material })._wallMaterial = wallMaterial;
  return world;
};

export const MARBLE_RADIUS = 0.08;

export const createMarbleBody = (
  world: CANNON.World,
  position: { x: number; y: number; z: number },
): CANNON.Body => {
  const shape = new CANNON.Sphere(MARBLE_RADIUS);
  const body = new CANNON.Body({
    mass: 0.05,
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
