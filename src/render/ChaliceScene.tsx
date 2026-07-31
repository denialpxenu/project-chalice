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
  cameraDistance?: number;
};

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
export function ChaliceScene({ cameraDistance = 4.8 }: ChaliceSceneProps) {
  const config = useGameStore((s) => s.config);
  const volume = useGameStore((s) => s.volume);
  const marbleBodies = useGameStore((s) => s.marbleBodies);
  // Pedestal sits on the floor; vessel rests on top of pedestal.
  // MUST match CHALICE_BOTTOM_Y_OFFSET in store.ts. Do not change.
  const pedestalHeight = 0.6;
  const chaliceY = pedestalHeight + 0.08; // == 0.68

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
        position: [cameraDistance * 0.55, cameraDistance * 0.5, cameraDistance * 0.75],
        fov: 35,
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
        target={[0, chaliceY + config.height / 2, 0]}
        enableDamping
        dampingFactor={0.1}
      />
    </Canvas>
  );
}
