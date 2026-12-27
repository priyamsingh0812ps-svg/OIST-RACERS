import { useLayoutEffect, useMemo, useRef } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { TrackDataset } from '../../../maps/harborCircuitData';

function getTrackPoint(dataset: TrackDataset, t: number, lateral = 0) {
  const sample = dataset.samples[Math.round(t * dataset.samples.length) % dataset.samples.length];
  return {
    x: sample.position.x + sample.right.x * lateral,
    y: sample.position.y,
    z: sample.position.z + sample.right.z * lateral,
    yaw: sample.yaw,
  };
}

const CONTAINER_SLOTS = [
  [-14, -17, 0], [0, -17, 0], [14, -17, 0],
  [-14, 14, 0], [0, 14, 0], [14, 14, 0],
  [0, -17, 5.2],
] as const;
const CONTAINER_COLORS = ['#bd4d32', '#285b78', '#d3a145', '#52665a', '#a64432', '#386b83', '#b8833c'];

function HarborPortYard({ dataset, shadowsEnabled }: { dataset: TrackDataset; shadowsEnabled: boolean }) {
  const yard = useMemo(() => getTrackPoint(dataset, 0.08, 42), [dataset]);
  const containerRef = useRef<THREE.InstancedMesh>(null);
  const ribRef = useRef<THREE.InstancedMesh>(null);
  const doorRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const containers = containerRef.current;
    const ribs = ribRef.current;
    const doors = doorRef.current;
    CONTAINER_SLOTS.forEach(([x, z, tier], i) => {
      dummy.position.set(x, tier, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      containers?.setMatrixAt(i, dummy.matrix);
      containers?.setColorAt(i, new THREE.Color(CONTAINER_COLORS[i]));
      dummy.position.set(x, tier, z + 14.04);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      // Five raised ribs per container, merged into a single instanced draw.
      [-4.6, -2.3, 0, 2.3, 4.6].forEach((rib, ribIndex) => {
        dummy.position.x = x + rib;
        dummy.position.y = tier;
        dummy.position.z = z + 14.04;
        dummy.updateMatrix();
        ribs?.setMatrixAt(i * 5 + ribIndex, dummy.matrix);
      });
      dummy.position.set(x, tier, z - 14.05);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      doors?.setMatrixAt(i, dummy.matrix);
      doors?.setColorAt(i, new THREE.Color(CONTAINER_COLORS[i]));
    });
    if (containers) {
      containers.instanceMatrix.needsUpdate = true;
      if (containers.instanceColor) containers.instanceColor.needsUpdate = true;
    }
    if (ribs) ribs.instanceMatrix.needsUpdate = true;
    if (doors) {
      doors.instanceMatrix.needsUpdate = true;
      if (doors.instanceColor) doors.instanceColor.needsUpdate = true;
    }
  }, [yard]);
  return (
    <group>
      <RigidBody type="fixed" colliders={false} position={[yard.x, yard.y + 2.52, yard.z]} rotation={[0, yard.yaw, 0]}>
        {CONTAINER_SLOTS.map(([x, z, tier], i) => (
          <CuboidCollider key={`container-hitbox-${i}`} args={[6, 2.6, 14]} position={[x, tier, z]} friction={0.86} restitution={0.02} />
        ))}
        <instancedMesh ref={containerRef} args={[undefined, undefined, CONTAINER_SLOTS.length]} castShadow={shadowsEnabled} receiveShadow={shadowsEnabled}>
          <boxGeometry args={[12, 5.2, 28]} />
          <meshStandardMaterial roughness={0.78} metalness={0.22} />
        </instancedMesh>
        <instancedMesh ref={ribRef} args={[undefined, undefined, CONTAINER_SLOTS.length * 5]}>
          <boxGeometry args={[0.08, 4.9, 0.08]} />
          <meshStandardMaterial color="#1f2937" roughness={0.83} metalness={0.28} />
        </instancedMesh>
        <instancedMesh ref={doorRef} args={[undefined, undefined, CONTAINER_SLOTS.length]}>
          <boxGeometry args={[10.7, 4.55, 0.06]} />
          <meshStandardMaterial roughness={0.82} />
        </instancedMesh>
      </RigidBody>

      {/* Port gantry crane: fixed legs, beam, and trolley hitboxes. */}
      <RigidBody type="fixed" colliders={false} position={[yard.x, yard.y - 0.08, yard.z]} rotation={[0, yard.yaw, 0]}>
        {[-22, 22].map((x) => (
          <group key={x}>
            <CuboidCollider args={[0.65, 7.5, 0.7]} position={[x, 7.5, -2]} friction={0.8} />
            <mesh position={[x, 7.5, -2]} castShadow={shadowsEnabled} receiveShadow={shadowsEnabled}>
              <boxGeometry args={[1.3, 15, 1.4]} />
              <meshStandardMaterial color="#344b55" roughness={0.57} metalness={0.54} />
            </mesh>
          </group>
        ))}
        <CuboidCollider args={[23.5, 0.7, 1]} position={[0, 14.6, -2]} friction={0.8} />
        <mesh position={[0, 14.6, -2]} castShadow={shadowsEnabled}>
          <boxGeometry args={[47, 1.4, 2]} />
          <meshStandardMaterial color="#d15a35" roughness={0.52} metalness={0.5} />
        </mesh>
        <mesh position={[0, 13.4, -2]}>
          <boxGeometry args={[4, 1, 3]} />
          <meshStandardMaterial color="#e9b449" roughness={0.52} metalness={0.44} />
        </mesh>
        <mesh position={[0, 10.3, -2]}>
          <cylinderGeometry args={[0.12, 0.12, 5.1, 8]} />
          <meshStandardMaterial color="#3f4a4f" metalness={0.68} roughness={0.45} />
        </mesh>
      </RigidBody>
    </group>
  );
}

