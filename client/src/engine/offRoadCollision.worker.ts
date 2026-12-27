import {
  buildRoadCollisionFromMeshes,
  type CollisionMeshData,
  type CollisionRouteData,
  type RoadCollisionOptions,
} from './offRoadCollision';

interface CollisionRequest {
  meshes: CollisionMeshData[];
  route: CollisionRouteData;
  scale: number;
  options?: RoadCollisionOptions;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<CollisionRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

workerScope.onmessage = (event) => {
  try {
    const result = buildRoadCollisionFromMeshes(event.data.meshes, event.data.route, event.data.scale, event.data.options);
    workerScope.postMessage({ result }, [result.positions.buffer, result.indices.buffer, result.roadSurfaceHeights.buffer, result.roadSurfaceCoverage.buffer]);
  } catch (error) {
    workerScope.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
