/**
 * HORIZON VISIBILITY GUARD
 * ------------------------
 * A build shipped where the desert was completely gone: the whole background was
 * flat sand, no sky and no dunes, so the scene read as a jar on a blank tan
 * field.
 *
 * Cause was pure geometry, not a rendering bug. The camera direction
 * (0.58, 0.46, 0.67) puts the camera 27.4 degrees above the look-at point, but
 * half of the 38 degree vertical FOV is only 19 degrees. Looking down 27.4
 * degrees with 19 degrees of upward reach leaves the horizon 8+ degrees ABOVE the
 * top edge of the frame, so the ground plane covers every pixel.
 *
 * Rule: camera elevation must stay meaningfully BELOW half the vertical FOV.
 */

const CAMERA_FOV = 38;

/** Mirrors the direction vector used by AutoFitCamera. */
const CAMERA_DIR = { x: 0.58, y: 0.19, z: 0.67 };

/** Downward viewing angle in degrees, measured from horizontal. */
function elevationDegrees(dir: { x: number; y: number; z: number }): number {
  const horizontal = Math.hypot(dir.x, dir.z);
  return (Math.atan2(dir.y, horizontal) * 180) / Math.PI;
}

describe('camera elevation vs horizon', () => {
  it('keeps the horizon inside the frame', () => {
    const elevation = elevationDegrees(CAMERA_DIR);
    const halfFov = CAMERA_FOV / 2;
    // Strictly less: at equality the horizon sits exactly on the top edge.
    expect(elevation).toBeLessThan(halfFov);
  });

  it('leaves real headroom so sky and dunes are visible, not a sliver', () => {
    const elevation = elevationDegrees(CAMERA_DIR);
    const halfFov = CAMERA_FOV / 2;
    // Horizon should sit within the upper ~2/3 of the frame, not hugging the edge.
    expect(halfFov - elevation).toBeGreaterThan(5);
  });

  it('still looks DOWN into the vessel (not a flat side-on view)', () => {
    // Some elevation is required or the player cannot see the fill level.
    expect(elevationDegrees(CAMERA_DIR)).toBeGreaterThan(5);
  });

  it('rejects the direction that shipped the all-sand frame', () => {
    // Regression: this is the exact vector that hid the desert.
    const bad = elevationDegrees({ x: 0.58, y: 0.46, z: 0.67 });
    expect(bad).toBeGreaterThan(CAMERA_FOV / 2);
  });
});
