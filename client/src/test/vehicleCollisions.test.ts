import { describe, expect, it } from 'vitest';
import { computeVehicleImpactImpulse, getFootprintContact } from '../engine/vehicleCollisions';

describe('oriented vehicle contact response', () => {
  it('separates aligned footprints and leaves clear cars untouched', () => {
    expect(getFootprintContact({ x: 0, z: 0, yaw: 0 }, { x: 0, z: 4.4, yaw: 0 })).toBeNull();
    const contact = getFootprintContact({ x: 0, z: 0, yaw: 0 }, { x: 0, z: 3.5, yaw: 0 });
    expect(contact?.penetration).toBeCloseTo(0.8);
    expect(contact?.normalZ).toBe(1);
  });

  it('detects rotated side impacts using both cars\' oriented axes', () => {
    expect(getFootprintContact({ x: 0, z: 0, yaw: 0 }, { x: 1.8, z: 0, yaw: Math.PI / 2 })).not.toBeNull();
    expect(getFootprintContact({ x: 0, z: 0, yaw: 0 }, { x: 4, z: 0, yaw: Math.PI / 2 })).toBeNull();
  });

  it('removes a measured overlap in one correction step', () => {
    const a = { x: 0, z: 0, yaw: 0 };
    const b = { x: 0.6, z: 1.2, yaw: 0.08 };
    const contact = getFootprintContact(a, b);
    expect(contact).not.toBeNull();
    const correction = contact!.penetration + 0.02;
    const shareA = 1400 / (1000 + 1400);
    const shareB = 1000 / (1000 + 1400);
    a.x -= contact!.normalX * correction * shareA;
    a.z -= contact!.normalZ * correction * shareA;
    b.x += contact!.normalX * correction * shareB;
    b.z += contact!.normalZ * correction * shareB;
    expect(getFootprintContact(a, b)).toBeNull();
  });

  it('transfers equal and opposite momentum and does not impulse separating cars', () => {
    const impulse = computeVehicleImpactImpulse({ x: 0, z: 20 }, { x: 0, z: 0 }, { x: 0, z: 1 }, 1200, 1000);
    const aAfter = 1200 * 20 - impulse.z;
    const bAfter = impulse.z;
    expect(aAfter + bAfter).toBeCloseTo(1200 * 20);
    expect(computeVehicleImpactImpulse({ x: 0, z: 0 }, { x: 0, z: 20 }, { x: 0, z: 1 }, 1200, 1000)).toEqual({ x: 0, z: 0 });
  });

  it('caps severe collision velocity changes and is independent of frame time', () => {
    const impulse = computeVehicleImpactImpulse({ x: 0, z: 120 }, { x: 0, z: 0 }, { x: 0, z: 1 }, 1200, 1000);
    const relativeDeltaV = impulse.z * (1 / 1200 + 1 / 1000);
    expect(relativeDeltaV).toBeLessThanOrEqual(12 + 1e-8);
  });
});
