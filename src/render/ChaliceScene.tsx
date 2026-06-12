import React from 'react';
import { Canvas } from '@react-three/fiber/native';
import { OrbitControls } from '@react-three/drei/native';
import { Chalice } from './Chalice';
import { Pedestal } from './Pedestal';
import { MarbleSwarm } from './MarbleSwarm';
import { PhysicsDriver } from './PhysicsDriver';
import { useGameStore } from '../state/store';

type ChaliceSceneProps = {
  cameraDistance?: number;
};

/**
 * Root 3D scene. Renders the chalice on a pedestal with off-axis lighting
 * and a freely rotatable camera.
 *
 * NOTE on touch handling:
 *   We deliberately set `enableZoom={false}` on OrbitControls because
 *   three-stdlib's pinch handler has a race condition under R3F-native's
 *   synthetic PointerEvent bridge — it intermittently reads the second
 *   pointer position before that pointer has been registered, throwing
 *   "Cannot read property 'x' of undefined". Single-finger rotate is
 *   stable. Zoom is exposed via the HUD's distance prop instead.
 */
export function ChaliceScene({ cameraDistance = 7.5 }: ChaliceSceneProps) {
  const config = useGameStore((s) => s.config);
  const marbleBodies = useGameStore((s) => s.marbleBodies);
  // Pedestal sits on the floor; chalice rests on top of pedestal.
  // MUST match CHALICE_BOTTOM_Y_OFFSET in store.ts.
  const pedestalHeight = 0.6;
  const chaliceY = pedestalHeight + 0.08; // == 0.68

  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      camera={{
        position: [cameraDistance * 0.55, cameraDistance * 0.5, cameraDistance * 0.75],
        fov: 35,
        near: 0.1,
        far: 100,
      }}
      style={{ flex: 1, backgroundColor: '#0B1220' }}
    >
      {/* Soft ambient */}
      <ambientLight intensity={0.35} color="#5B6B8A" />
      {/* Key light: off-axis from above-front-right */}
      <directionalLight
        position={[6, 8, 5]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[1024, 1024]}
        color="#EAF1FF"
      />
      {/* Rim light from behind-left for highlight on chalice */}
      <pointLight position={[-4, 2, -3]} intensity={0.6} color="#7DD3FC" />

      {/* Floor — catches shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <meshStandardMaterial color="#0F172A" metalness={0.2} roughness={0.9} />
      </mesh>

      <Pedestal position={[0, 0, 0]} height={pedestalHeight} />
      <Chalice
        position={[0, chaliceY, 0]}
        radius={config.radius}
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
