import React from 'react';
import { Canvas, useThree } from '@react-three/fiber/native';
import * as THREE from 'three';
import { OrbitControls, Sky } from '@react-three/drei/native';
import { Chalice } from './Chalice';
import { Pedestal } from './Pedestal';
import { MarbleSwarm } from './MarbleSwarm';
import { PhysicsDriver } from './PhysicsDriver';
import { DesertFloor, FarDunes } from './DesertFloor';
import {
  HORIZON_HAZE,
  SKY_BOUNCE,
  SAND_COLOR,
  SUNLIGHT_COLOR,
  KEY_LIGHT_POSITION,
  SKY_SUN_POSITION,
  FOG_NEAR,
  FOG_FAR,
} from './desertPalette';
import { useGameStore } from '../state/store';
import { useSettingsStore } from '../state/settingsStore';
import { getQualityProfile, FLAT_SKY_COLOR } from './quality';

type ChaliceSceneProps = {
  /**
   * Multiplier on the auto-fit camera distance. 1 = auto-fit, <1 closer, >1
   * further. A multiplier (rather than an absolute distance) keeps framing
   * correct as the vessel grows every level.
   */
  zoom?: number;
};

/** Vertical field of view, degrees. Framing math depends on this. */
const CAMERA_FOV = 38;

/**
 * Fraction of frame the subject should occupy.
 * Height is the looser constraint; width must stay tighter because a portrait
 * phone's HORIZONTAL fov is far narrower than its vertical one.
 */
const FRAME_FILL_HEIGHT = 0.62;
const FRAME_FILL_WIDTH = 0.78;

/** Never get closer than this, or the vessel clips the near plane on level 1. */
const MIN_FIT_DISTANCE = 3.4;

/**
 * Auto-fit camera distance.
 *
 * Fits the subject on BOTH axes and takes the larger distance. Fitting only the
 * vertical FOV (the first attempt) cropped the vessel badly in portrait: at
 * level 5 height wanted 5.3 units but width needed 9.6, because a 38 degree
 * vertical FOV at a 0.48 aspect ratio is only ~19 degrees horizontally.
 *
 * Runs inside the Canvas so it can read the real viewport aspect rather than
 * assuming one.
 */
function AutoFitCamera({ zoom, subjectHeight, subjectWidth, lookAtY }: {
  zoom: number;
  subjectHeight: number;
  subjectWidth: number;
  lookAtY: number;
}) {
  const camera = useThree((s) => s.camera as THREE.PerspectiveCamera);
  const size = useThree((s) => s.size);

  React.useEffect(() => {
    const aspect = size.width / size.height;
    const vFov = (CAMERA_FOV * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);

    const distForHeight = subjectHeight / FRAME_FILL_HEIGHT / (2 * Math.tan(vFov / 2));
    const distForWidth = subjectWidth / FRAME_FILL_WIDTH / (2 * Math.tan(hFov / 2));
    const distance =
      Math.max(MIN_FIT_DISTANCE, distForHeight, distForWidth) * zoom;

    /**
     * VIEWING ANGLE — must keep the horizon on screen.
     *
     * The previous direction (0.58, 0.46, 0.67) gave a downward elevation of
     * atan(0.461 / 0.887) = 27.4 degrees. Half of the 38 degree vertical FOV is
     * only 19 degrees, so the horizon fell ABOVE the top of the frame and the
     * sand plane filled the entire background: no sky, no dunes, no desert. The
     * scene read as a jar on a blank tan field.
     *
     * Keeping elevation below ~13 degrees leaves the horizon comfortably inside
     * the upper part of the frame while still looking down into the vessel enough
     * to read the fill level.
     */
    const dir = new THREE.Vector3(0.58, 0.19, 0.67).normalize();
    camera.position.set(
      dir.x * distance,
      lookAtY + dir.y * distance,
      dir.z * distance
    );
    camera.aspect = aspect;
    camera.lookAt(0, lookAtY, 0);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height, zoom, subjectHeight, subjectWidth, lookAtY]);

  return null;
}

