import * as THREE from 'three';

/**
 * Move the camera to a new radius from its target without changing its current
 * viewing direction. OrbitControls owns that direction after the player rotates.
 */
export function cameraPositionAtDistance(
  currentPosition: THREE.Vector3,
  target: THREE.Vector3,
  distance: number,
): THREE.Vector3 {
  const offset = currentPosition.clone().sub(target);
  if (offset.lengthSq() === 0) {
    throw new Error('Camera position must differ from its target');
  }
  return target.clone().add(offset.normalize().multiplyScalar(distance));
}
