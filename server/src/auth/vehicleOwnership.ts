import type { SocketIdentity } from './socketAuth.js';

/** Guests keep the existing local-car behavior; accounts must own the selected vehicle. */
export async function canSelectVehicle(
  identity: SocketIdentity,
  carId: string,
  ownsCar: (userId: string, carId: string) => Promise<boolean>
): Promise<boolean> {
  if (identity.kind === 'guest') return true;
  return ownsCar(identity.userId, carId);
}
