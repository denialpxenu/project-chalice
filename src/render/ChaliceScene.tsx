import React from 'react';
import { Canvas } from '@react-three/fiber/native';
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
 * Fraction of frame height the subject (pedestal + vessel) should occupy.
 * 0.55 leaves sky above and sand below, so the desert setting reads.
 */
const FRAME_FILL = 0.55;

/** Never get closer than this, or the vessel clips the near plane on level 1. */
const MIN_FIT_DISTANCE = 3.4;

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
  const fovRad = (CAMERA_FOV * Math.PI) / 180;
  // Distance needed to fit `subjectHeight / FRAME_FILL` in view vertically.
  const fitDistance = subjectHeight / FRAME_FILL / (2 * Math.tan(fovRad / 2));
  const distance = Math.max(MIN_FIT_DISTANCE, fitDistance) * zoom;

  // Aim at the vessel's mid-body, biased slightly low so the pedestal and its
  // shadow on the sand stay in frame — that is what sells "standing in a desert".
  const lookAtY = chaliceY + config.height * 0.42;

  return (
    <Canvas
      shadows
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
        // Slightly above the rim looking gently down, so the player can see INTO
        // the vessel and read the fill level at a glance.
        position: [distance * 0.62, lookAtY + distance * 0.42, distance * 0.78],
        fov: CAMERA_FOV,
        near: 0.1,
        far: 200,
      }}
      style={{ flex: 1, backgroundColor: HORIZON_HAZE }}
    >
      {/* Atmospheric haze — colour MUST match the horizon so the floor edge
          disappears into the sky rather than cutting a hard line. */}
      <fog attach="fog" args={[HORIZON_HAZE, FOG_NEAR, FOG_FAR]} />

      {/* Clear-day sky dome */}
      <Sky
        distance={450000}
        sunPosition={SKY_SUN_POSITION}
        turbidity={2.2}
        rayleigh={0.9}
        mieCoefficient={0.006}
        mieDirectionalG={0.82}
      />

      {/* Sky/ground bounce: blue from above, warm sand reflection from below.
          This is what keeps shadowed marble from going muddy grey. */}
      <hemisphereLight args={[SKY_BOUNCE, SAND_COLOR, 0.85]} />

      {/* Sun — warm, high, off-axis so the pedestal casts a readable shadow
          across the sand instead of straight down. */}
      <directionalLight
        position={KEY_LIGHT_POSITION}
        intensity={3.1}
        color={SUNLIGHT_COLOR}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-camera-near={0.5}
        shadow-camera-far={40}
        shadow-bias={-0.0005}
      />

      {/* Desert ground + distant dune silhouettes */}
      <DesertFloor />
      <FarDunes />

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
