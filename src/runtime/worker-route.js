import { DirectTargetMovementExecution } from '../transport/direct-target-movement-execution.js';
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

const WALK_CELLS_PER_SECOND = 2;
const key = position => Math.floor(position.x) + ',' + Math.floor(position.y);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function walkWorker(owners, worker, work, destination, blocked, dtMs) {
  const returning = work.phase === 'RETURNING' || Boolean(work.bank);
  let path = work.path || [];
  const destKey = key(destination);
  if (!path.length || path.some(point => blocked.has(key(point)) && !(returning && key(point) === destKey))) {
    path = findWorkerRoute(owners.map, blocked, worker.position, destination, returning);
  }
  if (!path) return { position: worker.position, path: null, arrived: false };
  let position = worker.position;
  let budget = WALK_CELLS_PER_SECOND * dtMs / 1000;
  let index = 0;
  while (budget > 0 && index < path.length) {
    const target = path[index];
    const length = distance(position, target);
    if (length > 0) {
      const movement = DirectTargetMovementExecution.advance({
        unitId: worker.id, state: 'MOVING', currentPosition: position, targetPosition: target,
      }, budget);
      position = movement.currentPosition;
      budget -= length;
      if (movement.state === 'MOVING') break;
    }
    index++;
  }
  return { position, path: path.slice(index), arrived: index === path.length };
}
