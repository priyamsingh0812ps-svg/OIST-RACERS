import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type {
  BodySilhouette,
  DecalStyle,
  ExhaustStyle,
  PlateStyle,
  RimStyle,
  SpoilerStyle,
  VehicleCustomization,
  VehicleSpec,
} from '@oist-racers/shared';
import { configureImportedWheelRigs, disposeGeneratedWheelGeometry, wheelSpinDelta } from './vehicleWheelRigs';

interface PreviewCarModelProps {
  spec: VehicleSpec;
  customization: VehicleCustomization;
  spinWheels?: boolean;
  speedRef?: MutableRefObject<number>;
  steerAngleRef?: MutableRefObject<number>;
  wheelOffsetsRef?: MutableRefObject<[number, number, number, number]>;
  isBrakingRef?: MutableRefObject<boolean>;
  isBoostingRef?: MutableRefObject<boolean>;
  castShadow?: boolean;
  onReady?: () => void;
}

function WheelAssembly({
  position,
  wheelIndex,
  isFront,
  rimStyle,
  rimColor,
  accentColor,
  spinWheels,
  speedRef,
  steerAngleRef,
  wheelOffsetsRef,
  castShadow,
}: {
  position: [number, number, number];
  wheelIndex: 0 | 1 | 2 | 3;
  isFront: boolean;
  rimStyle: RimStyle;
  rimColor: string;
  accentColor: string;
  spinWheels?: boolean;
  speedRef?: MutableRefObject<number>;
  steerAngleRef?: MutableRefObject<number>;
  wheelOffsetsRef?: MutableRefObject<[number, number, number, number]>;
  castShadow?: boolean;
}) {
  const mountRef = useRef<THREE.Group>(null);
  const steerRef = useRef<THREE.Group>(null);
  const wheelRef = useRef<THREE.Group>(null);
  const isLeft = position[0] < 0;

  useFrame((_, delta) => {
    if (mountRef.current && wheelOffsetsRef) {
      const targetY = position[1] + wheelOffsetsRef.current[wheelIndex];
      mountRef.current.position.y = THREE.MathUtils.lerp(
        mountRef.current.position.y,
        targetY,
        Math.min(1, delta * 24)
      );
    }
    if (steerRef.current && isFront && steerAngleRef) {
      steerRef.current.rotation.y = steerAngleRef.current;
    }
    if (!wheelRef.current) return;
    if (speedRef) {
      wheelRef.current.rotation.x += (speedRef.current / 0.37) * delta;
    } else if (spinWheels) {
      wheelRef.current.rotation.x += delta * 9;
    }
  });

  const spokeCount =
    rimStyle === 'five-spoke' ? 5 : rimStyle === 'turbine' ? 7 : rimStyle === 'mesh' ? 10 : 0;

  return (
    <group ref={mountRef} position={position}>
      <group ref={steerRef}>
        <group ref={wheelRef}>
          {/* Tire */}
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow={castShadow}>
            <cylinderGeometry args={[0.37, 0.37, 0.28, 28]} />
            <meshStandardMaterial color="#111827" roughness={0.85} metalness={0.1} />
          </mesh>

          {/* Inner rim barrel */}
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.25, 0.25, 0.29, 24]} />
            <meshStandardMaterial color={rimColor} roughness={0.28} metalness={0.85} />
          </mesh>

          {/* Aero-disc cover or spoke pattern */}
          {rimStyle === 'aero-disc' ? (
            <mesh
              position={[isLeft ? -0.146 : 0.146, 0, 0]}
              rotation={[0, 0, Math.PI / 2]}
            >
              <cylinderGeometry args={[0.23, 0.23, 0.02, 24]} />
              <meshStandardMaterial color={rimColor} roughness={0.2} metalness={0.92} />
            </mesh>
          ) : (
            Array.from({ length: spokeCount }).map((_, idx) => {
              const angle = (idx / spokeCount) * Math.PI * 2;
              const tilt = rimStyle === 'turbine' ? 0.25 : 0;
              return (
                <mesh
                  key={idx}
                  position={[isLeft ? -0.145 : 0.145, 0, 0]}
                  rotation={[angle + tilt, 0, 0]}
                >
                  <boxGeometry args={[0.025, 0.42, rimStyle === 'mesh' ? 0.028 : 0.05]} />
                  <meshStandardMaterial color={rimColor} roughness={0.25} metalness={0.9} />
                </mesh>
              );
            })
          )}

          {/* Center lock nut */}
          <mesh position={[isLeft ? -0.155 : 0.155, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.05, 0.05, 0.03, 12]} />
            <meshStandardMaterial color={accentColor} roughness={0.3} metalness={0.8} />
          </mesh>
        </group>

        {/* Brake caliper */}
        <mesh position={[isLeft ? -0.04 : 0.04, 0.05, -0.14]}>
          <boxGeometry args={[0.12, 0.13, 0.08]} />
          <meshStandardMaterial color={accentColor} roughness={0.35} metalness={0.6} />
        </mesh>
      </group>
    </group>
  );
}

