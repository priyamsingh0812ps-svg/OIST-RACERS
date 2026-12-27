import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import { CuboidCollider, RigidBody, TrimeshCollider } from '@react-three/rapier';
import { BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute } from 'three';
import { MOSCOW_CIRCUIT_CONNECTORS } from '@oist-racers/shared';
import { createMoscowRoadExtensionGeometry } from '../../../engine/moscowRoadExtension';
import { moscowRoadColliderGroups } from '../../../engine/moscowRoadLayers';
import type { TrackDataset } from '../../../maps/harborCircuitData';
import { createOffRoadBoundarySegments, loadRoadCollision, readRoadCollision } from '../../../engine/offRoadCollision';
import { OffRoadStaticVisuals } from './OffRoadStaticVisuals';
import { useGameStore } from '../../../state/useGameStore';

function createMoscowConnectorGeometry(halfWidth: number) {
  const positions: number[] = [];
  const indices: number[] = [];

  MOSCOW_CIRCUIT_CONNECTORS.forEach(([start, end]) => {
    const dx = end[0] - start[0];
    const dz = end[2] - start[2];
    const length = Math.hypot(dx, dz);
    const steps = Math.max(2, Math.ceil(length / 2.5));
    const normalX = dz / length;
    const normalZ = -dx / length;
    const firstVertex = positions.length / 3;

    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const x = start[0] + dx * t;
      const y = start[1] + (end[1] - start[1]) * t + 0.015;
      const z = start[2] + dz * t;
      positions.push(
        x + normalX * halfWidth, y, z + normalZ * halfWidth,
        x - normalX * halfWidth, y, z - normalZ * halfWidth,
      );
      if (step < steps) {
        const left = firstVertex + step * 2;
        const right = left + 1;
        const nextLeft = left + 2;
        const nextRight = left + 3;
        indices.push(left, right, nextLeft, right, nextRight, nextLeft);
      }
    }
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(new Uint32BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return { geometry, positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

interface GlbRaceEnvironmentProps {
  dataset: TrackDataset;
  assetUrl: string;
  activeCheckpointIndex: number;
  countdownTick: number;
}

/** GLB environment whose physics is restricted to the configured route corridor. */
export function GlbRaceEnvironment({ dataset, assetUrl, activeCheckpointIndex, countdownTick }: GlbRaceEnvironmentProps) {
  const { scene } = useGLTF(assetUrl);
  const shadowsEnabled = useGameStore((state) => state.settings.shadowsEnabled);
  const scale = dataset.worldScale;
  const collisionOptions = useMemo(() => ({
    corridorRadiusWorld: (dataset.roadHalfWidth ?? 5) + 1.5,
    heightToleranceWorld: dataset.id === 'moscow-circuit' ? 0.45 : 3.5,
  }), [dataset.id, dataset.roadHalfWidth]);
  const collisionResource = useMemo(
    () => loadRoadCollision(scene, dataset, scale, collisionOptions),
    [scene, dataset, scale, collisionOptions],
  );
  const collision = readRoadCollision(collisionResource);
  useEffect(() => {
    if (import.meta.env.DEV) console.info(`[${dataset.id}-collider-metrics]`, JSON.stringify(collision.stats));
  }, [collision, dataset.id]);

  const boundaries = useMemo(
    () => dataset.id === 'moscow-circuit'
      ? []
      : createOffRoadBoundarySegments(dataset, 7, collision.roadSurfaceHeights, dataset.roadHalfWidth),
    [dataset, collision.roadSurfaceHeights],
  );
  const moscowRoadExtensions = useMemo(
    () => dataset.id === 'moscow-circuit'
      ? createMoscowRoadExtensionGeometry(dataset, collision.roadSurfaceHeights, 2.45, dataset.roadHalfWidth ?? 4.5, collision.roadSurfaceCoverage)
      : null,
    [dataset, collision.roadSurfaceHeights, collision.roadSurfaceCoverage],
  );
  const moscowConnectors = useMemo(
    () => dataset.id === 'moscow-circuit' ? createMoscowConnectorGeometry(dataset.roadHalfWidth ?? 2.6) : null,
    [dataset.id, dataset.roadHalfWidth],
  );

  return (
    <group>
      <ambientLight intensity={0.72} color="#dce6ef" />
      <hemisphereLight args={['#d8e7ef', '#41483e', 1.05]} />
      <directionalLight position={[140 * scale, 180 * scale, -80 * scale]} intensity={2.0} castShadow={shadowsEnabled} />
      <group scale={scale}>
        <OffRoadStaticVisuals source={scene} worldScale={scale} />
      </group>
      {moscowConnectors && (
        <mesh geometry={moscowConnectors.geometry} receiveShadow>
          <meshStandardMaterial color="#55595a" roughness={0.96} metalness={0.02} />
        </mesh>
      )}
      {moscowRoadExtensions && (
        <>
          <mesh geometry={moscowRoadExtensions.geometry} receiveShadow>
            <meshStandardMaterial color="#55595a" roughness={0.96} metalness={0.02} />
          </mesh>
          <RigidBody type="fixed" colliders={false} friction={0.92} restitution={0}>
            {moscowRoadExtensions.collisionLayers.map((layer) => (
              <TrimeshCollider
                key={layer.color}
                args={[layer.positions, layer.indices]}
                collisionGroups={moscowRoadColliderGroups(layer.color)}
                friction={0.92}
                restitution={0}
              />
            ))}
          </RigidBody>
        </>
      )}
      {/* Moscow's authored decks overlap its connecting ramps. The generated
          surface follows the route through those transitions and supplies the
          complete road collider without introducing deck edges in the lane. */}
      {dataset.id !== 'moscow-circuit' && collision.indices.length > 0 && (
        <RigidBody type="fixed" colliders={false} friction={0.92} restitution={0}>
          <TrimeshCollider args={[collision.positions, collision.indices]} friction={0.92} restitution={0} />
        </RigidBody>
      )}
      <RigidBody type="fixed" colliders={false} friction={0.8} restitution={0.02}>
        {boundaries.map((segment, index) => (
          <CuboidCollider
            key={`${dataset.id}-edge-${index}`}
            args={[segment.halfThickness, segment.halfHeight, segment.halfLength]}
            position={segment.position}
            rotation={[0, segment.yaw, 0]}
            friction={0.8}
            restitution={0.02}
          />
        ))}
      </RigidBody>
      {dataset.checkpoints.map((checkpoint) => {
        const start = checkpoint.isStartFinish;
        const active = checkpoint.index === activeCheckpointIndex;
        const halfWidth = dataset.roadHalfWidth ?? 5;
        const color = active || start ? '#f2c96d' : '#9baab3';
        return (
          <group key={`${dataset.id}-checkpoint-${checkpoint.index}`} position={checkpoint.position} rotation={[0, checkpoint.yaw, 0]}>
            <mesh position={[-halfWidth, 1.8, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[0.28, 3.6, 0.28]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 0.24 : 0.04} />
            </mesh>
            <mesh position={[halfWidth, 1.8, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[0.28, 3.6, 0.28]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 0.24 : 0.04} />
            </mesh>
            <mesh position={[0, 3.55, 0]}>
              <boxGeometry args={[halfWidth * 2 + 0.28, 0.22, 0.28]} />
              <meshStandardMaterial color={start && countdownTick > 0 ? '#b84034' : color} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

