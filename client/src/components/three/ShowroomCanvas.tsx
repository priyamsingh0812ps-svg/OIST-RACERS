import { Suspense, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  ContactShadows,
  Environment,
  Lightformer,
  MeshReflectorMaterial,
  OrbitControls,
  Sparkles,
} from '@react-three/drei';
import * as THREE from 'three';
import { VEHICLE_CATALOG } from '@oist-racers/shared';
import { useGameStore, type CameraAnglePreset } from '../../state/useGameStore';
import { PreviewCarModel } from './PreviewCarModel';

const CAMERA_PRESETS: Record<CameraAnglePreset, [number, number, number]> = {
  hero: [4.2, 1.85, 4.7],
  front: [0.3, 1.45, 5.4],
  side: [5.5, 1.4, 0.1],
  rear: [-2.6, 1.65, -4.9],
};

function CameraRig() {
  const { camera } = useThree();
  const currentScreen = useGameStore((s) => s.currentScreen);
  const cameraPreset = useGameStore((s) => s.cameraPreset);
  const garageCustomizeOpen = useGameStore((s) => s.garageCustomizeOpen);
  const targetPos = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    // Only auto-lerp camera when on non-orbit screens or right after preset selection
    if (currentScreen === 'menu') {
      targetPos.set(4.3, 1.75, 4.9);
      camera.position.lerp(targetPos, Math.min(1, delta * 2.5));
      camera.lookAt(-0.45, 0.65, 0);
    } else if (currentScreen === 'race-preview') {
      targetPos.set(0, 2.05, -5.8);
      camera.position.lerp(targetPos, Math.min(1, delta * 3));
      camera.lookAt(0, 0.85, 2);
    } else if (currentScreen === 'garage') {
      const preset = CAMERA_PRESETS[cameraPreset];
      const xOffset = garageCustomizeOpen ? -0.9 : 0;
      targetPos.set(preset[0] + xOffset, preset[1], preset[2]);
      // Gentle transition toward preset when customize panel toggles
      if (garageCustomizeOpen) {
        camera.position.lerp(targetPos, Math.min(1, delta * 2));
      }
    }
  });

  return null;
}

