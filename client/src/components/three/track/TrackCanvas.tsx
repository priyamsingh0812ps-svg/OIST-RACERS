import { Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Physics } from '@react-three/rapier';
import type { RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { VEHICLE_GRAVITY_ABS } from '../../../engine/rapierVehicleMath';
import { VEHICLE_CATALOG, type GameModeId, type RoomPublicState } from '@oist-racers/shared';
import type { AiDifficulty } from '../../../engine/aiDriver';
import type { TelemetrySnapshot, TrackCameraMode } from '../../../engine/drivingController';
import {
  getRaceModeRule,
  type RaceFinishSummary,
  type RacePhase,
  type RaceRuntimeState,
} from '../../../engine/raceModes';
import { getTrackDataset } from '../../../maps/harborCircuitData';
import { useGameStore } from '../../../state/useGameStore';
import { AiRivalCars, type AiRivalProgress } from './AiRivalCars';
import { HarborCircuitEnvironment } from './HarborCircuitEnvironment';
import { RapierVehicle } from './RapierVehicle';
import { RemotePlayerCars } from './RemotePlayerCars';
import { AlpineGrandTourEnvironment } from './AlpineGrandTourEnvironment';
import type { PlayerVisualSample } from './alpine/AlpineParticleSystem';
import { OffRoadEnvironment } from './OffRoadEnvironment';
import { GlbRaceEnvironment } from './GlbRaceEnvironment';
import { getAtmosphere } from './atmosphere';

interface TrackCanvasProps {
  trackId: string;
  modeId: GameModeId;
  selectedLaps: number;
  aiDifficulty: AiDifficulty;
  savedBestLapMs: number | null;
  cameraMode: TrackCameraMode;
  paused: boolean;
  resetSignal: number;
  multiplayerRoom?: RoomPublicState | null;
  localPlayerId?: string | null;
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
  onRaceUpdate: (raceState: RaceRuntimeState) => void;
  onAiMapUpdate: (rivals: AiRivalProgress[]) => void;
  onRecordBestLap: (lapMs: number) => void;
  onRaceFinish: (summary: RaceFinishSummary) => void;
}

function Rainfall({ count }: { count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { camera } = useThree();
  const drops = useMemo(() => Array.from({ length: count }, (_, i) => ({
    x: Math.sin(i * 127.1) * 30,
    y: (i * 17.13) % 28,
    z: Math.cos(i * 311.7) * 34,
    phase: (i * 0.37) % 1,
  })), [count]);
  useFrame((_, delta) => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      drop.y -= delta * 28;
      if (drop.y < -2) drop.y = 24 + drop.phase * 12;
      dummy.position.set(camera.position.x + drop.x, camera.position.y + drop.y, camera.position.z + drop.z);
      dummy.rotation.z = 0.12;
      dummy.scale.set(1, 0.8 + drop.phase * 0.6, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
    <cylinderGeometry args={[0.012, 0.012, 0.42, 4]} />
    <meshBasicMaterial color="#b8d5e8" transparent opacity={0.42} depthWrite={false} />
  </instancedMesh>;
}

function PlayablePhysicsScene({
  trackId,
  modeId,
  selectedLaps,
  aiDifficulty,
  savedBestLapMs,
  cameraMode,
  paused,
  resetSignal,
  multiplayerRoom = null,
  localPlayerId = null,
  onTelemetry,
  onRaceUpdate,
  onAiMapUpdate,
  onRecordBestLap,
  onRaceFinish,
}: TrackCanvasProps) {
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const customizationsByCar = useGameStore((s) => s.customizationsByCar);
  const settings = useGameStore((s) => s.settings);
  const dataset = useMemo(() => getTrackDataset(trackId), [trackId]);
  const atmosphere = useMemo(
    () => getAtmosphere(dataset.theme, settings.environmentWeather, settings.environmentTime),
    [dataset, settings.environmentWeather, settings.environmentTime]
  );

  const [activeCheckpoint, setActiveCheckpoint] = useState(1);
  const [racePhase, setRacePhase] = useState<RacePhase>('countdown');
  const [countdownTick, setCountdownTick] = useState(3);
  const aiProgressRef = useRef<AiRivalProgress[]>([]);
  const playerSampleRef = useRef<PlayerVisualSample>({
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    speedMs: 0,
    isDrifting: false,
    isBoosting: false,
    isBraking: false,
    throttle: false,
  });
  const playerBodyRef = useRef<RapierRigidBody | null>(null);

  const spec = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];
  const customization = customizationsByCar[spec.id] ?? spec.defaultCustomization;
  const modeRule = useMemo(() => getRaceModeRule(modeId), [modeId]);
  const totalLaps = modeId === 'solo' ? Math.max(1, selectedLaps) : modeRule.totalLaps;
  const isMultiplayer = Boolean(multiplayerRoom);
  const mpMe = multiplayerRoom?.players.find((p) => p.playerId === localPlayerId);
  const effectiveCheckpoint = isMultiplayer ? (mpMe?.nextCheckpoint ?? 1) : activeCheckpoint;
  const effectiveCountdown = isMultiplayer ? (multiplayerRoom?.countdownTick ?? 0) : countdownTick;
  const effectivePhase: RacePhase = isMultiplayer
    ? multiplayerRoom?.phase === 'racing'
      ? 'racing'
      : multiplayerRoom?.phase === 'finished'
        ? 'finished'
        : 'countdown'
    : racePhase;

  const handlePhaseChange = useCallback((phase: RacePhase, tick: number) => {
    setRacePhase(phase);
    setCountdownTick(tick);
  }, []);

  const handleAiProgress = useCallback(
    (rivals: AiRivalProgress[]) => {
      aiProgressRef.current = rivals;
      onAiMapUpdate(rivals);
    },
    [onAiMapUpdate]
  );

  return (
    <>
      {/* Scene-level background and fog must attach to the Three.js Scene.
          Putting these inside HarborCircuitEnvironment's group leaves the
          renderer with its default black background. */}
      <color attach="background" args={[atmosphere.sky]} />
      <fog
        attach="fog"
        args={[
          atmosphere.fog,
          dataset.theme.fogNear * dataset.worldScale,
          settings.graphicsQuality === 'low'
            ? 520 * dataset.worldScale
            : dataset.theme.fogFar * dataset.worldScale * atmosphere.fogFarScale,
        ]}
      />

      <Environment
        background={false}
        frames={1}
        resolution={settings.reflectionsEnabled ? 256 : 128}
        environmentIntensity={settings.environmentTime === 'night'
          ? settings.reflectionsEnabled ? 0.58 : 0.4
          : settings.reflectionsEnabled ? 0.95 : 0.7}
      >
          <Lightformer
            form="ring"
            intensity={settings.environmentTime === 'night' ? 3 : 12}
            color="#e8f2ff"
            scale={18}
            position={[0, 14, 0]}
          />
          <Lightformer
            form="rect"
            intensity={settings.environmentTime === 'night' ? 2.5 : 8}
            color="#9ec9ff"
            scale={[28, 12, 1]}
            position={[0, 10, -16]}
          />
          <Lightformer
            form="rect"
            intensity={3.2}
            color="#38bdf8"
            scale={[14, 3, 1]}
            position={[0, 8, -6]}
          />
          <Lightformer
            form="rect"
            intensity={2.4}
            color="#fb7185"
            scale={[10, 2, 1]}
            position={[-6, 5, 4]}
          />
      </Environment>

      <Suspense fallback={null}>
        <Physics gravity={[0, -VEHICLE_GRAVITY_ABS, 0]} timeStep={1 / 60} paused={isMultiplayer ? false : paused}>
          {dataset.id === 'angel-valley' ? (
            <GlbRaceEnvironment
              dataset={dataset}
              assetUrl={'/maps/burnout_revenge_angel_valley_track.glb'}
              activeCheckpointIndex={effectiveCheckpoint}
              countdownTick={effectiveCountdown}
            />
          ) : dataset.id === 'off-roading' ? (
            <OffRoadEnvironment
              dataset={dataset}
              shadowsEnabled={settings.shadowsEnabled}
              activeCheckpointIndex={effectiveCheckpoint}
              countdownTick={effectiveCountdown}
            />
          ) : dataset.id === 'alpine-grand-tour' ? (
            <AlpineGrandTourEnvironment
              dataset={dataset}
              graphicsQuality={settings.graphicsQuality}
              shadowsEnabled={settings.shadowsEnabled}
              reflectionsEnabled={settings.reflectionsEnabled}
              particlesEnabled={settings.particlesEnabled}
              weather={settings.environmentWeather}
              timeOfDay={settings.environmentTime}
              activeCheckpointIndex={effectiveCheckpoint}
              countdownTick={effectiveCountdown}
              paused={isMultiplayer ? false : paused}
              playerSampleRef={playerSampleRef}
            />
          ) : (
            <HarborCircuitEnvironment
              dataset={dataset}
              graphicsQuality={settings.graphicsQuality}
              shadowsEnabled={settings.shadowsEnabled}
              reflectionsEnabled={settings.reflectionsEnabled}
              weather={settings.environmentWeather}
              timeOfDay={settings.environmentTime}
              activeCheckpointIndex={effectiveCheckpoint}
              countdownTick={effectiveCountdown}
              isDragMode={modeId === 'drag'}
            />
          )}

          <RapierVehicle
            dataset={dataset}
            spec={spec}
            customization={customization}
            modeId={modeId}
            selectedLaps={selectedLaps}
            savedBestLapMs={savedBestLapMs}
            controlSettings={settings}
            shadowsEnabled={settings.shadowsEnabled}
            cameraMode={cameraMode}
            paused={isMultiplayer ? false : paused}
            resetSignal={resetSignal}
            masterVolume={settings.masterVolume}
            sfxVolume={settings.sfxVolume}
            aiProgressRef={aiProgressRef}
            playerSampleRef={playerSampleRef}
            collisionBodyRef={playerBodyRef}
            multiplayerRoom={multiplayerRoom}
            localPlayerId={localPlayerId}
            onPhaseChange={handlePhaseChange}
            onCheckpointChange={setActiveCheckpoint}
            onTelemetry={onTelemetry}
            onRaceUpdate={onRaceUpdate}
            onRecordBestLap={onRecordBestLap}
            onRaceFinish={onRaceFinish}
          />
        </Physics>
      </Suspense>

      {settings.environmentWeather === 'rain' && settings.environmentTime !== 'night' && (
        <Rainfall count={settings.graphicsQuality === 'ultra' ? 360 : settings.graphicsQuality === 'high' ? 220 : settings.graphicsQuality === 'medium' ? 100 : 45} />
      )}

      {isMultiplayer && multiplayerRoom ? (
        <RemotePlayerCars
          players={multiplayerRoom.players}
          localPlayerId={localPlayerId}
          dataset={dataset}
          modeId={multiplayerRoom.settings.modeId}
          shadowsEnabled={settings.shadowsEnabled}
          playerBodyRef={playerBodyRef}
        />
      ) : (
        <AiRivalCars
          dataset={dataset}
          modeId={modeId}
          aiCount={modeRule.aiCount}
          totalLaps={totalLaps}
          aiDifficulty={aiDifficulty}
          racePhase={effectivePhase}
          paused={paused}
          resetSignal={resetSignal}
          shadowsEnabled={settings.shadowsEnabled}
          playerSampleRef={playerSampleRef}
          playerBodyRef={playerBodyRef}
          onAiProgress={handleAiProgress}
        />
      )}

      {cameraMode === 'orbit' && (
        <OrbitControls
          target={[
            dataset.startTransform.position[0],
            dataset.startTransform.position[1] + 1,
            dataset.startTransform.position[2],
          ]}
          minDistance={5}
          maxDistance={260 * dataset.worldScale}
          maxPolarAngle={Math.PI / 2 - 0.05}
        />
      )}
    </>
  );
}

export function TrackCanvas(props: TrackCanvasProps) {
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);
  const shadowsEnabled = useGameStore((s) => s.settings.shadowsEnabled);

  const dpr: [number, number] =
    graphicsQuality === 'low' ? [1, 1] : graphicsQuality === 'medium' ? [1, 1.25] : [1, 1.6];

  return (
    <div className="fixed inset-0 z-0 pointer-events-auto">
      <Canvas
        shadows={shadowsEnabled}
        dpr={dpr}
        camera={{ position: [-30, 4, -145], fov: 56, near: 0.2, far: (props.trackId === 'alpine-grand-tour' ? 1800 : 1400) * getTrackDataset(props.trackId).worldScale }}
        onCreated={({ gl }) => {
          gl.shadowMap.type = THREE.PCFSoftShadowMap;
          gl.shadowMap.enabled = shadowsEnabled;
        }}
        gl={{
          antialias: graphicsQuality !== 'low',
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
      >
        <PlayablePhysicsScene {...props} />
      </Canvas>
    </div>
  );
}