/**
 * Applies the quality tier's resolution scale.
 *
 * WHY NOT THE `dpr` CANVAS PROP: @react-three/fiber's NATIVE Canvas explicitly
 * omits `dpr` from its props type (`Omit<RenderProps, 'size' | 'dpr'>` in
 * native/Canvas.d.ts) because the drawing buffer is owned by expo-gl. The
 * imperative `setDpr` on the R3F store is the supported path on native.
 *
 * Fragment cost scales with the SQUARE of this value, so it is the cheapest
 * large win available on a fill-bound mobile GPU.
 */
function DprController({ dpr }: { dpr: [number, number] }) {
  const setDpr = useThree((s) => s.setDpr);
  React.useEffect(() => {
    // Use the upper bound: R3F treats a [min, max] tuple as a clamp range for
    // its own adaptive logic, but on native nothing drives that adaptation, so a
    // range would leave the resolution pinned at the default.
    setDpr(dpr[1]);
  }, [setDpr, dpr]);
  return null;
}

/**
 * Root 3D scene — a glass vessel on a marble pedestal, standing in open desert
 * under a clear midday sky.
 *
 * SKY: drei's <Sky /> is used. It does export from the /native entrypoint and its
 *   underlying three-stdlib shader is GLSL1 with no extension requirements
 *   (verified by tests/dreiNativeSky.probe.test.ts), so it links under expo-gl.
 *   Its sun position is driven from desertPalette.SKY_SUN_POSITION so the
 *   atmospheric scattering, the directional key light, and the fog colour can
 *   never drift apart.
 *
 * FOG: scene fog is set to HORIZON_HAZE and tuned to swallow the 140-unit ground
 *   plane edge before it becomes visible as a hard line. FarDunes give the fog
 *   something to fade out.
 *
 * NOTE on touch handling:
 *   We deliberately set `enableZoom={false}` on OrbitControls because
 *   three-stdlib's pinch handler has a race condition under R3F-native's
 *   synthetic PointerEvent bridge — it intermittently reads the second
 *   pointer position before that pointer has been registered, throwing
 *   "Cannot read property 'x' of undefined". Single-finger rotate is
 *   stable. Zoom is exposed via the HUD's distance prop instead.
 */