function HarborBridge({ dataset, t, shadowsEnabled }: { dataset: TrackDataset; t: number; shadowsEnabled: boolean }) {
  const point = getTrackPoint(dataset, t);
  return (
    <RigidBody type="fixed" colliders={false} position={[point.x, point.y, point.z]} rotation={[0, point.yaw, 0]}>
      {[-11.7, 11.7].map((x) => (
        <group key={x}>
          <CuboidCollider args={[0.7, 4.4, 0.8]} position={[x, 4.4, 0]} friction={0.8} />
          <mesh position={[x, 4.4, 0]} castShadow={shadowsEnabled}>
            <boxGeometry args={[1.4, 8.8, 1.6]} />
            <meshStandardMaterial color="#435461" roughness={0.55} metalness={0.58} />
          </mesh>
        </group>
      ))}
      <CuboidCollider args={[12.2, 0.55, 1.25]} position={[0, 8.5, 0]} friction={0.8} />
      <mesh position={[0, 8.5, 0]} castShadow={shadowsEnabled}>
        <boxGeometry args={[24.4, 1.1, 2.5]} />
        <meshStandardMaterial color="#667782" roughness={0.48} metalness={0.62} />
      </mesh>
      <mesh position={[0, 7.82, 0.08]}>
        <boxGeometry args={[21.8, 0.12, 2.65]} />
        <meshBasicMaterial color="#f59e0b" />
      </mesh>
    </RigidBody>
  );
}

function CoastalTunnel({ dataset, shadowsEnabled }: { dataset: TrackDataset; shadowsEnabled: boolean }) {
  const ribs = useMemo(() => Array.from({ length: 7 }, (_, i) => getTrackPoint(dataset, 0.4 + i * 0.0065)), [dataset]);
  return (
    <group>
      {ribs.map((point, i) => (
        <RigidBody key={`coast-tunnel-rib-${i}`} type="fixed" colliders={false}
          position={[point.x, point.y, point.z]} rotation={[0, point.yaw, 0]}>
          {[-10.7, 10.7].map((x) => (
            <group key={x}>
              <CuboidCollider args={[0.48, 4.1, 18]} position={[x, 4.1, 0]} friction={0.82} />
              <mesh position={[x, 4.1, 0]} castShadow={shadowsEnabled} receiveShadow={shadowsEnabled}>
                <boxGeometry args={[0.96, 8.2, 36]} />
                <meshStandardMaterial color="#3d4851" roughness={0.88} />
              </mesh>
            </group>
          ))}
          <CuboidCollider args={[11, 0.32, 18]} position={[0, 8.45, 0]} friction={0.82} />
          <mesh position={[0, 8.45, 0]} castShadow={shadowsEnabled}>
            <boxGeometry args={[22, 0.64, 36]} />
            <meshStandardMaterial color="#59636a" roughness={0.9} />
          </mesh>
          <mesh position={[0, 7.96, 0]}>
            <boxGeometry args={[17, 0.08, 34]} />
            <meshBasicMaterial color="#38bdf8" />
          </mesh>
        </RigidBody>
      ))}
    </group>
  );
}

