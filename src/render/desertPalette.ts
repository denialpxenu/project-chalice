/**
 * Shared palette + sun vector for the desert daylight scene.
 *
 * Kept in one place so drei's <Sky /> sun position, the directional key light,
 * and the scene fog colour can never drift out of agreement (a mismatched
 * fog/horizon colour is what makes the ground plane edge visible as a hard line).
 */

/** Warm mid-day sand. */
export const SAND_COLOR = '#E3C08D';
/** Slightly cooler / dustier sand for distant dune silhouettes. */
export const SAND_FAR_COLOR = '#D8B78A';
/** Pale atmospheric haze at the horizon — fog colour MUST match this. */
export const HORIZON_HAZE = '#D9DCC9';
/** Sky-blue used for the hemisphere bounce light. */
export const SKY_BOUNCE = '#9CC7EE';
/** Warm sunlight colour. */
export const SUNLIGHT_COLOR = '#FFF3DC';

/**
 * Sun direction (normalised-ish, scene units). High and off-axis front-right so
 * the pedestal casts a readable shadow across the sand instead of straight down.
 */
export const SUN_DIR: [number, number, number] = [0.55, 0.72, 0.42];

/** Distance the key light is placed along SUN_DIR. */
const KEY_LIGHT_DISTANCE = 14;

export const KEY_LIGHT_POSITION: [number, number, number] = [
  SUN_DIR[0] * KEY_LIGHT_DISTANCE,
  SUN_DIR[1] * KEY_LIGHT_DISTANCE,
  SUN_DIR[2] * KEY_LIGHT_DISTANCE,
];

/** drei <Sky /> wants the sun far away in the same direction. */
export const SKY_SUN_POSITION: [number, number, number] = [
  SUN_DIR[0] * 100,
  SUN_DIR[1] * 100,
  SUN_DIR[2] * 100,
];

/** Fog start/end in world units — tuned to hide the 140-unit ground plane edge. */
export const FOG_NEAR = 22;
export const FOG_FAR = 88;
