import { useMemo } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { getTrackObstacles } from '../../../engine/trackObstacles';
import type { TrackDataset } from '../../../maps/harborCircuitData';

export function TracksideObstacles({ dataset, shadowsEnabled }: { dataset: TrackDataset; shadowsEnabled: boolean }) {
  const obstacles = useMemo(() => getTrackObstacles(dataset), [dataset]);
  return (
    <group>
      {obstacles.map((obstacle) => {
        const position: [number, number, number] = [obstacle.x, obstacle.y, obstacle.z];
        const rotation: [number, number, number] = [0, obstacle.yaw, 0];
        if (obstacle.kind === 'cone') {
          return (
            <RigidBody key={obstacle.id} type="dynamic" colliders={false} position={[obstacle.x, obstacle.y + 0.43, obstacle.z]} rotation={rotation} mass={7} linearDamping={0.22} angularDamping={0.28} ccd>
              <CuboidCollider args={[0.24, 0.43, 0.24]} friction={0.62} restitution={0.18} />
              <mesh castShadow={shadowsEnabled}>
                <coneGeometry args={[0.29, 0.86, 10]} />
                <meshStandardMaterial color="#f97316" roughness={0.7} />
              </mesh>
              <mesh position={[0, -0.08, 0]}>
                <cylinderGeometry args={[0.205, 0.24, 0.12, 10]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.55} />
              </mesh>
            </RigidBody>
          );
        }

        if (obstacle.kind === 'barricade') {
          return (
            <RigidBody key={obstacle.id} type="fixed" colliders={false} position={[obstacle.x, obstacle.y, obstacle.z]} rotation={rotation}>
              <CuboidCollider args={[1.15, 0.64, 0.16]} friction={0.72} restitution={0.04} />
              <mesh position={[0, 0.62, 0]} castShadow={shadowsEnabled} receiveShadow={shadowsEnabled}>
                <boxGeometry args={[2.3, 1.12, 0.24]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.7} />
              </mesh>
              {[-0.78, 0, 0.78].map((x) => (
                <mesh key={x} position={[x, 0.62, 0.13]} rotation={[0, 0, -0.42]}>
                  <boxGeometry args={[0.28, 1.35, 0.035]} />
                  <meshStandardMaterial color="#ef4444" roughness={0.72} />
                </mesh>
              ))}
              <mesh position={[-0.82, 0.12, 0]} castShadow={shadowsEnabled}>
                <boxGeometry args={[0.18, 0.28, 0.42]} />
                <meshStandardMaterial color="#374151" roughness={0.82} />
              </mesh>
              <mesh position={[0.82, 0.12, 0]} castShadow={shadowsEnabled}>
                <boxGeometry args={[0.18, 0.28, 0.42]} />
                <meshStandardMaterial color="#374151" roughness={0.82} />
              </mesh>
            </RigidBody>
          );
        }

        if (obstacle.kind === 'service-van') {
          return (
            <RigidBody key={obstacle.id} type="fixed" colliders={false} position={position} rotation={rotation}>
              <CuboidCollider args={[1.16, 0.95, 2.3]} position={[0, 0.95, 0]} friction={0.82} restitution={0.02} />
              <mesh position={[0, 0.7, 0]} castShadow={shadowsEnabled} receiveShadow={shadowsEnabled}>
                <boxGeometry args={[2.15, 1.25, 4.35]} />
                <meshStandardMaterial color="#e5e7eb" roughness={0.58} metalness={0.12} />
              </mesh>
              <mesh position={[0, 1.55, -0.35]} castShadow={shadowsEnabled}>
                <boxGeometry args={[1.76, 0.88, 1.75]} />
                <meshStandardMaterial color="#d1d5db" roughness={0.48} metalness={0.16} />
              </mesh>
              <mesh position={[0, 1.57, 0.55]}>
                <boxGeometry args={[1.48, 0.55, 0.04]} />
                <meshStandardMaterial color="#21384b" roughness={0.2} metalness={0.35} />
              </mesh>
              <mesh position={[0, 1.35, -0.95]}>
                <boxGeometry args={[1.8, 0.16, 0.09]} />
                <meshStandardMaterial color="#facc15" emissive="#f59e0b" emissiveIntensity={0.16} />
              </mesh>
              {[-1, 1].flatMap((side) => [-1.35, 1.35].map((z) => (
                <mesh key={`${side}-${z}`} position={[side * 1.04, 0.38, z]} rotation={[0, 0, Math.PI / 2]} castShadow={shadowsEnabled}>
                  <cylinderGeometry args={[0.39, 0.39, 0.2, 16]} />
                  <meshStandardMaterial color="#20252b" roughness={0.92} />
                </mesh>
              )))}
              <mesh position={[0.78, 0.91, 2.19]}>
                <boxGeometry args={[0.28, 0.2, 0.06]} />
                <meshStandardMaterial color="#fef3c7" emissive="#fbbf24" emissiveIntensity={0.4} />
              </mesh>
            </RigidBody>
          );
        }

        if (obstacle.kind === 'tire-stack') {
          return (
            <RigidBody key={obstacle.id} type="fixed" colliders={false} position={position} rotation={rotation}>
              <CuboidCollider args={[0.72, 0.62, 0.72]} position={[0, 0.62, 0]} friction={0.95} restitution={0.02} />
              {[0.2, 0.58, 0.96].map((y) => (
                <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow={shadowsEnabled}>
                  <torusGeometry args={[0.43, 0.17, 10, 18]} />
                  <meshStandardMaterial color="#20252b" roughness={0.96} />
                </mesh>
              ))}
            </RigidBody>
          );
        }

        return (
          <RigidBody key={obstacle.id} type="fixed" colliders={false} position={[obstacle.x, obstacle.y, obstacle.z]} rotation={rotation}>
            <CuboidCollider args={[0.1, 1.12, 0.1]} position={[0, 1.12, 0]} />
            <CuboidCollider args={[0.78, 0.56, 0.12]} position={[0, 2.23, 0]} />
            <mesh position={[0, 2.23, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[1.56, 1.12, 0.24]} />
              <meshStandardMaterial color="#facc15" roughness={0.68} />
            </mesh>
            <mesh position={[0, 2.23, 0.14]}>
              <boxGeometry args={[1.28, 0.82, 0.04]} />
              <meshStandardMaterial color="#1f2937" roughness={0.8} />
            </mesh>
            <mesh position={[0, 2.23, 0.18]}>
              <boxGeometry args={[0.98, 0.16, 0.03]} />
              <meshBasicMaterial color="#f8fafc" />
            </mesh>
          </RigidBody>
        );
      })}
    </group>
  );
}

