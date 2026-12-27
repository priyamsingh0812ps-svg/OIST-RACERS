import { Suspense, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { VEHICLE_CATALOG, type GameModeId } from '@oist-racers/shared';
import {
  createAiGridRoster,
  constrainAiRacerToTrack,
  stepAiRacer,
  type AiDifficulty,
  type AiRacerState,
  type ObstacleCarSample,
} from '../../../engine/aiDriver';
import type { RacePhase } from '../../../engine/raceModes';
import { findNearestTrackPoint, type TrackDataset } from '../../../maps/harborCircuitData';
import { PreviewCarModel } from '../PreviewCarModel';
import { computeVehicleImpactImpulse, getFootprintContact } from '../../../engine/vehicleCollisions';
import { getTrackObstacles } from '../../../engine/trackObstacles';

const AI_CAR_ORDER = [0];

export interface AiRivalProgress {
  id: string;
  name: string;
  carName: string;
  progress: number;
  finished: boolean;
  finishTimeMs: number | null;
  x: number;
  z: number;
}

interface AiRivalCarsProps {
  dataset: TrackDataset;
  modeId: GameModeId;
  aiCount: number;
  totalLaps: number;
  aiDifficulty: AiDifficulty;
  racePhase: RacePhase;
  paused: boolean;
  resetSignal: number;
  shadowsEnabled: boolean;
  playerSampleRef: MutableRefObject<{ x: number; z: number; speedMs: number }>;
  playerBodyRef: MutableRefObject<RapierRigidBody | null>;
  onAiProgress: (rivals: AiRivalProgress[]) => void;
}

export function AiRivalCars({
  dataset,
  modeId,
  aiCount,
  totalLaps,
  aiDifficulty,
  racePhase,
  paused,
  resetSignal,
  shadowsEnabled,
  playerSampleRef,
  playerBodyRef,
  onAiProgress,
}: AiRivalCarsProps) {
  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const speedRefs = useMemo<MutableRefObject<number>[]>(
    () => Array.from({ length: aiCount }, () => ({ current: 0 })),
    [aiCount]
  );
  const steerRefs = useMemo<MutableRefObject<number>[]>(
    () => Array.from({ length: aiCount }, () => ({ current: 0 })),
    [aiCount]
  );
  const brakeRefs = useMemo<MutableRefObject<boolean>[]>(
    () => Array.from({ length: aiCount }, () => ({ current: false })),
    [aiCount]
  );

  const rivalsRef = useRef<AiRacerState[]>([]);
  const courseObstacles = useMemo(
    () => getTrackObstacles(dataset).map(({ id, x, z }) => ({ id, x, z, speedMs: 0 })),
    [dataset]
  );
  const obstacleSamples = useMemo<ObstacleCarSample[]>(() => [
    ...courseObstacles,
    { id: 'player', x: 0, z: 0, speedMs: 0 },
    ...Array.from({ length: aiCount }, (_, i) => ({ id: `ai-${i}`, x: 0, z: 0, speedMs: 0 })),
  ], [courseObstacles, aiCount]);
  const raceElapsedMsRef = useRef(0);
  const accumulator = useRef(0);

  // Reset AI grid onto starting boxes whenever race restarts, mode changes, or track changes
  useEffect(() => {
    raceElapsedMsRef.current = 0;
    const roster = createAiGridRoster(aiCount, modeId, dataset);
    rivalsRef.current = roster;

    roster.forEach((rv, idx) => {
      if (speedRefs[idx]) speedRefs[idx].current = 0;
      if (steerRefs[idx]) steerRefs[idx].current = 0;
      if (brakeRefs[idx]) brakeRefs[idx].current = false;

      const grp = groupRefs.current[idx];
      if (grp) {
        const nearest = findNearestTrackPoint(
          rv.x, rv.z, dataset,
          dataset.id === 'angel-valley' || dataset.id === 'moscow-circuit' ? rv.waypointIdx : undefined,
          dataset.id === 'moscow-circuit' ? 8 : 48,
        );
        grp.position.set(rv.x, nearest.sample.position.y + 0.04, rv.z);
        grp.rotation.set(-Math.asin(nearest.sample.tangent.y), rv.yaw, 0);
      }
    });

    onAiProgress(
      roster.map((rv) => ({
        id: rv.id,
        name: rv.name,
        carName: rv.carName,
        progress: modeId === 'drag' ? rv.dragDistanceMeters : rv.splineT > 0.9 ? rv.splineT - 1 : rv.splineT,
        finished: false,
        finishTimeMs: null,
        x: rv.x,
        z: rv.z,
      }))
    );
  }, [resetSignal, modeId, aiCount, dataset, speedRefs, steerRefs, brakeRefs, onAiProgress]);

  useFrame((_, delta) => {
    if (aiCount === 0) return;
    const clampedDt = Math.min(delta, 0.05);

    if (racePhase === 'racing' && !paused) {
      raceElapsedMsRef.current += clampedDt * 1000;

      const playerObstacle = obstacleSamples[courseObstacles.length];
      playerObstacle.x = playerSampleRef.current.x;
      playerObstacle.z = playerSampleRef.current.z;
      playerObstacle.speedMs = playerSampleRef.current.speedMs;
      for (let i = 0; i < rivalsRef.current.length; i++) {
        const rv = rivalsRef.current[i];
        const obstacle = obstacleSamples[courseObstacles.length + 1 + i];
        obstacle.x = rv.x;
        obstacle.z = rv.z;
        obstacle.speedMs = rv.speedMs;
        obstacle.waypointIdx = rv.waypointIdx;
      }

      for (let i = 0; i < rivalsRef.current.length; i++) {
        stepAiRacer(rivalsRef.current[i], clampedDt, {
          dataset,
          difficulty: aiDifficulty,
          modeId,
          totalLaps,
          raceTimeMs: raceElapsedMsRef.current,
          obstacles: obstacleSamples,
        });
      }

      // AI racers remain curve-driven, but contacts with the Rapier player body
      // are resolved as bounded impulses and XZ depenetration (never vertical).
      const player = playerBodyRef.current;
      if (player) {
        const playerMass = player.mass();
        for (let i = 0; i < rivalsRef.current.length; i++) {
          const rv = rivalsRef.current[i];
          const p = player.translation();
          const q = player.rotation();
          const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
          const pv = player.linvel();
          const contact = getFootprintContact({ x: p.x, z: p.z, yaw }, { x: rv.x, z: rv.z, yaw: rv.yaw });
          if (!contact) continue;
          const aiSpec = VEHICLE_CATALOG[AI_CAR_ORDER[i % AI_CAR_ORDER.length]];
          const impulse = computeVehicleImpactImpulse(pv, {
            x: rv.speedMs * Math.sin(rv.yaw), z: rv.speedMs * Math.cos(rv.yaw),
          }, { x: contact.normalX, z: contact.normalZ }, playerMass, aiSpec.weightKg);
          // Resolve the minimum translation vector in this update so rendered
          // AI meshes never remain visibly interpenetrating for several frames.
          const correction = contact.penetration + 0.02;
          const playerShare = aiSpec.weightKg / (playerMass + aiSpec.weightKg);
          const aiShare = playerMass / (playerMass + aiSpec.weightKg);
          player.setTranslation({ x: p.x - contact.normalX * correction * playerShare, y: p.y, z: p.z - contact.normalZ * correction * playerShare }, true);
          rv.x += contact.normalX * correction * aiShare;
          rv.z += contact.normalZ * correction * aiShare;
          if (impulse.x || impulse.z) {
            const relativeLongitudinal = (rv.x - p.x) * Math.sin(yaw) + (rv.z - p.z) * Math.cos(yaw);
            const relativeLateral = (rv.x - p.x) * Math.cos(yaw) - (rv.z - p.z) * Math.sin(yaw);
            const leverX = Math.abs(contact.normalZ) > Math.abs(contact.normalX)
              ? Math.sign(relativeLateral || 1) * 0.32 : 0;
            const leverZ = Math.abs(contact.normalX) >= Math.abs(contact.normalZ)
              ? Math.sign(relativeLongitudinal || 1) * 0.68 : 0;
            player.applyImpulseAtPoint(
              { x: -impulse.x, y: 0, z: -impulse.z },
              { x: p.x + leverX, y: p.y, z: p.z + leverZ },
              true,
            );
            const vx = rv.speedMs * Math.sin(rv.yaw) + impulse.x / aiSpec.weightKg;
            const vz = rv.speedMs * Math.cos(rv.yaw) + impulse.z / aiSpec.weightKg;
            rv.speedMs = Math.max(-4, Math.hypot(vx, vz));
            rv.yaw = Math.atan2(vx, vz) + contact.normalX * 0.025;
          }
        }
      }

      for (let i = 0; i < rivalsRef.current.length; i++) {
        const a = rivalsRef.current[i];
        const specA = VEHICLE_CATALOG[AI_CAR_ORDER[i % AI_CAR_ORDER.length]];
        for (let j = i + 1; j < rivalsRef.current.length; j++) {
          const b = rivalsRef.current[j];
          const contact = getFootprintContact({ x: a.x, z: a.z, yaw: a.yaw }, { x: b.x, z: b.z, yaw: b.yaw });
          if (!contact) continue;
          const specB = VEHICLE_CATALOG[AI_CAR_ORDER[j % AI_CAR_ORDER.length]];
          const correction = contact.penetration + 0.02;
          const invA = 1 / specA.weightKg, invB = 1 / specB.weightKg;
          const shareA = invA / (invA + invB), shareB = invB / (invA + invB);
          a.x -= contact.normalX * correction * shareA;
          a.z -= contact.normalZ * correction * shareA;
          b.x += contact.normalX * correction * shareB;
          b.z += contact.normalZ * correction * shareB;
          const impulse = computeVehicleImpactImpulse(
            { x: a.speedMs * Math.sin(a.yaw), z: a.speedMs * Math.cos(a.yaw) },
            { x: b.speedMs * Math.sin(b.yaw), z: b.speedMs * Math.cos(b.yaw) },
            { x: contact.normalX, z: contact.normalZ }, specA.weightKg, specB.weightKg,
          );
          if (impulse.x || impulse.z) {
            const avx = a.speedMs * Math.sin(a.yaw) - impulse.x / specA.weightKg;
            const avz = a.speedMs * Math.cos(a.yaw) - impulse.z / specA.weightKg;
            const bvx = b.speedMs * Math.sin(b.yaw) + impulse.x / specB.weightKg;
            const bvz = b.speedMs * Math.cos(b.yaw) + impulse.z / specB.weightKg;
            a.speedMs = Math.hypot(avx, avz); a.yaw = Math.atan2(avx, avz) - contact.normalX * 0.02;
            b.speedMs = Math.hypot(bvx, bvz); b.yaw = Math.atan2(bvx, bvz) + contact.normalX * 0.02;
          }
        }
      }

      // Collision separation above can push a kinematic rival beyond its
      // normal racing corridor. Resolve those impulses against the same
      // oriented road boundary before rendering the cars.
      for (const rival of rivalsRef.current) constrainAiRacerToTrack(rival, dataset);
    }

    rivalsRef.current.forEach((rv, idx) => {
      if (speedRefs[idx]) speedRefs[idx].current = paused || racePhase === 'countdown' ? 0 : rv.speedMs;
      if (steerRefs[idx]) steerRefs[idx].current = rv.steerAngle;
      if (brakeRefs[idx]) brakeRefs[idx].current = rv.isBraking || racePhase === 'countdown';

      const grp = groupRefs.current[idx];
      if (grp) {
        const nearest = findNearestTrackPoint(
          rv.x, rv.z, dataset,
          dataset.id === 'angel-valley' || dataset.id === 'moscow-circuit' ? rv.waypointIdx : undefined,
          dataset.id === 'moscow-circuit' ? 8 : 48,
        );
        grp.position.set(rv.x, nearest.sample.position.y + 0.04, rv.z);
        grp.rotation.set(-Math.asin(nearest.sample.tangent.y), rv.yaw, 0);
      }
    });

    accumulator.current += delta;
    if (accumulator.current >= 0.09) {
      accumulator.current = 0;
      onAiProgress(
        rivalsRef.current.map((rv) => {
          const normalizedT = rv.lap === 1 && rv.nextCheckpoint <= 1 && rv.splineT > 0.9 ? rv.splineT - 1 : rv.splineT;
          return {
            id: rv.id,
            name: rv.name,
            carName: rv.carName,
            progress: modeId === 'drag' ? rv.dragDistanceMeters : rv.lap - 1 + normalizedT,
            finished: rv.finished,
            finishTimeMs: rv.finishTimeMs,
            x: rv.x,
            z: rv.z,
          };
        })
      );
    }
  });

  if (aiCount === 0) return null;

  return (
    <group>
      {Array.from({ length: aiCount }).map((_, idx) => {
        const carIdx = AI_CAR_ORDER[idx % AI_CAR_ORDER.length];
        const spec = VEHICLE_CATALOG[carIdx];

        return (
          <group
            key={`ai-car-${idx}`}
            ref={(el) => {
              groupRefs.current[idx] = el;
            }}
          >
            <Suspense fallback={null}>
              <PreviewCarModel
                spec={spec}
                customization={spec.defaultCustomization}
                speedRef={speedRefs[idx]}
                steerAngleRef={steerRefs[idx]}
                isBrakingRef={brakeRefs[idx]}
                castShadow={shadowsEnabled}
              />
            </Suspense>
          </group>
        );
      })}
    </group>
  );
}
