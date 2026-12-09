import { DeterministicCostAwarePathfinder } from '../transport/deterministic-cost-aware-pathfinder.js';

// Buildings occupy cells. The worker may leave its occupied start cell and enter its own hut.
export function findWorkerRoute(map, blocked, position, target, allowEntry = false) {
  const start = { x: Math.floor(position.x), y: Math.floor(position.y) };
  const end = { x: Math.floor(target.x), y: Math.floor(target.y) };
  const startKey = start.x + ',' + start.y, endKey = end.x + ',' + end.y;
  if (!map.contains(end.x, end.y) || (!allowEntry && blocked.has(endKey))) return null;
  if (startKey === endKey) return [target];
  const routingMap = { contains(x, y) {
    const next = x + ',' + y;
    return map.contains(x, y) && (next === startKey || (allowEntry && next === endKey) || !blocked.has(next));
  } };
  try {
    const route = DeterministicCostAwarePathfinder.find({ map: routingMap, startPosition: start, targetPosition: end });
    return [...route.waypoints.map(point => ({ x: point.x + 0.5, y: point.y + 0.5 })), target];
  } catch (error) {
    if (error.message === 'no traversable route found') return null;
    throw error;
  }
}