function SpoilerMesh({
  style,
  paintColor,
  accentColor,
  castShadow,
}: {
  style: SpoilerStyle;
  paintColor: string;
  accentColor: string;
  castShadow?: boolean;
}) {
  if (style === 'none') return null;

  if (style === 'lip') {
    return (
      <mesh position={[0, 0.85, -2.02]} rotation={[-0.2, 0, 0]} castShadow={castShadow}>
        <boxGeometry args={[1.68, 0.07, 0.22]} />
        <meshStandardMaterial color={paintColor} roughness={0.25} metalness={0.8} />
      </mesh>
    );
  }

  const isSwan = style === 'swan-neck';
  return (
    <group position={[0, isSwan ? 1.15 : 1.07, -2.02]}>
      <mesh rotation={[-0.08, 0, 0]} castShadow={castShadow}>
        <boxGeometry args={[1.92, 0.055, 0.34]} />
        <meshStandardMaterial color="#0f172a" roughness={0.25} metalness={0.85} />
      </mesh>
      {[-0.96, 0.96].map((x) => (
        <mesh key={x} position={[x, -0.04, 0]} castShadow={castShadow}>
          <boxGeometry args={[0.04, 0.22, 0.42]} />
          <meshStandardMaterial color={accentColor} roughness={0.3} metalness={0.7} />
        </mesh>
      ))}
      {[-0.46, 0.46].map((x) => (
        <mesh
          key={x}
          position={[x, isSwan ? -0.14 : -0.16, isSwan ? 0.08 : 0]}
          rotation={[isSwan ? -0.25 : 0.15, 0, 0]}
        >
          <boxGeometry args={[0.05, 0.32, 0.14]} />
          <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

function DecalLayer({
  style,
  accentColor,
  dims,
}: {
  style: DecalStyle;
  accentColor: string;
  dims: { bodyLen: number; bodyWidth: number; cabinZ: number; hoodSlope: number; cabinHeight: number };
}) {
  if (style === 'none') return null;

  if (style === 'racing-stripes') {
    return (
      <group>
        {[-0.22, 0.22].map((x) => (
          <group key={x}>
            <mesh position={[x, 0.795, dims.bodyLen * 0.25]} rotation={[dims.hoodSlope, 0, 0]}>
              <boxGeometry args={[0.14, 0.015, dims.bodyLen * 0.35]} />
              <meshStandardMaterial color={accentColor} roughness={0.25} metalness={0.6} />
            </mesh>
            <mesh position={[x, 0.96 + dims.cabinHeight / 2 + 0.015, dims.cabinZ]}>
              <boxGeometry args={[0.14, 0.015, 1.72]} />
              <meshStandardMaterial color={accentColor} roughness={0.25} metalness={0.6} />
            </mesh>
            <mesh position={[x, 0.845, -dims.bodyLen * 0.28]}>
              <boxGeometry args={[0.14, 0.015, dims.bodyLen * 0.28]} />
              <meshStandardMaterial color={accentColor} roughness={0.25} metalness={0.6} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  if (style === 'side-bolt') {
    return (
      <group>
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (dims.bodyWidth / 2 + 0.015), 0.56, 0.05]}>
            <mesh rotation={[0.35, 0, 0]}>
              <boxGeometry args={[0.018, 0.14, 1.65]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={accentColor}
                emissiveIntensity={0.45}
              />
            </mesh>
            <mesh position={[0, 0.11, -0.55]} rotation={[-0.45, 0, 0]}>
              <boxGeometry args={[0.018, 0.09, 0.9]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  // 'apex-number': Door roundels + hood racing emblem
  return (
    <group>
      {[-1, 1].map((side) => (
        <group
          key={side}
          position={[side * (dims.bodyWidth / 2 + 0.015), 0.56, 0.05]}
          rotation={[0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}
        >
          <mesh>
            <circleGeometry args={[0.24, 24]} />
            <meshBasicMaterial color="#f8fafc" />
          </mesh>
          <Text
            position={[0, 0, 0.01]}
            fontSize={0.22}
            color="#0f172a"
            anchorX="center"
            anchorY="middle"
          >
            01
          </Text>
        </group>
      ))}
      <mesh position={[0, 0.798, dims.bodyLen * 0.26]} rotation={[-Math.PI / 2 + dims.hoodSlope, 0, 0]}>
        <circleGeometry args={[0.32, 24]} />
        <meshBasicMaterial color={accentColor} />
      </mesh>
    </group>
  );
}

function ExhaustSystem({
  style,
  bodyLen,
}: {
  style: ExhaustStyle;
  bodyLen: number;
}) {
  const z = -bodyLen / 2 - 0.11;
  const color = style === 'center-carbon' ? '#1e293b' : style === 'flame-burnt' ? '#38bdf8' : '#cbd5e1';
  const emissive = style === 'flame-burnt' ? '#0284c7' : '#000000';

  if (style === 'center-carbon') {
    return (
      <group position={[0, 0.31, z]}>
        {[-0.14, 0.14].map((x) => (
          <mesh key={x} position={[x, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.09, 0.1, 0.22, 12]} />
            <meshStandardMaterial color="#0f172a" roughness={0.35} metalness={0.85} />
          </mesh>
        ))}
      </group>
    );
  }

  const offsets =
    style === 'quad-titanium' ? [-0.66, -0.46, 0.46, 0.66] : [-0.52, 0.52];

  return (
    <group position={[0, 0.31, z]}>
      {offsets.map((x) => (
        <mesh key={x} position={[x, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.075, 0.085, 0.22, 14]} />
          <meshStandardMaterial
            color={color}
            emissive={emissive}
            emissiveIntensity={style === 'flame-burnt' ? 0.55 : 0}
            roughness={0.22}
            metalness={0.92}
          />
        </mesh>
      ))}
    </group>
  );
}

function LicensePlate({
  text,
  style,
  bodyLen,
}: {
  text: string;
  style: PlateStyle;
  bodyLen: number;
}) {
  const bg =
    style === 'euro-white' ? '#f8fafc' : style === 'gold-vip' ? '#fbbf24' : '#0b1120';
  const fg =
    style === 'euro-white' ? '#0f172a' : style === 'gold-vip' ? '#111827' : '#38bdf8';
  const border =
    style === 'euro-white' ? '#2563eb' : style === 'gold-vip' ? '#fef08a' : '#00d8ff';
  const label = (text || 'OIST-01').toUpperCase().slice(0, 8);

  return (
    <group>
      {/* Rear Plate */}
      <group position={[0, 0.47, -bodyLen / 2 - 0.025]} rotation={[0, Math.PI, 0]}>
        <mesh>
          <boxGeometry args={[0.62, 0.16, 0.02]} />
          <meshStandardMaterial color={border} roughness={0.3} metalness={0.7} />
        </mesh>
        <mesh position={[0, 0, 0.008]}>
          <planeGeometry args={[0.58, 0.13]} />
          <meshBasicMaterial color={bg} />
        </mesh>
        <Text
          position={[0, 0, 0.015]}
          fontSize={0.075}
          color={fg}
          anchorX="center"
          anchorY="middle"
        >
          {label}
        </Text>
      </group>

      {/* Front Plate */}
      <group position={[0, 0.38, bodyLen / 2 + 0.025]}>
        <mesh>
          <boxGeometry args={[0.56, 0.14, 0.02]} />
          <meshStandardMaterial color={border} roughness={0.3} metalness={0.7} />
        </mesh>
        <mesh position={[0, 0, 0.008]}>
          <planeGeometry args={[0.52, 0.11]} />
          <meshBasicMaterial color={bg} />
        </mesh>
        <Text
          position={[0, 0, 0.015]}
          fontSize={0.068}
          color={fg}
          anchorX="center"
          anchorY="middle"
        >
          {label}
        </Text>
      </group>
    </group>
  );
}

const SILHOUETTE_PROPORTIONS: Record<
  BodySilhouette,
  { bodyLen: number; bodyWidth: number; cabinZ: number; hoodSlope: number; cabinHeight: number }
> = {
  supercar: { bodyLen: 4.35, bodyWidth: 1.94, cabinZ: -0.15, hoodSlope: 0.09, cabinHeight: 0.48 },
  tuner: { bodyLen: 4.2, bodyWidth: 1.86, cabinZ: -0.1, hoodSlope: 0.05, cabinHeight: 0.54 },
  muscle: { bodyLen: 4.48, bodyWidth: 1.96, cabinZ: -0.3, hoodSlope: 0.02, cabinHeight: 0.52 },
  'hyper-ev': { bodyLen: 4.42, bodyWidth: 2.0, cabinZ: 0.05, hoodSlope: 0.12, cabinHeight: 0.44 },
  'awd-coupe': { bodyLen: 4.62, bodyWidth: 2.0, cabinZ: -0.26, hoodSlope: 0.04, cabinHeight: 0.5 },
  'mid-engine-v10': { bodyLen: 4.42, bodyWidth: 1.98, cabinZ: 0.2, hoodSlope: 0.12, cabinHeight: 0.41 },
  'track-coupe': { bodyLen: 4.55, bodyWidth: 1.94, cabinZ: -0.42, hoodSlope: 0.02, cabinHeight: 0.43 },
  'sport-sedan': { bodyLen: 4.7, bodyWidth: 2.0, cabinZ: -0.23, hoodSlope: 0.015, cabinHeight: 0.55 },
  'aero-hypercar': { bodyLen: 4.4, bodyWidth: 2.02, cabinZ: 0.2, hoodSlope: 0.1, cabinHeight: 0.42 },
};

function createSculptedChassis(width: number, length: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // Top-down tapered nose and flared rear shoulders, extruded into the lower body.
  shape.moveTo(-width * 0.28, -length * 0.5);
  shape.lineTo(-width * 0.43, -length * 0.44);
  shape.lineTo(-width * 0.49, -length * 0.24);
  shape.lineTo(-width * 0.5, length * 0.23);
  shape.lineTo(-width * 0.44, length * 0.46);
  shape.lineTo(-width * 0.28, length * 0.5);
  shape.lineTo(width * 0.28, length * 0.5);
  shape.lineTo(width * 0.44, length * 0.46);
  shape.lineTo(width * 0.5, length * 0.23);
  shape.lineTo(width * 0.5, -length * 0.24);
  shape.lineTo(width * 0.43, -length * 0.44);
  shape.lineTo(width * 0.28, -length * 0.5);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.46,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.055,
    bevelThickness: 0.045,
    curveSegments: 3,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0.31, 0);
  geometry.computeVertexNormals();
  return geometry;
}

export function PreviewCarModel(props: PreviewCarModelProps) {
  if (props.spec.modelAsset) return <ImportedCarModel {...props} />;
  return <ProceduralCarModel {...props} />;
}

function ImportedCarModel({
  spec,
  speedRef,
  steerAngleRef,
  spinWheels = false,
  castShadow = true,
  wheelOffsetsRef,
  onReady,
}: PreviewCarModelProps) {
  const asset = spec.modelAsset!;
  const { scene } = useGLTF(asset.url);
  useEffect(() => {
    onReady?.();
  }, [onReady, scene]);
  const importedScene = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) {
        const mesh = object as THREE.Mesh;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
      }
    });
    return clone;
  }, [scene, castShadow]);
  const wheelNodes = useMemo(() => {
    return configureImportedWheelRigs(importedScene, spec).map((rig) => ({ ...rig, angle: 0 }));
  }, [importedScene, spec]);
  const wheelRigsMountedRef = useRef(false);
  const activeWheelRigsRef = useRef(wheelNodes);
  useEffect(() => {
    wheelRigsMountedRef.current = true;
    activeWheelRigsRef.current = wheelNodes;
    return () => {
      wheelRigsMountedRef.current = false;
      queueMicrotask(() => {
        if (!wheelRigsMountedRef.current || activeWheelRigsRef.current !== wheelNodes) {
          disposeGeneratedWheelGeometry(wheelNodes);
        }
      });
    };
  }, [wheelNodes]);

  useFrame((_, delta) => {
    for (const wheel of wheelNodes) {
      const speed = speedRef?.current;
      const radius = asset.wheelRadii?.[wheel.wheelIndex] ?? 0.37;
      if (speed !== undefined) wheel.angle += wheelSpinDelta(speed, radius, delta);
      else if (spinWheels) wheel.angle += delta * 9;
      wheel.spinPivot.rotation.x = wheel.angle;
      wheel.steerPivot.rotation.y = wheel.front ? (steerAngleRef?.current ?? 0) : 0;
      const suspensionOffset = wheelOffsetsRef?.current[wheel.wheelIndex] ?? 0;
      wheel.steerPivot.position.y = wheel.baseY + suspensionOffset / asset.scale;
    }
  });

  return (
    <group dispose={null} scale={asset.scale} rotation={[0, asset.rotationY ?? 0, 0]}>
      <primitive object={importedScene} position={asset.offset ?? [0, 0, 0]} />
    </group>
  );
}

function ProceduralCarModel({
  spec,
  customization,
  spinWheels = false,
  speedRef,
  steerAngleRef,
  wheelOffsetsRef,
  isBrakingRef,
  isBoostingRef,
  castShadow = true,
  onReady,
}: PreviewCarModelProps) {
  useEffect(() => {
    onReady?.();
  }, [onReady]);
  const dims = SILHOUETTE_PROPORTIONS[spec.silhouette];
  const chassisGeometry = useMemo(
    () => createSculptedChassis(dims.bodyWidth, dims.bodyLen),
    [dims.bodyWidth, dims.bodyLen]
  );
  const taillightMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const nitroLeftRef = useRef<THREE.Mesh>(null);
  const nitroRightRef = useRef<THREE.Mesh>(null);

  useEffect(() => () => chassisGeometry.dispose(), [chassisGeometry]);

  useFrame((state) => {
    if (taillightMatRef.current) {
      taillightMatRef.current.emissiveIntensity = isBrakingRef?.current ? 5.5 : 2.2;
    }
    const boosting = Boolean(isBoostingRef?.current);
    const flicker = boosting ? 0.85 + Math.sin(state.clock.elapsedTime * 48) * 0.22 : 0;
    if (nitroLeftRef.current) {
      nitroLeftRef.current.visible = boosting;
      nitroLeftRef.current.scale.set(1, flicker, 1);
    }
    if (nitroRightRef.current) {
      nitroRightRef.current.visible = boosting;
      nitroRightRef.current.scale.set(1, flicker, 1);
    }
  });

  const materialProps = useMemo(() => {
    switch (customization.paintFinish) {
      case 'matte':
        return { roughness: 0.72, metalness: 0.2, clearcoat: 0.05 };
      case 'satin':
        return { roughness: 0.42, metalness: 0.55, clearcoat: 0.35 };
      case 'chrome':
        return { roughness: 0.1, metalness: 0.98, clearcoat: 1.0 };
      case 'metallic':
      default:
        return { roughness: 0.2, metalness: 0.78, clearcoat: 0.9 };
    }
  }, [customization.paintFinish]);

  return (
    <group>
      {/* Main lower sculpted chassis */}
      <mesh geometry={chassisGeometry} castShadow={castShadow} receiveShadow>
        <meshPhysicalMaterial
          color={customization.paintColor}
          roughness={materialProps.roughness}
          metalness={materialProps.metalness}
          clearcoat={materialProps.clearcoat}
          clearcoatRoughness={0.12}
        />
      </mesh>

      {/* Sloped front hood */}
      <mesh
        position={[0, 0.67, dims.bodyLen * 0.25]}
        rotation={[dims.hoodSlope, 0, 0]}
        castShadow={castShadow}
      >
        <boxGeometry args={[dims.bodyWidth * 0.88, 0.24, dims.bodyLen * 0.36]} />
        <meshPhysicalMaterial
          color={customization.paintColor}
          roughness={materialProps.roughness}
          metalness={materialProps.metalness}
          clearcoat={materialProps.clearcoat}
        />
      </mesh>

      {/* Rear haunches / deck */}
      <mesh position={[0, 0.72, -dims.bodyLen * 0.28]} castShadow={castShadow}>
        <boxGeometry args={[dims.bodyWidth * 0.94, 0.24, dims.bodyLen * 0.3]} />
        <meshPhysicalMaterial
          color={customization.paintColor}
          roughness={materialProps.roughness}
          metalness={materialProps.metalness}
          clearcoat={materialProps.clearcoat}
        />
      </mesh>

      {/* Glazed cabin with a simple, visible cockpit */}
      <group position={[0, 0, dims.cabinZ]}>
        <mesh position={[0, 0.96, 0]} castShadow={castShadow}>
          <boxGeometry args={[dims.bodyWidth * 0.72, dims.cabinHeight, 1.85]} />
          <meshPhysicalMaterial
            color="#263449"
            roughness={0.12}
            metalness={0.48}
            clearcoat={1}
            transparent
            opacity={0.72}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.79, 0.48]}>
          <boxGeometry args={[dims.bodyWidth * 0.62, 0.13, 0.38]} />
          <meshStandardMaterial color="#111318" roughness={0.72} />
        </mesh>
        {[-0.37, 0.37].map((x) => (
          <group key={`seat-${x}`} position={[x, 0.79, -0.22]}>
            <mesh position={[0, 0.08, 0]}>
              <boxGeometry args={[0.42, 0.16, 0.42]} />
              <meshStandardMaterial color="#17191f" roughness={0.82} />
            </mesh>
            <mesh position={[0, 0.31, -0.14]} rotation={[-0.12, 0, 0]}>
              <boxGeometry args={[0.38, 0.48, 0.14]} />
              <meshStandardMaterial color="#20232a" roughness={0.78} />
            </mesh>
            <mesh position={[0, 0.34, -0.065]}>
              <boxGeometry args={[0.035, 0.36, 0.018]} />
              <meshStandardMaterial color={customization.accentColor} roughness={0.48} />
            </mesh>
          </group>
        ))}
        <mesh position={[-0.12, 0.86, 0.44]} rotation={[0.12, 0, 0.08]}>
          <torusGeometry args={[0.105, 0.018, 8, 18]} />
          <meshStandardMaterial color="#aeb7c5" roughness={0.35} metalness={0.82} />
        </mesh>
        <mesh position={[0, 0.83, 0.72]} rotation={[-0.18, 0, 0]}>
          <boxGeometry args={[dims.bodyWidth * 0.56, 0.08, 0.16]} />
          <meshStandardMaterial color="#080a0f" roughness={0.4} />
        </mesh>
      </group>

      {/* Roof accent stripe */}
      <mesh position={[0, 0.96 + dims.cabinHeight / 2 + 0.01, dims.cabinZ]}>
        <boxGeometry args={[0.28, 0.02, 1.65]} />
        <meshStandardMaterial color={customization.accentColor} roughness={0.3} metalness={0.7} />
      </mesh>

      {/* Front carbon splitter */}
      <mesh position={[0, 0.28, dims.bodyLen / 2 + 0.04]} castShadow={castShadow}>
        <boxGeometry args={[dims.bodyWidth * 0.98, 0.06, 0.32]} />
        <meshStandardMaterial color="#0f172a" roughness={0.45} metalness={0.6} />
      </mesh>

      {/* Side aero skirts */}
      {[-dims.bodyWidth / 2 - 0.02, dims.bodyWidth / 2 + 0.02].map((x) => (
        <mesh key={x} position={[x, 0.31, 0]}>
          <boxGeometry args={[0.08, 0.1, dims.bodyLen * 0.62]} />
          <meshStandardMaterial color="#0f172a" roughness={0.4} metalness={0.65} />
        </mesh>
      ))}

      {/* Sculpted fender arches and mirrors */}
      {[-1, 1].map((side) => (
        <group key={`fender-${side}`}>
          {[1.38, -1.36].map((z) => (
            <mesh key={z} position={[side * (dims.bodyWidth / 2 - 0.04), 0.43, z]} rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[0.46, 0.045, 8, 24, Math.PI]} />
              <meshStandardMaterial color={customization.paintColor} roughness={0.28} metalness={0.68} />
            </mesh>
          ))}
          <mesh position={[side * (dims.bodyWidth / 2 + 0.11), 0.91, dims.cabinZ + 0.55]} rotation={[0, 0, side * -0.08]}>
            <boxGeometry args={[0.26, 0.1, 0.2]} />
            <meshStandardMaterial color={customization.paintColor} roughness={0.24} metalness={0.72} />
          </mesh>
          <mesh position={[side * (dims.bodyWidth / 2 + 0.115), 0.915, dims.cabinZ + 0.55]}>
            <boxGeometry args={[0.02, 0.055, 0.13]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      ))}

      {spec.silhouette === 'sport-sedan' && [-1, 1].map((side) => (
        <group key={`sedan-door-${side}`} position={[side * (dims.bodyWidth / 2 + 0.012), 0.59, -0.06]}>
          {[-0.52, 0.48].map((z) => (
            <mesh key={z} position={[0, 0, z]}>
              <boxGeometry args={[0.016, 0.29, 0.018]} />
              <meshStandardMaterial color="#20232a" roughness={0.58} />
            </mesh>
          ))}
          <mesh position={[side * 0.004, 0.095, -0.1]}>
            <boxGeometry args={[0.018, 0.025, 0.16]} />
            <meshStandardMaterial color="#d1d5db" metalness={0.86} roughness={0.22} />
          </mesh>
        </group>
      ))}

      {/* Dark lower grille and side cooling ducts */}
      <mesh position={[0, 0.46, dims.bodyLen / 2 + 0.025]}>
        <boxGeometry args={[dims.bodyWidth * 0.58, 0.15, 0.035]} />
        <meshStandardMaterial color="#080a0e" roughness={0.75} metalness={0.25} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={`duct-${side}`} position={[side * (dims.bodyWidth * 0.36), 0.49, dims.bodyLen / 2 + 0.028]}>
          <boxGeometry args={[0.22, 0.13, 0.035]} />
          <meshStandardMaterial color="#080a0e" roughness={0.68} metalness={0.3} />
        </mesh>
      ))}

      {/* Side accent blade */}
      {[-dims.bodyWidth / 2 - 0.01, dims.bodyWidth / 2 + 0.01].map((x) => (
        <mesh key={`accent-${x}`} position={[x, 0.52, -0.1]}>
          <boxGeometry args={[0.02, 0.08, 1.5]} />
          <meshStandardMaterial
            color={customization.accentColor}
            emissive={customization.accentColor}
            emissiveIntensity={0.4}
          />
        </mesh>
      ))}

      {/* Rear diffuser */}
      <mesh position={[0, 0.3, -dims.bodyLen / 2 - 0.02]}>
        <boxGeometry args={[dims.bodyWidth * 0.85, 0.14, 0.22]} />
        <meshStandardMaterial color="#090d16" roughness={0.5} metalness={0.7} />
      </mesh>

      {/* LED Headlight blades */}
      {[-0.62, 0.62].map((x) => (
        <mesh key={`hl-${x}`} position={[x, 0.57, dims.bodyLen / 2 + 0.01]}>
          <boxGeometry args={[0.38, 0.06, 0.05]} />
          <meshStandardMaterial color="#e0f7ff" emissive="#7dd3fc" emissiveIntensity={2.4} />
        </mesh>
      ))}

      {/* Full-width neon taillight bar (flashes brighter on braking) */}
      <mesh position={[0, 0.66, -dims.bodyLen / 2 - 0.01]}>
        <boxGeometry args={[dims.bodyWidth * 0.84, 0.065, 0.05]} />
        <meshStandardMaterial
          ref={taillightMatRef}
          color="#ff2a6d"
          emissive="#ff1f5a"
          emissiveIntensity={2.2}
        />
      </mesh>

      {/* Dual Nitro Exhaust Flames (centered or dual aligned with exhaust style) */}
      <mesh
        ref={nitroLeftRef}
        position={[
          customization.exhaustStyle === 'center-carbon' ? -0.14 : -0.52,
          0.31,
          -dims.bodyLen / 2 - 0.52,
        ]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <coneGeometry args={[0.13, 0.85, 12]} />
        <meshBasicMaterial color="#00e5ff" transparent opacity={0.88} />
      </mesh>
      <mesh
        ref={nitroRightRef}
        position={[
          customization.exhaustStyle === 'center-carbon' ? 0.14 : 0.52,
          0.31,
          -dims.bodyLen / 2 - 0.52,
        ]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <coneGeometry args={[0.13, 0.85, 12]} />
        <meshBasicMaterial color="#00e5ff" transparent opacity={0.88} />
      </mesh>

      {/* Stickers & Decals */}
      <DecalLayer
        style={customization.decalStyle ?? 'none'}
        accentColor={customization.accentColor}
        dims={dims}
      />

      {/* Exhaust Tips */}
      <ExhaustSystem
        style={customization.exhaustStyle ?? 'dual-chrome'}
        bodyLen={dims.bodyLen}
      />

      {/* Custom Front & Rear Number Plates */}
      <LicensePlate
        text={customization.plateText ?? 'OIST-01'}
        style={customization.plateStyle ?? 'dark-neon'}
        bodyLen={dims.bodyLen}
      />

      {/* Spoiler */}
      <SpoilerMesh
        style={customization.spoilerStyle}
        paintColor={customization.paintColor}
        accentColor={customization.accentColor}
        castShadow={castShadow}
      />

      {/* Underglow neon strip */}
      {customization.underglowEnabled && (
        <group>
          <mesh position={[0, 0.19, 0]}>
            <boxGeometry args={[dims.bodyWidth * 0.72, 0.02, dims.bodyLen * 0.72]} />
            <meshBasicMaterial color={customization.underglowColor} />
          </mesh>
          <pointLight
            position={[0, 0.18, 0]}
            color={customization.underglowColor}
            intensity={3.5}
            distance={4.8}
            decay={2}
          />
        </group>
      )}

      {/* 4 Wheels: FL(0), FR(1), RL(2), RR(3) */}
      <WheelAssembly
        wheelIndex={0}
        isFront
        position={[-dims.bodyWidth / 2 + 0.02, 0.37, 1.38]}
        rimStyle={customization.rimStyle}
        rimColor={customization.rimColor}
        accentColor={customization.accentColor}
        spinWheels={spinWheels}
        speedRef={speedRef}
        steerAngleRef={steerAngleRef}
        wheelOffsetsRef={wheelOffsetsRef}
        castShadow={castShadow}
      />
      <WheelAssembly
        wheelIndex={1}
        isFront
        position={[dims.bodyWidth / 2 - 0.02, 0.37, 1.38]}
        rimStyle={customization.rimStyle}
        rimColor={customization.rimColor}
        accentColor={customization.accentColor}
        spinWheels={spinWheels}
        speedRef={speedRef}
        steerAngleRef={steerAngleRef}
        wheelOffsetsRef={wheelOffsetsRef}
        castShadow={castShadow}
      />
      <WheelAssembly
        wheelIndex={2}
        isFront={false}
        position={[-dims.bodyWidth / 2 + 0.02, 0.37, -1.36]}
        rimStyle={customization.rimStyle}
        rimColor={customization.rimColor}
        accentColor={customization.accentColor}
        spinWheels={spinWheels}
        speedRef={speedRef}
        steerAngleRef={steerAngleRef}
        wheelOffsetsRef={wheelOffsetsRef}
        castShadow={castShadow}
      />
      <WheelAssembly
        wheelIndex={3}
        isFront={false}
        position={[dims.bodyWidth / 2 - 0.02, 0.37, -1.36]}
        rimStyle={customization.rimStyle}
        rimColor={customization.rimColor}
        accentColor={customization.accentColor}
        spinWheels={spinWheels}
        speedRef={speedRef}
        steerAngleRef={steerAngleRef}
        wheelOffsetsRef={wheelOffsetsRef}
        castShadow={castShadow}
      />
    </group>
  );
}
