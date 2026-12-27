import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import { Text } from '@react-three/drei';
import { CuboidCollider, RigidBody, TrimeshCollider } from '@react-three/rapier';
import type { TrackDataset } from '../../../maps/harborCircuitData';
import { createOffRoadBoundarySegments, loadRoadCollision, readRoadCollision } from '../../../engine/offRoadCollision';
import { OffRoadStaticVisuals } from './OffRoadStaticVisuals';

interface OffRoadEnvironmentProps {
  dataset: TrackDataset;
  shadowsEnabled: boolean;
  activeCheckpointIndex: number;
  countdownTick: number;
}

export function OffRoadEnvironment({ dataset, shadowsEnabled, activeCheckpointIndex, countdownTick }: OffRoadEnvironmentProps) {
  const { scene } = useGLTF('/maps/new-map.glb');
  const scale = dataset.worldScale;
  const collisionResource = useMemo(() => loadRoadCollision(scene, dataset, scale), [scene, dataset, scale]);
  const collision = readRoadCollision(collisionResource);
  useEffect(() => {
    if (import.meta.env.DEV) console.info('[offroad-collider-metrics]', JSON.stringify(collision.stats));
  }, [collision]);
  const boundaries = useMemo(
    () => createOffRoadBoundarySegments(dataset, 7, collision.roadSurfaceHeights),
    [dataset, collision.roadSurfaceHeights]
  );
  return (
    <group>
      <ambientLight intensity={0.68} color="#ddd8c4" />
      <hemisphereLight args={['#dce7e8', '#494a3b', 1.15]} />
      <directionalLight position={[140 * scale, 180 * scale, -80 * scale]} intensity={2.1} castShadow={shadowsEnabled} />
      {/* Original authored Tahiti dirt track model and materials (CC-BY 4.0). */}
      <group scale={scale}>
        <OffRoadStaticVisuals source={scene} worldScale={scale} />
      </group>
      {collision.indices.length > 0 && (
        <RigidBody type="fixed" colliders={false} friction={0.95} restitution={0}>
          <TrimeshCollider args={[collision.positions, collision.indices]} friction={0.95} restitution={0} />
        </RigidBody>
      )}
      <RigidBody type="fixed" colliders={false} friction={0.85} restitution={0.02}>
        {boundaries.map((segment, index) => (
          <CuboidCollider
            key={`offroad-boundary-${index}`}
            args={[segment.halfThickness, segment.halfHeight, segment.halfLength]}
            position={segment.position}
            rotation={[0, segment.yaw, 0]}
            friction={0.85}
            restitution={0.02}
          />
        ))}
      </RigidBody>
      {dataset.checkpoints.map((checkpoint) => {
        const isStart = checkpoint.isStartFinish;
        const isNext = checkpoint.index === activeCheckpointIndex;
        const color = isStart ? '#f2d18d' : isNext ? '#f2d18d' : '#d7e0da';
        const s = scale;
        return (
          <group
            key={`offroad-checkpoint-${checkpoint.index}`}
            position={[checkpoint.position.x, checkpoint.position.y, checkpoint.position.z]}
            rotation={[0, checkpoint.yaw, 0]}
          >
            {isStart && (
              <group position={[0, 0.055 * s, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                {Array.from({ length: 12 }, (_, col) => Array.from({ length: 2 }, (_, row) => (
                  <mesh key={`${col}-${row}`} position={[-8.25 * s + col * 1.5 * s, (-1.5 + row * 1.5) * s, 0]}>
                    <planeGeometry args={[1.5 * s, 1.5 * s]} />
                    <meshBasicMaterial color={(col + row) % 2 ? '#182027' : '#f3f2e9'} />
                  </mesh>
                )))}
              </group>
            )}
            <mesh position={[-9.7 * s, 3.1 * s, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[0.42 * s, 6.2 * s, 0.42 * s]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={isNext ? 0.32 : 0.04} />
            </mesh>
            <mesh position={[9.7 * s, 3.1 * s, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[0.42 * s, 6.2 * s, 0.42 * s]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={isNext ? 0.32 : 0.04} />
            </mesh>
            <mesh position={[0, 6.1 * s, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[19.9 * s, 0.38 * s, 0.42 * s]} />
              <meshStandardMaterial color={isStart ? countdownTick > 0 ? '#b84034' : '#376b4a' : '#686b5c'} roughness={0.82} />
            </mesh>
            {isStart && (
              <Text position={[0, 6.18 * s, 0.26 * s]} fontSize={0.72 * s} color="#fff3d3" anchorX="center" anchorY="middle">
                OFF ROADING • START / FINISH
              </Text>
            )}
          </group>
        );
      })}
    </group>
  );
}

