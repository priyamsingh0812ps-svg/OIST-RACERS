import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeEffectiveStats, SUPER_CAR_ID, VEHICLE_CATALOG } from '@oist-racers/shared';
import { computeWheelTireForces } from '../engine/rapierVehicleMath';
import { configureImportedWheelRigs, wheelSpinDelta } from '../components/three/vehicleWheelRigs';

describe('imported GLB wheel rigs', () => {
  it('maps all eight added models to real wheel nodes or wheel-only materials in their GLBs', () => {
    const reference = VEHICLE_CATALOG.find((car) => car.id === SUPER_CAR_ID)!;
    for (const spec of VEHICLE_CATALOG) {
      const asset = spec.modelAsset!;
      const filePath = resolve(process.cwd(), 'public', asset.url.slice(1));
      const glb = readFileSync(filePath);
      const jsonLength = glb.readUInt32LE(12);
      const manifest = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength)) as {
        nodes: { name?: string }[];
        materials: { name?: string }[];
      };
      const nodePattern = new RegExp(asset.wheelNodePattern ?? '^Cylinder(?:\\.\\d+)?$', 'i');
      const materialPattern = asset.wheelMeshMaterialPattern
        ? new RegExp(asset.wheelMeshMaterialPattern, 'i')
        : null;
      const hasMappedWheelNodes = manifest.nodes.some((node) => nodePattern.test(node.name ?? ''));
      const hasMappedWheelMaterial = Boolean(
        materialPattern && manifest.materials.some((material) => materialPattern.test(material.name ?? ''))
      );

      expect(hasMappedWheelNodes || hasMappedWheelMaterial, `${spec.name} wheel mapping`).toBe(true);
      if (spec.id !== SUPER_CAR_ID) {
        expect(asset.wheelHardpoints).toHaveLength(4);
        expect(asset.wheelRadii).toHaveLength(4);
      }
      expect(spec.weightKg).toBe(reference.weightKg);
      expect(spec.topSpeedKmh).toBe(reference.topSpeedKmh);
      expect(spec.baseStats).toEqual(reference.baseStats);
    }
  });

  it('rolls wheels proportionally in forward and reverse and tolerates very small radii', () => {
    expect(wheelSpinDelta(10, 0.5, 0.1)).toBeCloseTo(2);
    expect(wheelSpinDelta(-10, 0.5, 0.1)).toBeCloseTo(-2);
    expect(wheelSpinDelta(20, 0.5, 0.1)).toBeCloseTo(4);
    expect(wheelSpinDelta(0, 0.01, 0.1)).toBe(0);
  });

  it('uses the Super Car tire-force response for throttle, braking, reversing, and cornering on every model', () => {
    const baseline = VEHICLE_CATALOG.find((car) => car.id === SUPER_CAR_ID)!;
    const zeroUpgrades = baseline.defaultCustomization.upgrades;
    const scenarios = [
      { forwardSpeedMs: 8, lateralSpeedMs: 0, throttle: true, brake: false, handbrake: false },
      { forwardSpeedMs: 30, lateralSpeedMs: 0, throttle: false, brake: true, handbrake: false },
      { forwardSpeedMs: -4, lateralSpeedMs: 0, throttle: false, brake: true, handbrake: false },
      { forwardSpeedMs: 16, lateralSpeedMs: 3, throttle: true, brake: false, handbrake: false },
    ];
    const baselineStats = computeEffectiveStats(baseline, zeroUpgrades);
    const referenceResponses = scenarios.map((scenario) => computeWheelTireForces({
      ...scenario,
      nitroActive: false,
      isRearWheel: false,
      topSpeedKmh: baselineStats.topSpeedKmh,
      accelRating: baselineStats.stats.acceleration,
      handlingRating: baselineStats.stats.handling,
      massKg: baseline.weightKg,
      normalLoadN: baseline.weightKg * 9.81 / 4,
    }));

    for (const spec of VEHICLE_CATALOG.slice(1)) {
      const stats = computeEffectiveStats(spec, spec.defaultCustomization.upgrades);
      const responses = scenarios.map((scenario) => computeWheelTireForces({
        ...scenario,
        nitroActive: false,
        isRearWheel: false,
        topSpeedKmh: stats.topSpeedKmh,
        accelRating: stats.stats.acceleration,
        handlingRating: stats.stats.handling,
        massKg: spec.weightKg,
        normalLoadN: spec.weightKg * 9.81 / 4,
      }));
      expect(responses, spec.name).toEqual(referenceResponses);
    }
  });

  it('preserves each authored wheel transform while rigging spin and front steering separately', () => {
    const scene = new THREE.Group();
    const assetRoot = new THREE.Group();
    assetRoot.rotation.x = -Math.PI / 2;
    scene.add(assetRoot);
    const wheels = [
      ['FL', -0.8, 1.3], ['FR', 0.8, 1.3], ['RL', -0.8, -1.3], ['RR', 0.8, -1.3],
    ] as const;
    for (const [name, x, z] of wheels) {
      const wheel = new THREE.Group();
      wheel.name = name;
      // The source GLB's Z-up wrapper rotates by -90° around X before the game-space Y-up root.
      wheel.position.set(x, -z, 0.35);
      wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.2, 12), new THREE.MeshStandardMaterial()));
      assetRoot.add(wheel);
    }
    scene.updateMatrixWorld(true);
    const before = new Map<string, THREE.Vector3>();
    scene.traverse((object) => {
      if (/^(FL|FR|RL|RR)$/.test(object.name)) before.set(object.name, object.getWorldPosition(new THREE.Vector3()));
    });

    const rigs = configureImportedWheelRigs(scene, {
      modelAsset: { url: '/wheel-test.glb', scale: 1, wheelNodePattern: '^(FL|FR|RL|RR)$' },
    } as never);

    scene.updateMatrixWorld(true);
    expect(rigs).toHaveLength(4);
    for (const rig of rigs) {
      const name = ['FL', 'FR', 'RL', 'RR'][rig.wheelIndex];
      const node = rig.spinPivot.children[0];
      const position = node.getWorldPosition(new THREE.Vector3());
      expect(position.distanceTo(before.get(name!)!)).toBeLessThan(1e-5);
      expect(rig.front).toBe(rig.wheelIndex < 2);
    }

    const frontRig = rigs.find((rig) => rig.front)!;
    const rearRig = rigs.find((rig) => !rig.front)!;
    frontRig.steerPivot.rotation.y = 0.2;
    expect(frontRig.steerPivot.rotation.y).toBe(0.2);
    expect(rearRig.front).toBe(false);
  });

  it('splits merged four-wheel material geometry into four independent pivots', () => {
    const scene = new THREE.Group();
    const positions: number[] = [];
    for (const [x, z] of [[-0.8, 1.3], [0.8, 1.3], [-0.8, -1.3], [0.8, -1.3]]) {
      const geometry = new THREE.CylinderGeometry(0.35, 0.35, 0.2, 12).toNonIndexed();
      geometry.translate(x, 0.35, z);
      positions.push(...Array.from(geometry.getAttribute('position').array as Float32Array));
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.MeshStandardMaterial({ name: 'tire_tread' });
    const mesh = new THREE.Mesh(merged, material);
    scene.add(mesh);
    scene.updateMatrixWorld(true);

    const rigs = configureImportedWheelRigs(scene, {
      modelAsset: { url: '/merged-wheel-test.glb', scale: 1, wheelMeshMaterialPattern: 'tire_tread' },
    } as never);

    expect(rigs).toHaveLength(4);
    expect(rigs.map((rig) => rig.wheelIndex).sort()).toEqual([0, 1, 2, 3]);
    expect(scene.children).toHaveLength(4);
    for (const rig of rigs) {
      const child = rig.spinPivot.children[0] as THREE.Mesh;
      expect(child.material).toBe(material);
      expect(child.geometry.getAttribute('position').count).toBeGreaterThan(0);
    }
  });
});
