import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  CuboidCollider,
  RigidBody,
  useAfterPhysicsStep,
  useBeforePhysicsStep,
  useRapier,
  type RapierCollider,
  type RapierRigidBody,
} from '@react-three/rapier';
import * as THREE from 'three';
import {
  computeEffectiveStats,
  type GameModeId,
  type RoomPublicState,
  type VehicleCustomization,
  type VehicleSpec,
} from '@oist-racers/shared';
import { HALF_ROAD_WIDTH, findNearestTrackPoint, type TrackDataset } from '../../../maps/harborCircuitData';
import {
  applyOffRoadBoundaryConstraint,
  applyPredictedOffRoadBoundaryConstraint,
} from '../../../engine/offRoadCollision';
import { getMoscowRoadLayerPlan, moscowVehicleCollisionGroups } from '../../../engine/moscowRoadLayers';
import { audioEngine } from '../../../engine/audioEngine';
import { multiplayerClient } from '../../../network/multiplayerClient';
import { createNeutralDrivingInput, mergeDrivingInputs, type DrivingInputState, type TelemetrySnapshot, type TrackCameraMode, type VehicleInputAction } from '../../../engine/drivingController';
import {
  getRaceModeRule,
  getStartingGridSlot,
  stepRaceModeState,
  type RaceFinishSummary,
  type RacePhase,
  type RaceRuntimeState,
} from '../../../engine/raceModes';
import {
  computeGearAndRpm,
  computeNormalSuspensionForce,
  computeSuspensionForce,
  computeWheelTireForces,
  DEFAULT_WHEEL_CONFIG,
  VEHICLE_GRAVITY_ABS,
} from '../../../engine/rapierVehicleMath';
import type { AiRivalProgress } from './AiRivalCars';
import { PreviewCarModel } from '../PreviewCarModel';
import type { GameSettings } from '../../../state/useGameStore';

interface RapierVehicleProps {
  dataset: TrackDataset;
  spec: VehicleSpec;
  customization: VehicleCustomization;
  modeId: GameModeId;
  selectedLaps: number;
  savedBestLapMs: number | null;
  controlSettings: Pick<GameSettings, 'bindings' | 'inputDevice' | 'steeringSensitivity' | 'steeringResponse' | 'steeringAssist' | 'cameraSensitivity' | 'accelerationSensitivity' | 'brakeSensitivity' | 'driftAssistance' | 'driftAssist'>;
  shadowsEnabled: boolean;
  cameraMode: TrackCameraMode;
  paused: boolean;
  resetSignal: number;
  masterVolume: number;
  sfxVolume: number;
  aiProgressRef: MutableRefObject<AiRivalProgress[]>;
  playerSampleRef: MutableRefObject<{ x: number; z: number; speedMs: number }>;
  collisionBodyRef: MutableRefObject<RapierRigidBody | null>;
  multiplayerRoom?: RoomPublicState | null;
  localPlayerId?: string | null;
  onPhaseChange: (phase: RacePhase, countdownTick: number) => void;
  onCheckpointChange: (nextCheckpoint: number) => void;
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
  onRaceUpdate: (raceState: RaceRuntimeState) => void;
  onRecordBestLap: (lapMs: number) => void;
  onRaceFinish: (summary: RaceFinishSummary) => void;
}

const WHEEL_HARDPOINTS: [number, number, number][] = [
  [-0.86, 0.37, 1.38],
  [0.86, 0.37, 1.38],
  [-0.86, 0.37, -1.36],
  [0.86, 0.37, -1.36],
];
const RAY_ORIGIN_LIFT = 0.22;
const ANTI_ROLL_STIFFNESS = 9200;

