import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import { CuboidCollider, RigidBody, TrimeshCollider } from '@react-three/rapier';
import type { TrackDataset } from '../../../maps/harborCircuitData';
import { createOffRoadBoundarySegments, loadRoadCollision, readRoadCollision } from '../../../engine/offRoadCollision';
import { OffRoadStaticVisuals } from './OffRoadStaticVisuals';
import { useGameStore } from '../../../state/useGameStore';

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
    heightToleranceWorld: 3.5,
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
    () => createOffRoadBoundarySegments(dataset, 7, collision.roadSurfaceHeights, dataset.roadHalfWidth),
    [dataset, collision.roadSurfaceHeights],
  );

  return (
    <group>
      <ambientLight intensity={0.72} color="#dce6ef" />
      <hemisphereLight args={['#d8e7ef', '#41483e', 1.05]} />
      <directionalLight position={[140 * scale, 180 * scale, -80 * scale]} intensity={2.0} castShadow={shadowsEnabled} />
      <group scale={scale}>
        <OffRoadStaticVisuals source={scene} worldScale={scale} />
      </group>
      {collision.indices.length > 0 && (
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