export function ChaliceScene({ zoom = 1 }: ChaliceSceneProps) {
  const config = useGameStore((s) => s.config);
  const volume = useGameStore((s) => s.volume);
  const marbleBodies = useGameStore((s) => s.marbleBodies);
  const quality = useSettingsStore((s) => s.quality);
  const profile = getQualityProfile(quality);
  // Pedestal sits on the floor; vessel rests on top of pedestal.
  // MUST match CHALICE_BOTTOM_Y_OFFSET in store.ts. Do not change.
  const pedestalHeight = 0.6;
  const chaliceY = pedestalHeight + 0.08; // == 0.68

  /**
   * FRAMING. The vessel grows every level, so a fixed camera distance eventually
   * either crops the vessel or leaves it a speck. Distance is derived from the
   * actual subject height (pedestal + vessel) using the vertical FOV, so the
   * subject occupies a consistent fraction of frame at every level.
   *
   * The shipped build used a flat 4.8 with an untracked default, which framed the
   * pedestal filling the lower half of the screen and hid the desert entirely.
   */
  const subjectHeight = chaliceY + config.height;
  // Widest thing that must stay in frame: the pedestal (0.95) or the vessel rim.
  const subjectWidth = 2 * Math.max(0.95, volume.rimRadius);

  // Aim at the vessel's mid-body, biased slightly low so the pedestal and its
  // shadow on the sand stay in frame — that is what sells "standing in a desert".
  const lookAtY = chaliceY + config.height * 0.42;

  return (
    <Canvas
      /**
       * `shadows` is keyed via a Canvas remount rather than toggled in place:
       * three allocates the shadow-map WebGLRenderTarget when the renderer is
       * constructed, so flipping the prop on a live renderer either leaves the
       * target allocated (low tier still paying for it) or leaves meshes
       * referencing a disposed one. Remounting is a visible one-frame blip that
       * only happens when the player taps the toggle, which is acceptable.
       */
      key={`gl-${quality}`}
      shadows={profile.shadows}
      /**
       * `antialias: false` DELIBERATELY.
       *
       * expo-gl exposes `renderbufferStorageMultisample` but throws
       * "EXGL: renderbufferStorageMultisample() isn't implemented yet!" when it
       * is called. Requesting MSAA pushes three toward multisampled render
       * targets, and the throw escapes the RAF loop and kills the process.
       * See src/render/glCapabilities.ts.
       */
      gl={{ antialias: false }}
      onCreated={(state) => {
        // Belt and braces: three reads this when sizing render targets. Forcing
        // 0 keeps any internal target non-multisampled even if a future
        // three/drei version tries to allocate one.
        try {
          (state.gl as unknown as { samples?: number }).samples = 0;
        } catch {
          /* non-fatal */
        }
      }}
      camera={{
        // Placeholder; AutoFitCamera sets the real position from the live aspect.
        position: [4, 4, 6],
        fov: CAMERA_FOV,
        near: 0.1,
        far: 200,
      }}
      style={{ flex: 1, backgroundColor: HORIZON_HAZE }}
    >
      {/* Atmospheric haze — colour MUST match the horizon so the floor edge
          disappears into the sky rather than cutting a hard line. */}
      <AutoFitCamera
        zoom={zoom}
        subjectHeight={subjectHeight}
        subjectWidth={subjectWidth}
        lookAtY={lookAtY}
      />
      <DprController dpr={profile.dpr} />

      <fog attach="fog" args={[HORIZON_HAZE, FOG_NEAR, FOG_FAR]} />

      {/* Clear-day sky. On the low tier the full-screen atmospheric scattering
          shader is swapped for a flat clear-sky background colour: same colour
          identity, a fraction of the per-pixel cost. */}
      {profile.atmosphericSky ? (
        <Sky
          distance={450000}
          sunPosition={SKY_SUN_POSITION}
          turbidity={2.2}
          rayleigh={0.9}
          mieCoefficient={0.006}
          mieDirectionalG={0.82}
        />
      ) : (
        <color attach="background" args={[FLAT_SKY_COLOR]} />
      )}

      {/* Sky/ground bounce: blue from above, warm sand reflection from below.
          This is what keeps shadowed marble from going muddy grey. */}
      <hemisphereLight args={[SKY_BOUNCE, SAND_COLOR, 0.85]} />

      {/* Sun — warm, high, off-axis so the pedestal casts a readable shadow
          across the sand instead of straight down. */}
      <directionalLight
        position={KEY_LIGHT_POSITION}
        intensity={3.1}
        color={SUNLIGHT_COLOR}
        castShadow={profile.shadows}
        shadow-mapSize={[profile.shadowMapSize, profile.shadowMapSize]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-camera-near={0.5}
        shadow-camera-far={40}
        shadow-bias={-0.0005}
      />

      {/* Desert ground + distant dune silhouettes. Dunes are the first thing to
          go on the low tier: they are pure background dressing that the fog
          mostly eats anyway. */}
      <DesertFloor />
      {profile.farDunes && <FarDunes />}

      <Pedestal position={[0, 0, 0]} height={pedestalHeight} radius={0.95} />
      <Chalice
        position={[0, chaliceY, 0]}
        radius={volume.rimRadius}
        height={config.height}
      />

      {/* Live marbles driven by cannon-es */}
      <PhysicsDriver />
      <MarbleSwarm bodies={marbleBodies} />

      {/* Rotatable camera. Touch-zoom disabled — see component comment. */}
      <OrbitControls
        enablePan={false}
        enableZoom={false}
        minPolarAngle={Math.PI / 8}      // can't look from straight down
        maxPolarAngle={Math.PI / 2.1}    // can't look from below floor
        target={[0, lookAtY, 0]}
        enableDamping
        dampingFactor={0.1}
      />
    </Canvas>
  );
}