export function RapierVehicle({
  dataset,
  spec,
  customization,
  modeId,
  selectedLaps,
  savedBestLapMs,
  controlSettings,
  shadowsEnabled,
  cameraMode,
  paused,
  resetSignal,
  masterVolume,
  sfxVolume,
  aiProgressRef,
  playerSampleRef,
  collisionBodyRef,
  multiplayerRoom = null,
  localPlayerId = null,
  onPhaseChange,
  onCheckpointChange,
  onTelemetry,
  onRaceUpdate,
  onRecordBestLap,
  onRaceFinish,
}: RapierVehicleProps) {
  const { world, rapier } = useRapier();
  const { camera } = useThree();

  const bodyRef = useRef<RapierRigidBody | null>(null);
  const colliderRef = useRef<RapierCollider | null>(null);
  const roadGroupsRef = useRef(0);
  const offRoadSampleHintRef = useRef(Math.floor(0.985 * dataset.samples.length));
  const inputRef = useRef<DrivingInputState>({
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    nitro: false,
    throttleAmount: 0,
    brakeAmount: 0,
    steerAmount: 0,
  });
  const touchInputRef = useRef<DrivingInputState>(createNeutralDrivingInput());
  const effectiveInputRef = useRef<DrivingInputState>(createNeutralDrivingInput());

  const effective = useMemo(
    () => computeEffectiveStats(spec, customization.upgrades),
    [spec, customization.upgrades]
  );

  const modeRule = useMemo(() => getRaceModeRule(modeId), [modeId]);
  const mpMe = multiplayerRoom?.players.find((p) => p.playerId === localPlayerId);
  const playerSlot = multiplayerRoom ? (mpMe?.gridSlot ?? 0) : modeId === 'solo' ? 5 : 0;
  const isMultiplayer = Boolean(multiplayerRoom);
  const mpRoomRef = useRef(multiplayerRoom);
  mpRoomRef.current = multiplayerRoom;
  const mpMeRef = useRef(mpMe);
  mpMeRef.current = mpMe;

  const raceStateRef = useRef<RaceRuntimeState>(
    modeRule.createInitialState({ selectedLaps, savedBestLapMs, dataset })
  );

  const wheelOffsetsRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const wheelHardpoints = spec.modelAsset?.wheelHardpoints ?? WHEEL_HARDPOINTS;
  const wheelSpeedRef = useRef(0);
  const steerAngleRef = useRef(0);
  const isBrakingRef = useRef(false);
  const isBoostingRef = useRef(false);
  const nitroRef = useRef(100);
  const isDriftingRef = useRef(false);
  const wallHitRef = useRef(false);
  const finishSentRef = useRef(false);
  const telemetryAccumulator = useRef(0);
  const engineAudioAccumulator = useRef(0);

  const scratch = useMemo(
    () => ({
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      worldUp: new THREE.Vector3(0, 1, 0),
      worldDown: new THREE.Vector3(0, -1, 0),
      forwardDir: new THREE.Vector3(),
      roadRight: new THREE.Vector3(),
      wheelWorldOrigin: new THREE.Vector3(),
      rayOrigin: new THREE.Vector3(),
      contactPoint: new THREE.Vector3(),
      contactNormal: new THREE.Vector3(),
      wheelForward: new THREE.Vector3(),
      wheelRight: new THREE.Vector3(),
      wheelVel: new THREE.Vector3(),
      totalForce: new THREE.Vector3(),
      antiRollTorque: new THREE.Vector3(),
      hitNormals: [
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 1, 0),
      ] as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3],
      camPos: new THREE.Vector3(),
      camLook: new THREE.Vector3(),
      cameraAim: new THREE.PerspectiveCamera(),
      euler: new THREE.Euler(),
      linVelVec: new THREE.Vector3(),
      angVelVec: new THREE.Vector3(),
      relPoint: new THREE.Vector3(),
    }),
    []
  );

  const initialGrid = useMemo(
    () => getStartingGridSlot(playerSlot, modeId, dataset),
    [playerSlot, modeId, dataset]
  );
  // Keep the whole vehicle on the procedural asphalt, inside the barrier boxes.
  const isProceduralCircuit = dataset.id === 'harbor-circuit' || dataset.id === 'coastal-expressway';
  const boundaryWidth = isProceduralCircuit ? HALF_ROAD_WIDTH : dataset.roadHalfWidth;
  const moscowPlan = useMemo(
    () => dataset.id === 'moscow-circuit' ? getMoscowRoadLayerPlan(dataset) : null,
    [dataset],
  );
  const initialRoadGroups = useMemo(() => {
    if (!moscowPlan) return undefined;
    const index = findNearestTrackPoint(initialGrid.position[0], initialGrid.position[2], dataset).sampleIndex;
    return moscowVehicleCollisionGroups(moscowPlan, index);
  }, [moscowPlan, initialGrid, dataset]);

  useEffect(() => () => audioEngine.stopVehicleEngine(), []);

  const startQuatArray = useMemo(() => {
    const q = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      initialGrid.yaw
    );
    return [q.x, q.y, q.z, q.w] as [number, number, number, number];
  }, [initialGrid.yaw]);

  // Reset vehicle & race state on Restart Race, track change, or mode change
  useEffect(() => {
    const grid = getStartingGridSlot(playerSlot, modeId, dataset);
    roadGroupsRef.current = 0;
    if (dataset.id === 'off-roading' || boundaryWidth !== undefined) {
      offRoadSampleHintRef.current = findNearestTrackPoint(
        grid.position[0], grid.position[2], dataset
      ).sampleIndex;
    }
    const rule = getRaceModeRule(modeId);
    const freshRace = rule.createInitialState({ selectedLaps, savedBestLapMs, dataset });
    raceStateRef.current = freshRace;
    finishSentRef.current = false;
    wallHitRef.current = false;

    const body = bodyRef.current;
    if (body) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), grid.yaw);
      body.setTranslation({ x: grid.position[0], y: grid.position[1], z: grid.position[2] }, true);
      body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }

    nitroRef.current = 100;
    wheelSpeedRef.current = 0;
    steerAngleRef.current = 0;
    isDriftingRef.current = false;
    isBoostingRef.current = false;
    isBrakingRef.current = false;

    onPhaseChange('countdown', 3);
    onCheckpointChange(1);
    onRaceUpdate({ ...freshRace });
    onTelemetry({
      speedKmh: 0,
      gear: 'N',
      rpm: 950,
      rpmNormalized: 950 / 8500,
      nitro: 100,
      isBoosting: false,
      isDrifting: false,
      lap: 1,
      checkpoint: 1,
      totalCheckpoints: freshRace.clearedCheckpoints.length,
      lapTimeMs: 0,
      bestLapMs: savedBestLapMs,
      x: grid.position[0],
      z: grid.position[2],
    });
  }, [
    resetSignal,
    modeId,
    dataset,
    playerSlot,
    selectedLaps,
    savedBestLapMs,
    onPhaseChange,
    onCheckpointChange,
    onRaceUpdate,
    onTelemetry,
  ]);

  // Keep touch independent from keyboard/gamepad until the physics step.
  useEffect(() => {
    const pressedKeys = new Set<string>();
    const aliases: Record<string, string> = {
      W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD', Space: 'Space',
      ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
    };
    const matches = (binding: string, code: string) => binding.split('/').some((part) => {
      const label = part.trim();
      return (aliases[label] ?? label) === code;
    });
    const updateKey = (code: string, down: boolean) => {
      if (down) pressedKeys.add(code); else pressedKeys.delete(code);
      const bindings = controlSettings.bindings;
      const input = inputRef.current;
      const held = (binding: string) => [...pressedKeys].some((key) => matches(binding, key));
      input.throttle = held(bindings.accelerate); input.throttleAmount = input.throttle ? 1 : 0;
      input.brake = held(bindings.brake); input.brakeAmount = input.brake ? 1 : 0;
      input.left = held(bindings.steerLeft); input.right = held(bindings.steerRight);
      input.steerAmount = Number(input.left) - Number(input.right);
      input.handbrake = held(bindings.handbrake); input.nitro = held(bindings.nitro);
    };

    const onDown = (e: KeyboardEvent) => {
      if (controlSettings.inputDevice !== 'keyboard') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      updateKey(e.code, true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (controlSettings.inputDevice === 'keyboard') updateKey(e.code, false);
    };
    const onTouch = (event: Event) => {
      const detail = (event as CustomEvent<{ action: VehicleInputAction; value: number | boolean }>).detail;
      if (!detail) return;
      const amount = typeof detail.value === 'boolean' ? (detail.value ? 1 : 0) : THREE.MathUtils.clamp(detail.value, -1, 1);
      const input = touchInputRef.current;
      if (detail.action === 'throttle') { input.throttleAmount = amount; input.throttle = amount > 0.02; }
      if (detail.action === 'brake') { input.brakeAmount = amount; input.brake = amount > 0.02; }
      if (detail.action === 'steer') { input.steerAmount = amount; input.left = amount > 0.02; input.right = amount < -0.02; }
      if (detail.action === 'handbrake') input.handbrake = amount > 0.5;
      if (detail.action === 'nitro') input.nitro = amount > 0.5;
    };
    const onBlur = () => {
      pressedKeys.clear();
      touchInputRef.current = createNeutralDrivingInput();
      effectiveInputRef.current = createNeutralDrivingInput();
      inputRef.current = {
        throttle: false,
        brake: false,
        left: false,
        right: false,
        handbrake: false,
        nitro: false,
        throttleAmount: 0,
        brakeAmount: 0,
        steerAmount: 0,
      };
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('oist:vehicle-input', onTouch);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('oist:vehicle-input', onTouch);
      window.removeEventListener('blur', onBlur);
    };
  }, [controlSettings.bindings, controlSettings.inputDevice]);

  // Fixed-step Rapier suspension, steering, tire friction, drift & nitro
  useBeforePhysicsStep(() => {
    const body = bodyRef.current;
    if (!body || paused) return;

    if (dataset.id === 'off-roading' || boundaryWidth !== undefined) {
      const rotation = body.rotation();
      scratch.quat.set(rotation.x, rotation.y, rotation.z, rotation.w);
      scratch.roadRight.set(1, 0, 0).applyQuaternion(scratch.quat).setY(0);
      if (scratch.roadRight.lengthSq() > 1e-6) {
        scratch.roadRight.normalize();
        applyPredictedOffRoadBoundaryConstraint(
          body, dataset, scratch.roadRight.x, scratch.roadRight.z, 1 / 60,
          offRoadSampleHintRef, boundaryWidth, dataset.id === 'angel-valley' ? 0.65 : 0.35,
        );
      }
    }
    if (moscowPlan && colliderRef.current) {
      const groups = moscowVehicleCollisionGroups(moscowPlan, offRoadSampleHintRef.current);
      if (groups !== roadGroupsRef.current) {
        colliderRef.current.setCollisionGroups(groups);
        roadGroupsRef.current = groups;
      }
    }

    // Clear accumulated forces/torques from previous physics step (Rapier persists user forces)
    body.resetForces(true);
    body.resetTorques(true);

    const dt = 1 / 60;
    const activePhase = mpRoomRef.current ? mpRoomRef.current.phase : raceStateRef.current.phase;
    const controlsLocked = activePhase !== 'racing';
    let input = controlsLocked
      ? { throttle: false, brake: false, left: false, right: false, handbrake: true, nitro: false, throttleAmount: 0, brakeAmount: 0, steerAmount: 0 }
      : inputRef.current;

    if (!controlsLocked && controlSettings.inputDevice === 'gamepad' && typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pad = Array.from(navigator.getGamepads()).find((item) => item?.connected);
      if (pad) {
        const axis = Math.abs(pad.axes[0] ?? 0) > 0.12 ? -(pad.axes[0] ?? 0) : ((pad.buttons[14]?.pressed ? 1 : 0) - (pad.buttons[15]?.pressed ? 1 : 0));
        input.steerAmount = THREE.MathUtils.clamp(axis, -1, 1);
        input.left = input.steerAmount > 0.02; input.right = input.steerAmount < -0.02;
        input.throttleAmount = Math.max(pad.buttons[7]?.value ?? 0, pad.buttons[0]?.pressed ? 1 : 0);
        input.brakeAmount = Math.max(pad.buttons[6]?.value ?? 0, pad.buttons[1]?.pressed ? 1 : 0);
        input.throttle = input.throttleAmount > 0.02; input.brake = input.brakeAmount > 0.02;
        input.handbrake = Boolean(pad.buttons[2]?.pressed); input.nitro = Boolean(pad.buttons[3]?.pressed);
      } else {
        input.throttle = false; input.brake = false; input.left = false; input.right = false;
        input.handbrake = false; input.nitro = false; input.throttleAmount = 0; input.brakeAmount = 0; input.steerAmount = 0;
      }
    }

    if (!controlsLocked) input = mergeDrivingInputs(input, touchInputRef.current);
    effectiveInputRef.current = input;

    const t = body.translation();
    const r = body.rotation();
    let linVel = body.linvel();
    if (activePhase === 'countdown') {
      // Hold the grid without fighting suspension settle on the Y axis.
      body.setLinvel({ x: 0, y: linVel.y, z: 0 }, true);
      const av = body.angvel();
      body.setAngvel({ x: av.x * 0.35, y: 0, z: av.z * 0.35 }, true);
      linVel = body.linvel();
    }
    const angVel = body.angvel();
    const worldCom = body.worldCom();

    scratch.pos.set(t.x, t.y, t.z);
    scratch.quat.set(r.x, r.y, r.z, r.w);
    scratch.linVelVec.set(linVel.x, linVel.y, linVel.z);
    scratch.angVelVec.set(angVel.x, angVel.y, angVel.z);

    scratch.forwardDir.set(0, 0, 1).applyQuaternion(scratch.quat);
    scratch.forwardDir.y = 0;
    if (scratch.forwardDir.lengthSq() < 1e-6) {
      scratch.forwardDir.set(0, 0, 1);
    } else {
      scratch.forwardDir.normalize();
    }

    const forwardSpeedMs =
      linVel.x * scratch.forwardDir.x +
      linVel.y * scratch.forwardDir.y +
      linVel.z * scratch.forwardDir.z;
    wheelSpeedRef.current = forwardSpeedMs;

    const boostActive =
      !controlsLocked &&
      input.nitro &&
      nitroRef.current > 3 &&
      (input.throttle || forwardSpeedMs > 4);
    isBoostingRef.current = boostActive;
    isBrakingRef.current = !controlsLocked && input.brake && forwardSpeedMs > 1;

    if (boostActive) {
      nitroRef.current = Math.max(0, nitroRef.current - dt * 24);
    } else if (!controlsLocked) {
      const rechargeRate = isDriftingRef.current ? 15 : 8;
      nitroRef.current = Math.min(100, nitroRef.current + dt * rechargeRate);
    }

    const rawSteer = controlsLocked ? 0 : input.steerAmount || ((input.left ? 1 : 0) - (input.right ? 1 : 0));
    const sensScale = 0.78 + (controlSettings.steeringSensitivity / 100) * 0.36;
    const highSpeedReduction = 1 / (1 + Math.abs(forwardSpeedMs) * 0.024);
    const targetSteer =
      rawSteer * DEFAULT_WHEEL_CONFIG.maxSteerRad * sensScale * highSpeedReduction;
    const responseRate = THREE.MathUtils.lerp(5.5, 17, controlSettings.steeringResponse / 100);
    const lowSpeedBoost = 1 + 0.28 * Math.max(0, 1 - Math.abs(forwardSpeedMs) / 12);
    const steerAlpha = 1 - Math.exp(-responseRate * lowSpeedBoost * dt);
    steerAngleRef.current = THREE.MathUtils.lerp(steerAngleRef.current, targetSteer, steerAlpha);

    let groundedCount = 0;
    let driftingAny = false;
    const wheelConfig = {
      ...DEFAULT_WHEEL_CONFIG,
      massKg: spec.weightKg,
      stiffness: DEFAULT_WHEEL_CONFIG.stiffness * effective.suspensionStiffnessScale,
      damping: DEFAULT_WHEEL_CONFIG.damping * Math.sqrt(effective.suspensionStiffnessScale),
    };
    const restCompression = (1400 * VEHICLE_GRAVITY_ABS) / (4 * wheelConfig.stiffness);
    const compressions: [number, number, number, number] = [0, 0, 0, 0];
    const suspensionForces: [number, number, number, number] = [0, 0, 0, 0];
    const hitToi: [number, number, number, number] = [0, 0, 0, 0];
    const grounded: [boolean, boolean, boolean, boolean] = [false, false, false, false];

    const rayMax = wheelConfig.restLength + RAY_ORIGIN_LIFT;

    for (let i = 0; i < 4; i++) {
      const [hx, hy, hz] = wheelHardpoints[i];
      scratch.wheelWorldOrigin
        .set(hx, hy, hz)
        .applyQuaternion(scratch.quat)
        .add(scratch.pos);
      scratch.rayOrigin.copy(scratch.wheelWorldOrigin).addScaledVector(scratch.worldUp, RAY_ORIGIN_LIFT);

      const ray = new rapier.Ray(
        { x: scratch.rayOrigin.x, y: scratch.rayOrigin.y, z: scratch.rayOrigin.z },
        { x: scratch.worldDown.x, y: scratch.worldDown.y, z: scratch.worldDown.z }
      );

      const hit = world.castRayAndGetNormal(
        ray,
        rayMax,
        false,
        rapier.QueryFilterFlags.EXCLUDE_DYNAMIC | rapier.QueryFilterFlags.EXCLUDE_SENSORS,
        moscowPlan ? (roadGroupsRef.current || initialRoadGroups) : undefined,
        undefined,
        body
      );

      if (!hit) {
        wheelOffsetsRef.current[i] = -0.14;
        continue;
      }

      const toi = hit.timeOfImpact - RAY_ORIGIN_LIFT;
      if (toi > wheelConfig.restLength || toi < -0.05) {
        wheelOffsetsRef.current[i] = -0.14;
        continue;
      }

      grounded[i] = true;
      groundedCount++;
      hitToi[i] = Math.max(0, toi);
      const n = hit.normal;
      // Ignore side walls and very steep faces as wheel support surfaces.
      if (!n || n.y < 0.6) {
        grounded[i] = false;
        groundedCount--;
        wheelOffsetsRef.current[i] = -0.14;
        continue;
      }
      scratch.hitNormals[i].set(n.x, n.y, n.z).normalize();

      // Use actual chassis velocity at the contact patch. A missed ray followed
      // by reacquisition can no longer manufacture a spring rebound impulse.
      scratch.contactPoint.copy(scratch.rayOrigin).addScaledVector(scratch.worldDown, hit.timeOfImpact);
      scratch.relPoint.set(
        scratch.contactPoint.x - worldCom.x,
        scratch.contactPoint.y - worldCom.y,
        scratch.contactPoint.z - worldCom.z
      );
      scratch.wheelVel.crossVectors(scratch.angVelVec, scratch.relPoint).add(scratch.linVelVec);
      // Suspension travel is measured along world vertical rays, so its rate
      // must use vertical contact-point velocity even when the road is banked.
      const compressionVelocity = -scratch.wheelVel.y;

      const { forceY, compression, wheelOffsetY } = computeSuspensionForce(
        hitToi[i],
        compressionVelocity,
        wheelConfig
      );
      wheelOffsetsRef.current[i] = wheelOffsetY;
      compressions[i] = compression;
      suspensionForces[i] = forceY;
    }

    if (groundedCount >= 2) {
      const leftAvg = ((grounded[0] ? compressions[0] : restCompression) +
        (grounded[2] ? compressions[2] : restCompression)) /
        2;
      const rightAvg = ((grounded[1] ? compressions[1] : restCompression) +
        (grounded[3] ? compressions[3] : restCompression)) /
        2;
      const restLoad = (spec.weightKg * VEHICLE_GRAVITY_ABS) / 4;
      const arb = THREE.MathUtils.clamp(
        (leftAvg - rightAvg) * ANTI_ROLL_STIFFNESS * (spec.weightKg / 1400),
        -restLoad,
        restLoad
      );
      // A more-compressed side receives more support, resisting body roll.
      if (grounded[0]) suspensionForces[0] += arb * 0.5;
      if (grounded[2]) suspensionForces[2] += arb * 0.5;
      if (grounded[1]) suspensionForces[1] -= arb * 0.5;
      if (grounded[3]) suspensionForces[3] -= arb * 0.5;
    }

    for (let i = 0; i < 4; i++) {
      if (!grounded[i]) continue;
      const isFront = i < 2;
      const isRear = !isFront;
      const [hx, hy, hz] = wheelHardpoints[i];

      scratch.wheelWorldOrigin
        .set(hx, hy, hz)
        .applyQuaternion(scratch.quat)
        .add(scratch.pos);
      scratch.contactNormal.copy(scratch.hitNormals[i]);
      scratch.contactPoint
        .copy(scratch.wheelWorldOrigin)
        .addScaledVector(scratch.worldDown, hitToi[i]);

      scratch.wheelForward.copy(scratch.forwardDir);
      if (isFront && Math.abs(steerAngleRef.current) > 0.001) {
        scratch.wheelForward.applyAxisAngle(scratch.contactNormal, -steerAngleRef.current);
      }
      scratch.wheelForward.projectOnPlane(scratch.contactNormal);
      if (scratch.wheelForward.lengthSq() > 1e-6) scratch.wheelForward.normalize();
      scratch.wheelRight.crossVectors(scratch.contactNormal, scratch.wheelForward).normalize();

      scratch.relPoint.set(
        scratch.contactPoint.x - worldCom.x,
        scratch.contactPoint.y - worldCom.y,
        scratch.contactPoint.z - worldCom.z
      );
      scratch.wheelVel
        .crossVectors(scratch.angVelVec, scratch.relPoint)
        .add(scratch.linVelVec);

      const wheelForwardVel = scratch.wheelVel.dot(scratch.wheelForward);
      const wheelLateralVel = scratch.wheelVel.dot(scratch.wheelRight);
      const normalLoadN = computeNormalSuspensionForce(suspensionForces[i], scratch.contactNormal.y);

      const { driveForce, lateralForce, isDrifting } = computeWheelTireForces({
        forwardSpeedMs: wheelForwardVel,
        lateralSpeedMs: wheelLateralVel,
        throttle: input.throttle,
        brake: input.brake,
        handbrake: input.handbrake,
        nitroActive: boostActive,
        isRearWheel: isRear,
        topSpeedKmh: effective.topSpeedKmh,
        accelRating: effective.stats.acceleration,
        handlingRating: effective.stats.handling,
        driftRating: effective.stats.drift,
        massKg: spec.weightKg,
        normalLoadN,
        driftAssist: controlSettings.driftAssist,
        brakePowerScale: effective.brakePowerScale,
        turboBoostScale: effective.turboBoostScale,
        throttleAmount: input.throttleAmount ?? Number(input.throttle),
        brakeAmount: input.brakeAmount ?? Number(input.brake),
        accelerationSensitivity: controlSettings.accelerationSensitivity,
        brakeSensitivity: controlSettings.brakeSensitivity,
        steeringAssist: controlSettings.steeringAssist,
        driftAssistance: controlSettings.driftAssistance,
        steerAngle: steerAngleRef.current,
      });

      if (isDrifting) driftingAny = true;

      const forceY = Math.max(0, suspensionForces[i]);
      const normalForceN = computeNormalSuspensionForce(forceY, scratch.contactNormal.y);
      scratch.totalForce
        .copy(scratch.contactNormal).multiplyScalar(normalForceN)
        .addScaledVector(scratch.wheelForward, driveForce)
        .addScaledVector(scratch.wheelRight, lateralForce);

      body.addForceAtPoint(
        { x: scratch.totalForce.x, y: scratch.totalForce.y, z: scratch.totalForce.z },
        {
          x: scratch.contactPoint.x,
          y: scratch.contactPoint.y,
          z: scratch.contactPoint.z,
        },
        true
      );
    }

    isDriftingRef.current = driftingAny;

    if (groundedCount >= 2) {
      // Speed-squared aerodynamic load, capped at 1.2g. The previous linear
      // coefficient reached several vehicle weights of downforce far too soon.
      const speed = Math.abs(forwardSpeedMs);
      const downforce = Math.min(spec.weightKg * VEHICLE_GRAVITY_ABS * 1.2,
        speed * speed * spec.weightKg * 0.00012);
      body.addForce({ x: 0, y: -downforce, z: 0 }, true);
    }
  });

  // The GLB boundary colliders provide the physical impact response. This
  // fixed-step road-edge constraint is the final safeguard against a car
  // escaping through a seam or tunnelling across a wall at extreme speed.
  useAfterPhysicsStep(() => {
    const body = bodyRef.current;
    if (!body || (dataset.id !== 'off-roading' && boundaryWidth === undefined)) return;

    const rotation = body.rotation();
    scratch.quat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    scratch.roadRight.set(1, 0, 0).applyQuaternion(scratch.quat).setY(0);
    if (scratch.roadRight.lengthSq() < 1e-6) return;
    scratch.roadRight.normalize();

    applyOffRoadBoundaryConstraint(
      body, dataset, scratch.roadRight.x, scratch.roadRight.z, offRoadSampleHintRef,
      boundaryWidth, dataset.id === 'angel-valley' ? 0.65 : 0.35,
    );
  });

  // Camera tracking + Race Mode engine (Countdown, Anti-Skip Checkpoints, Position, Finish)
  useFrame((_, delta) => {
    const body = bodyRef.current;
    if (!body) return;

    const t = body.translation();
    const r = body.rotation();
    scratch.pos.set(t.x, t.y, t.z);
    scratch.quat.set(r.x, r.y, r.z, r.w);
    scratch.forwardDir.set(0, 0, 1).applyQuaternion(scratch.quat).setY(0).normalize();
    playerSampleRef.current.x = t.x;
    playerSampleRef.current.z = t.z;
    playerSampleRef.current.speedMs = wheelSpeedRef.current;
    engineAudioAccumulator.current += delta;
    if (engineAudioAccumulator.current >= 0.045) {
      engineAudioAccumulator.current %= 0.045;
      const engineState = computeGearAndRpm(
        wheelSpeedRef.current,
        effectiveInputRef.current.throttle,
        isBoostingRef.current
      );
      audioEngine.syncVehicleEngine(
        spec.engineAudioProfile,
        engineState.rpm,
        paused ? 0 : (effectiveInputRef.current.throttleAmount ?? (effectiveInputRef.current.throttle ? 1 : 0)),
        isBoostingRef.current,
        masterVolume,
        sfxVolume
      );
    }

    if (cameraMode === 'chase') {
      const speed = Math.abs(wheelSpeedRef.current);
      const dist = 7.2 + Math.min(1.6, speed * 0.035) + (isBoostingRef.current ? 0.5 : 0);
      const height = 2.85 + Math.min(0.18, speed * 0.004);
      scratch.camPos.set(
        scratch.pos.x - scratch.forwardDir.x * dist,
        scratch.pos.y + height,
        scratch.pos.z - scratch.forwardDir.z * dist
      );
      scratch.camLook.set(
        scratch.pos.x + scratch.forwardDir.x * (7 + Math.min(4, speed * 0.07)),
        scratch.pos.y + 1.05,
        scratch.pos.z + scratch.forwardDir.z * (7 + Math.min(4, speed * 0.07))
      );
      const cameraFollow = THREE.MathUtils.lerp(5.5, 11, controlSettings.cameraSensitivity / 100);
      camera.position.lerp(scratch.camPos, 1 - Math.exp(-cameraFollow * Math.min(delta, 0.05)));
      scratch.cameraAim.position.copy(camera.position);
      scratch.cameraAim.up.copy(camera.up);
      scratch.cameraAim.lookAt(scratch.camLook);
      camera.quaternion.slerp(scratch.cameraAim.quaternion, 1 - Math.exp(-cameraFollow * Math.min(delta, 0.05)));

      if (camera instanceof THREE.PerspectiveCamera) {
        const targetFov = isBoostingRef.current
          ? 66
          : 56 + Math.min(7, Math.abs(wheelSpeedRef.current) * 0.08);
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, delta * 5));
        camera.updateProjectionMatrix();
      }
    } else if (cameraMode === 'hood') {
      scratch.camPos.set(
        scratch.pos.x + scratch.forwardDir.x * 0.85,
        scratch.pos.y + 1.32,
        scratch.pos.z + scratch.forwardDir.z * 0.85
      );
      scratch.camLook.set(
        scratch.pos.x + scratch.forwardDir.x * 20,
        scratch.pos.y + 1.1,
        scratch.pos.z + scratch.forwardDir.z * 20
      );
      const cameraFollow = THREE.MathUtils.lerp(5.5, 11, controlSettings.cameraSensitivity / 100);
      camera.position.lerp(scratch.camPos, 1 - Math.exp(-cameraFollow * Math.min(delta, 0.05)));
      scratch.cameraAim.position.copy(camera.position);
      scratch.cameraAim.up.copy(camera.up);
      scratch.cameraAim.lookAt(scratch.camLook);
      camera.quaternion.slerp(scratch.cameraAim.quaternion, 1 - Math.exp(-cameraFollow * Math.min(delta, 0.05)));
    }

    if (isMultiplayer && mpRoomRef.current) {
      if (mpRoomRef.current.phase === 'racing') {
        scratch.euler.setFromQuaternion(scratch.quat, 'YXZ');
        multiplayerClient.emitTransform({
          x: t.x,
          y: t.y,
          z: t.z,
          yaw: scratch.euler.y,
          speedMs: wheelSpeedRef.current,
          steerAngle: steerAngleRef.current,
          isBraking: isBrakingRef.current,
          isBoosting: isBoostingRef.current,
        });
      }
    } else if (!paused) {
      const race = raceStateRef.current;
      const prevPhase = race.phase;
      const hitWall = wallHitRef.current;
      wallHitRef.current = false;

      // Update live race position against AI rivals (finished racers rank ahead of active racers)
      if (aiProgressRef.current.length > 0 && race.phase === 'racing') {
        const nearest = findNearestTrackPoint(scratch.pos.x, scratch.pos.z, dataset);
        const playerSplineT =
          nearest.sample.t > 0.9 && race.lap === 1 && race.nextCheckpoint <= 1
            ? nearest.sample.t - 1
            : nearest.sample.t;
        const playerProgress =
          race.modeId === 'drag'
            ? race.dragDistanceMeters
            : race.lap - 1 + playerSplineT;

        let aheadCount = 0;
        for (const rival of aiProgressRef.current) {
          const rivalScore = rival.finished
            ? 1_000_000 - (rival.finishTimeMs ?? 0)
            : rival.progress;
          if (rivalScore > playerProgress) aheadCount++;
        }
        race.position = 1 + aheadCount;
      }

      const events = stepRaceModeState(race, Math.min(delta, 0.05), {
        x: scratch.pos.x,
        z: scratch.pos.z,
        speedMs: wheelSpeedRef.current,
        isDrifting: isDriftingRef.current,
        hitWall,
        savedBestLapMs,
        dataset,
      });

      if (events.countdownJustChanged !== null) {
        const pitch = events.countdownJustChanged === 0 ? 880 : 440;
        audioEngine.playUiClick(masterVolume, sfxVolume, pitch);
        onPhaseChange(race.phase, race.countdownTick);
      } else if (prevPhase !== race.phase) {
        if (race.phase === 'racing') {
          audioEngine.playUiClick(masterVolume, sfxVolume, 880);
        }
        onPhaseChange(race.phase, race.countdownTick);
      }

      if (events.checkpointJustCleared !== null) {
        audioEngine.playUiClick(masterVolume, sfxVolume, 740);
        onCheckpointChange(race.nextCheckpoint);
      }

      if (events.lapJustCompleted) {
        audioEngine.playUiClick(masterVolume, sfxVolume, 920);
        onCheckpointChange(race.nextCheckpoint);
        if (race.bestLapMs !== null) {
          onRecordBestLap(race.bestLapMs);
        }
      }

      if (events.justFinished && race.finishSummary && !finishSentRef.current) {
        finishSentRef.current = true;
        audioEngine.playUiClick(masterVolume, sfxVolume, 980);
        onPhaseChange('finished', 0);
        onRaceFinish(race.finishSummary);
      }
    }

    telemetryAccumulator.current += delta;
    if (telemetryAccumulator.current >= 0.066) {
      telemetryAccumulator.current = 0;
      const forwardSpeed = wheelSpeedRef.current;
      const activePhase = mpRoomRef.current ? mpRoomRef.current.phase : raceStateRef.current.phase;
      const { gear, rpm, rpmNormalized } = computeGearAndRpm(
        forwardSpeed,
        activePhase === 'racing' && effectiveInputRef.current.throttle,
        isBoostingRef.current
      );
      const race = raceStateRef.current;
      const mpPlayer = mpMeRef.current;
      const mpElapsed =
        mpRoomRef.current?.raceStartedAtMs && mpRoomRef.current.phase === 'racing'
          ? Date.now() - mpRoomRef.current.raceStartedAtMs
          : 0;

      onTelemetry({
        speedKmh: Math.round(Math.abs(forwardSpeed) * 3.6),
        gear,
        rpm,
        rpmNormalized,
        nitro: Math.round(nitroRef.current),
        isBoosting: isBoostingRef.current,
        isDrifting: isDriftingRef.current,
        lap: mpPlayer ? mpPlayer.lap : race.lap,
        checkpoint: mpPlayer
          ? mpPlayer.nextCheckpoint === 0
            ? 8
            : mpPlayer.nextCheckpoint
          : race.nextCheckpoint === 0
            ? race.clearedCheckpoints.length
            : race.nextCheckpoint,
        totalCheckpoints: race.clearedCheckpoints.length,
        lapTimeMs: mpPlayer ? Math.round(mpElapsed) : Math.round(race.currentLapMs),
        bestLapMs: race.bestLapMs,
        x: scratch.pos.x,
        z: scratch.pos.z,
      });

      if (!isMultiplayer) {
        onRaceUpdate({ ...race });
      }
    }
  });

  return (
    <RigidBody
      ref={(body) => { bodyRef.current = body; collisionBodyRef.current = body; }}
      type="dynamic"
      colliders={false}
      position={initialGrid.position}
      quaternion={startQuatArray}
      linearDamping={0.22}
      angularDamping={1.2}
      additionalSolverIterations={4}
      ccd
      canSleep={false}
      onCollisionEnter={() => {
        if (Math.abs(wheelSpeedRef.current) > 6) {
          wallHitRef.current = true;
        }
      }}
    >
      <CuboidCollider
        ref={colliderRef}
        collisionGroups={initialRoadGroups ?? (dataset.id === 'alpine-grand-tour' ? 0xffffffff : undefined)}
        args={[0.78, 0.2, 1.62]}
        position={[0, 0.5, 0]}
        friction={0.04}
        restitution={0}
        massProperties={{
          mass: spec.weightKg,
          // Keep the collider around the visual chassis, with mass near axle height.
          centerOfMass: { x: 0, y: -0.12, z: 0.04 },
          principalAngularInertia: {
            x: 1100 * (spec.weightKg / 1400),
            y: 2200 * (spec.weightKg / 1400),
            z: 1600 * (spec.weightKg / 1400),
          },
          angularInertiaLocalFrame: { x: 0, y: 0, z: 0, w: 1 },
        }}
      />
      <PreviewCarModel
        spec={spec}
        customization={customization}
        speedRef={wheelSpeedRef}
        steerAngleRef={steerAngleRef}
        wheelOffsetsRef={wheelOffsetsRef}
        isBrakingRef={isBrakingRef}
        isBoostingRef={isBoostingRef}
        castShadow={shadowsEnabled}
      />
    </RigidBody>
  );
}
