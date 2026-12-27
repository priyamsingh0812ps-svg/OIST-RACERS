export interface VehicleFootprint {
  x: number;
  z: number;
  yaw: number;
  halfWidth?: number;
  halfLength?: number;
}

export interface FootprintContact {
  normalX: number;
  normalZ: number;
  penetration: number;
}

const DEFAULT_HALF_WIDTH = 1.02;
const DEFAULT_HALF_LENGTH = 2.15;

function projectedRadius(car: VehicleFootprint, axisX: number, axisZ: number): number {
  const forwardX = Math.sin(car.yaw), forwardZ = Math.cos(car.yaw);
  const rightX = Math.cos(car.yaw), rightZ = -Math.sin(car.yaw);
  return (car.halfLength ?? DEFAULT_HALF_LENGTH) * Math.abs(forwardX * axisX + forwardZ * axisZ)
    + (car.halfWidth ?? DEFAULT_HALF_WIDTH) * Math.abs(rightX * axisX + rightZ * axisZ);
}

/** SAT overlap for two car footprints in the road plane. Normal points A to B. */
export function getFootprintContact(a: VehicleFootprint, b: VehicleFootprint): FootprintContact | null {
  let minOverlap = Infinity;
  let bestX = 0;
  let bestZ = 0;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (let i = 0; i < 4; i++) {
    const angle = i < 2 ? a.yaw + (i === 0 ? 0 : Math.PI / 2) : b.yaw + (i === 2 ? 0 : Math.PI / 2);
    const ax = Math.sin(angle);
    const az = Math.cos(angle);
    const projection = Math.abs(dx * ax + dz * az);
    const overlap = projectedRadius(a, ax, az) + projectedRadius(b, ax, az) - projection;
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = dx * ax + dz * az < 0 ? -1 : 1;
      bestX = ax * sign;
      bestZ = az * sign;
    }
  }
  return { normalX: bestX, normalZ: bestZ, penetration: minOverlap };
}

/** Bounded 2D normal impulse; returns impulse applied to B. */
export function computeVehicleImpactImpulse(
  velocityA: { x: number; z: number },
  velocityB: { x: number; z: number },
  normal: { x: number; z: number },
  massA: number,
  massB: number,
  restitution = 0.08,
  maxDeltaVelocity = 12,
): { x: number; z: number } {
  const nx = normal.x, nz = normal.z;
  const closing = (velocityA.x - velocityB.x) * nx + (velocityA.z - velocityB.z) * nz;
  if (closing <= 0) return { x: 0, z: 0 };
  const invA = 1 / Math.max(1, massA), invB = 1 / Math.max(1, massB);
  const impulse = Math.min((1 + restitution) * closing / (invA + invB), maxDeltaVelocity / (invA + invB));
  return { x: nx * impulse, z: nz * impulse };
}

