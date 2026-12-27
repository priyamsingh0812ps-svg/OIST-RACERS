import { Suspense, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { RapierRigidBody } from '@react-three/rapier';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { VEHICLE_CATALOG, type LobbyPlayerInfo } from '@oist-racers/shared';
import { getStartingGridSlot } from '../../../engine/raceModes';
import type { TrackDataset } from '../../../maps/harborCircuitData';
import { multiplayerClient } from '../../../network/multiplayerClient';
import { PreviewCarModel } from '../PreviewCarModel';
import { computeVehicleImpactImpulse, getFootprintContact } from '../../../engine/vehicleCollisions';

interface RemotePlayerCarsProps {
  players: LobbyPlayerInfo[];
  localPlayerId: string | null;
  dataset: TrackDataset;
  modeId: 'solo' | 'drag';
  shadowsEnabled: boolean;
  playerBodyRef: MutableRefObject<RapierRigidBody | null>;
}

function RemoteCarNode({
  player,
  dataset,
  modeId,
  shadowsEnabled,
  playerBodyRef,
}: {
  player: LobbyPlayerInfo;
  dataset: TrackDataset;
  modeId: 'solo' | 'drag';
  shadowsEnabled: boolean;
  playerBodyRef: MutableRefObject<RapierRigidBody | null>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const speedRef = useRef(0) as MutableRefObject<number>;
  const steerRef = useRef(0) as MutableRefObject<number>;
  const brakeRef = useRef(false) as MutableRefObject<boolean>;
  const boostRef = useRef(false) as MutableRefObject<boolean>;

  const spec = VEHICLE_CATALOG.find((c) => c.id === player.carId) ?? VEHICLE_CATALOG[0];
  const initialSlot = useMemo(
    () => getStartingGridSlot(player.gridSlot, modeId, dataset),
    [player.gridSlot, modeId, dataset]
  );

  const curQuat = useMemo(() => new THREE.Quaternion(), []);
  const targetQuat = useMemo(() => new THREE.Quaternion(), []);
  const upAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useFrame((_, delta) => {
    const grp = groupRef.current;
    if (!grp) return;

    const buf = multiplayerClient.remoteBuffers.get(player.playerId);
    if (!buf) {
      grp.position.set(initialSlot.position[0], initialSlot.position[1], initialSlot.position[2]);
      grp.rotation.set(0, initialSlot.yaw, 0);
      return;
    }

    const now = performance.now();
    // 55ms interpolation window + gentle dead reckoning up to 120ms for smooth 60fps glide
    const elapsedMs = now - buf.receivedAtMs;
    const alpha = Math.min(1, elapsedMs / 55);

    const interpX = THREE.MathUtils.lerp(buf.prev.x, buf.curr.x, alpha);
    const interpY = THREE.MathUtils.lerp(buf.prev.y, buf.curr.y, alpha);
    const interpZ = THREE.MathUtils.lerp(buf.prev.z, buf.curr.z, alpha);

    // Dead-reckon slightly beyond 55ms using current heading & velocity
    const extraSec = Math.max(0, Math.min(0.12, (elapsedMs - 55) / 1000));
    const targetX = interpX + Math.sin(buf.curr.yaw) * buf.curr.speedMs * extraSec;
    const targetZ = interpZ + Math.cos(buf.curr.yaw) * buf.curr.speedMs * extraSec;

    grp.position.x = THREE.MathUtils.lerp(grp.position.x, targetX, Math.min(1, delta * 18));
    grp.position.y = THREE.MathUtils.lerp(grp.position.y, Math.max(0, interpY - 0.08), Math.min(1, delta * 18));
    grp.position.z = THREE.MathUtils.lerp(grp.position.z, targetZ, Math.min(1, delta * 18));

    curQuat.copy(grp.quaternion);
    targetQuat.setFromAxisAngle(upAxis, buf.curr.yaw);
    curQuat.slerp(targetQuat, Math.min(1, delta * 14));
    grp.quaternion.copy(curQuat);

    // Remote racers are snapshot-driven visuals. Resolve local contacts against
    // the player body and transfer the impact impulse into its physical motion.
    const localBody = playerBodyRef.current;
    if (localBody) {
      const localPos = localBody.translation();
      const localQuat = localBody.rotation();
      const localYaw = Math.atan2(2 * (localQuat.w * localQuat.y + localQuat.x * localQuat.z), 1 - 2 * (localQuat.y * localQuat.y + localQuat.z * localQuat.z));
      const remoteYaw = grp.rotation.y;
      const contact = getFootprintContact(
        { x: localPos.x, z: localPos.z, yaw: localYaw },
        { x: grp.position.x, z: grp.position.z, yaw: remoteYaw },
      );
      if (contact) {
        const remoteSpec = VEHICLE_CATALOG.find((car) => car.id === player.carId) ?? VEHICLE_CATALOG[0];
        const localMass = localBody.mass();
        const impulse = computeVehicleImpactImpulse(
          localBody.linvel(),
          { x: buf.curr.speedMs * Math.sin(buf.curr.yaw), z: buf.curr.speedMs * Math.cos(buf.curr.yaw) },
          { x: contact.normalX, z: contact.normalZ }, localMass, remoteSpec.weightKg,
        );
        const correction = contact.penetration + 0.02;
        const totalMass = localMass + remoteSpec.weightKg;
        localBody.setTranslation({
          x: localPos.x - contact.normalX * correction * remoteSpec.weightKg / totalMass,
          y: localPos.y,
          z: localPos.z - contact.normalZ * correction * remoteSpec.weightKg / totalMass,
        }, true);
        grp.position.x += contact.normalX * correction * localMass / totalMass;
        grp.position.z += contact.normalZ * correction * localMass / totalMass;
        if (impulse.x || impulse.z) {
          const relativeLongitudinal = (grp.position.x - localPos.x) * Math.sin(localYaw)
            + (grp.position.z - localPos.z) * Math.cos(localYaw);
          const relativeLateral = (grp.position.x - localPos.x) * Math.cos(localYaw)
            - (grp.position.z - localPos.z) * Math.sin(localYaw);
          const leverX = Math.abs(contact.normalZ) > Math.abs(contact.normalX)
            ? Math.sign(relativeLateral || 1) * 0.32 : 0;
          const leverZ = Math.abs(contact.normalX) >= Math.abs(contact.normalZ)
            ? Math.sign(relativeLongitudinal || 1) * 0.68 : 0;
          localBody.applyImpulseAtPoint(
            { x: -impulse.x, y: 0, z: -impulse.z },
            { x: localPos.x + leverX, y: localPos.y, z: localPos.z + leverZ },
            true,
          );
        }
      }
    }

    speedRef.current = buf.curr.speedMs;
    steerRef.current = buf.curr.steerAngle;
    brakeRef.current = buf.curr.isBraking;
    boostRef.current = buf.curr.isBoosting;
  });

  return (
    <group
      ref={groupRef}
      position={initialSlot.position}
      rotation={[0, initialSlot.yaw, 0]}
    >
      <Suspense fallback={null}>
        <PreviewCarModel
          spec={spec}
          customization={player.customization}
          speedRef={speedRef}
          steerAngleRef={steerRef}
          isBrakingRef={brakeRef}
          isBoostingRef={boostRef}
          castShadow={shadowsEnabled}
        />
      </Suspense>
      <Text
        position={[0, 2.05, 0]}
        fontSize={0.42}
        color={player.connected ? '#38bdf8' : '#fb7185'}
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.04}
        outlineColor="#020617"
      >
        {player.connected ? player.name : `${player.name} (Offline)`}
      </Text>
    </group>
  );
}

export function RemotePlayerCars({
  players,
  localPlayerId,
  dataset,
  modeId,
  shadowsEnabled,
  playerBodyRef,
}: RemotePlayerCarsProps) {
  const remotes = players.filter((p) => p.playerId !== localPlayerId);
  if (remotes.length === 0) return null;

  return (
    <group>
      {remotes.map((player) => (
        <RemoteCarNode
          key={player.playerId}
          player={player}
          dataset={dataset}
          modeId={modeId}
          shadowsEnabled={shadowsEnabled}
          playerBodyRef={playerBodyRef}
        />
      ))}
    </group>
  );
}