function CoastalBridge({ dataset, shadowsEnabled }: { dataset: TrackDataset; shadowsEnabled: boolean }) {
  const point = getTrackPoint(dataset, 0.73);
  return (
    <RigidBody type="fixed" colliders={false} position={[point.x, point.y, point.z]} rotation={[0, point.yaw, 0]}>
      {[-12.2, 12.2].map((x) => (
        <group key={x}>
          <CuboidCollider args={[0.8, 4.8, 1.1]} position={[x, 4.8, 0]} friction={0.82} />
          <mesh position={[x, 4.8, 0]} castShadow={shadowsEnabled}>
            <boxGeometry args={[1.6, 9.6, 2.2]} />
            <meshStandardMaterial color="#59656a" roughness={0.62} metalness={0.48} />
          </mesh>
        </group>
      ))}
      <CuboidCollider args={[12.8, 0.72, 1.8]} position={[0, 9.25, 0]} friction={0.82} />
      <mesh position={[0, 9.25, 0]} castShadow={shadowsEnabled}>
        <boxGeometry args={[25.6, 1.44, 3.6]} />
        <meshStandardMaterial color="#7c8587" roughness={0.54} metalness={0.52} />
      </mesh>
      <mesh position={[0, 8.36, 0.12]}>
        <boxGeometry args={[23.2, 0.12, 3.7]} />
        <meshBasicMaterial color="#a855f7" />
      </mesh>
    </RigidBody>
  );
}

function CoastalSea({ dataset, reflectionsEnabled }: { dataset: TrackDataset; reflectionsEnabled: boolean }) {
  const sample = dataset.samples[Math.round(0.5 * dataset.samples.length)];
  const center = sample.position.clone().addScaledVector(sample.right, 450);
  return (
    <mesh position={[center.x, -0.06, center.z]} rotation={[-Math.PI / 2, sample.yaw, 0]}>
      <planeGeometry args={[550, 300]} />
      <meshPhysicalMaterial color="#14566b" roughness={reflectionsEnabled ? 0.22 : 0.36} metalness={0.24}
        clearcoat={0.62} clearcoatRoughness={0.25} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function MapIdentityLandmarks({ dataset, shadowsEnabled, reflectionsEnabled }: {
  dataset: TrackDataset;
  shadowsEnabled: boolean;
  reflectionsEnabled: boolean;
}) {
  if (dataset.id === 'harbor-circuit') {
    return <group>
      <HarborPortYard dataset={dataset} shadowsEnabled={shadowsEnabled} />
      <HarborBridge dataset={dataset} t={0.38} shadowsEnabled={shadowsEnabled} />
      <HarborBridge dataset={dataset} t={0.72} shadowsEnabled={shadowsEnabled} />
    </group>;
  }
  if (dataset.id === 'coastal-expressway') {
    return <group>
      <CoastalSea dataset={dataset} reflectionsEnabled={reflectionsEnabled} />
      <CoastalTunnel dataset={dataset} shadowsEnabled={shadowsEnabled} />
      <CoastalBridge dataset={dataset} shadowsEnabled={shadowsEnabled} />
    </group>;
  }
  // The Grand Tour already has a physical mountain tunnel, elevated river
  // bridges, forest runs, rocky passes and naturally elevated hairpins.
  return null;
}