function ShowroomStage({ onInitialCarReady }: { onInitialCarReady?: () => void }) {
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const customizationsByCar = useGameStore((s) => s.customizationsByCar);
  const currentScreen = useGameStore((s) => s.currentScreen);
  const autoRotateShowroom = useGameStore((s) => s.autoRotateShowroom);
  const settings = useGameStore((s) => s.settings);
  const isGarage = currentScreen === 'garage';

  const carGroupRef = useRef<THREE.Group>(null);
  const spec = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];
  const customization = customizationsByCar[spec.id] ?? spec.defaultCustomization;

  useFrame((_, delta) => {
    if (!carGroupRef.current) return;
    if (currentScreen === 'menu') {
      carGroupRef.current.rotation.y += delta * 0.22;
    } else if (currentScreen === 'garage' && autoRotateShowroom) {
      carGroupRef.current.rotation.y += delta * 0.28;
    } else if (currentScreen === 'race-preview') {
      carGroupRef.current.rotation.y = THREE.MathUtils.lerp(
        carGroupRef.current.rotation.y,
        0,
        Math.min(1, delta * 4)
      );
    }
  });

  const isMenu = currentScreen === 'menu';
  const isRacePreview = currentScreen === 'race-preview';
  const stageOffsetX = isMenu ? 0.85 : 0;
  const isRedTheme = isMenu || isGarage;

  return (
    <>
      {!isMenu && (
        <>
          <color attach="background" args={[isGarage ? '#10070d' : '#12243c']} />
          <fog attach="fog" args={[isGarage ? '#10070d' : '#12243c', 16, 42]} />
        </>
      )}

      {/* Studio & Neon Accent Lighting */}
      <ambientLight intensity={isMenu ? 0.65 : 0.7} color={isRedTheme ? '#ffe4e6' : '#cfe6ff'} />
      <directionalLight
        position={[6, 8, 5]}
        intensity={isMenu ? 2.3 : 2.1}
        color="#f8fafc"
        castShadow={settings.shadowsEnabled}
        shadow-mapSize={[1024, 1024]}
      />
      <spotLight position={[-6, 5, 4]} intensity={34} angle={0.5} penumbra={0.8} color={isRedTheme ? '#ff2a4d' : '#00d8ff'} />
      <spotLight position={[5, 4, -6]} intensity={30} angle={0.55} penumbra={0.8} color={isRedTheme ? '#991b1b' : '#ff2a6d'} />
      {isMenu && (
        <pointLight position={[stageOffsetX, 0.35, 0]} intensity={3.2} distance={7.5} color="#ff1e38" />
      )}

      {/* Offline procedural HDRI studio reflections */}
      <Environment
        background={false}
        frames={1}
        resolution={settings.reflectionsEnabled ? 256 : 128}
        environmentIntensity={settings.reflectionsEnabled ? 1.05 : 0.75}
      >
          <group rotation={[-Math.PI / 3, 0, 0]}>
            <Lightformer
              form="rect"
              intensity={3}
              color="#38bdf8"
              scale={[8, 2, 1]}
              position={[0, 5, -4]}
            />
            <Lightformer
              form="rect"
              intensity={2.4}
              color="#ffffff"
              scale={[10, 1.5, 1]}
              position={[0, 6, 3]}
            />
            <Lightformer
              form="rect"
              intensity={2.2}
              color="#fb7185"
              scale={[6, 1.5, 1]}
              position={[-5, 3, 0]}
            />
          </group>
      </Environment>

      {/* Car Turntable Group */}
      <group
        ref={carGroupRef}
        position={[stageOffsetX, 0, 0]}
      >
        <Suspense fallback={null}>
          <PreviewCarModel
            spec={spec}
            customization={customization}
            spinWheels={isRacePreview}
            castShadow={settings.shadowsEnabled}
            onReady={onInitialCarReady}
          />
        </Suspense>
      </group>

      {/* Futuristic Circular Turntable Platform */}
      <group position={[stageOffsetX, 0, 0]}>
        <mesh position={[0, -0.025, 0]} receiveShadow>
          <cylinderGeometry args={[3.45, 3.65, 0.06, 64]} />
          <meshStandardMaterial color={isRedTheme ? '#14080d' : '#1a2a44'} roughness={0.35} metalness={0.65} />
        </mesh>
        {isMenu && (
          <mesh position={[0, -0.06, 0]} receiveShadow>
            <cylinderGeometry args={[3.85, 4.05, 0.04, 64]} />
            <meshStandardMaterial color="#0b0508" roughness={0.5} metalness={0.7} />
          </mesh>
        )}
        <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.38, 3.47, 64]} />
          <meshBasicMaterial
            color={customization.underglowEnabled ? customization.underglowColor : isRedTheme ? '#ff1e38' : '#00d8ff'}
          />
        </mesh>
        {isMenu && (
          <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.55, 2.6, 64]} />
            <meshBasicMaterial color="#ff4d6d" transparent opacity={0.55} />
          </mesh>
        )}
      </group>

      {/* Studio Floor: transparent shadow receiver on Home Menu so video background shines through */}
      {isMenu ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.055, 0]} receiveShadow>
          <planeGeometry args={[48, 48]} />
          <shadowMaterial transparent opacity={0.45} />
        </mesh>
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.055, 0]} receiveShadow>
          <planeGeometry args={[48, 48]} />
          {settings.reflectionsEnabled ? (
            <MeshReflectorMaterial
              blur={[260, 80]}
              resolution={512}
              mixBlur={0.9}
              mixStrength={22}
              roughness={0.6}
              depthScale={1}
              minDepthThreshold={0.4}
              maxDepthThreshold={1.4}
              color={isGarage ? '#130b10' : '#1a2740'}
              metalness={0.65}
              mirror={0.45}
            />
          ) : (
            <meshStandardMaterial color={isGarage ? '#130b10' : '#1a2740'} roughness={0.72} metalness={0.2} />
          )}
        </mesh>
      )}

      {settings.shadowsEnabled && (
        <ContactShadows
          position={[stageOffsetX, 0.002, 0]}
          opacity={0.7}
          scale={10}
          blur={1.8}
          far={4}
        />
      )}

      {settings.particlesEnabled && (
        <Sparkles
          count={isMenu ? 32 : 45}
          scale={[12, 4, 12]}
          size={1.6}
          speed={0.35}
          opacity={0.45}
          color={isRedTheme ? '#ff2a4d' : '#38bdf8'}
        />
      )}

      <CameraRig />

      {(currentScreen === 'garage' || currentScreen === 'race-preview') && (
        <OrbitControls
          enablePan={false}
          minDistance={3.4}
          maxDistance={8.5}
          minPolarAngle={0.25}
          maxPolarAngle={Math.PI / 2 - 0.06}
        />
      )}
    </>
  );
}

export function ShowroomCanvas({
  onCanvasReady,
  onInitialCarReady,
}: {
  onCanvasReady?: () => void;
  onInitialCarReady?: () => void;
}) {
  const currentScreen = useGameStore((s) => s.currentScreen);
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);
  const shadowsEnabled = useGameStore((s) => s.settings.shadowsEnabled);
  const isMenu = currentScreen === 'menu';

  const dpr: [number, number] =
    graphicsQuality === 'low' ? [1, 1] : graphicsQuality === 'medium' ? [1, 1.25] : [1, 1.75];

  return (
    <div className="fixed inset-0 z-0 pointer-events-auto bg-[#07040a]">
      {isMenu && (
        <>
          <video
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 h-full w-full object-cover will-change-transform"
          >
            <source src="/videos/home_bg.mp4.mp4" type="video/mp4" />
            <source src="/videos/home-bg.mp4" type="video/mp4" />
          </video>
          {/* Dark crimson-tinted vignette for left nav contrast and showroom depth */}
          <div className="pointer-events-none fixed inset-0 bg-gradient-to-r from-[#080306]/85 via-[#090408]/35 to-[#080306]/65" />
          <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_60%_55%,rgba(225,29,72,0.14)_0%,transparent_55%)]" />
        </>
      )}
      <Canvas
        onCreated={onCanvasReady}
        shadows={shadowsEnabled}
        dpr={dpr}
        camera={{ position: [4.5, 1.8, 4.9], fov: 42, near: 0.1, far: 100 }}
        gl={{
          alpha: true,
          antialias: graphicsQuality !== 'low',
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.18,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
      >
        <ShowroomStage onInitialCarReady={onInitialCarReady} />
      </Canvas>
      {/* Subtle cinematic vignette overlay */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_65%_45%,transparent_40%,rgba(8,14,28,0.18)_100%)]" />
    </div>
  );
}
