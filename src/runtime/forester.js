import { FORESTER, treeStage } from '../domain/forester.js';
import { isProductionPaused } from '../domain/production-control.js';
import { findWorkerRoute, walkWorker } from './worker-route.js';

const cell = p => Math.floor(p.x) + ',' + Math.floor(p.y);
const inArea = (p, area) => area.valid && Math.hypot(p.x - area.cx, p.y - area.cy) <= area.radius;

// One persisted clock per hut keeps growth independent of the worker and the current
// work circle. The world store only needs a write on the two stage transitions.
export function growTrees(owners, hut, dtMs) {
  const growing = Object.values(owners.world.snapshot().entities).filter(tree =>
    tree.plantedAtHut === hut.id && (tree.state === 'SAPLING' || tree.state === 'YOUNG'));
  if (!growing.length) return;
  const now = (hut.forestTimeMs ?? 0) + dtMs;
  owners.domains.buildings.update(hut.id, draft => { draft.forestTimeMs = now; });
  for (const tree of growing) {
    const age = now - tree.plantedAtMs;
    const state = treeStage(age);
    if (tree.state !== state) owners.world.update(tree.id, draft => { draft.state = state; });
  }
}

function plantingGround(owners, worker, blocked) {
  const unavailable = new Set(blocked);
  const stumps = new Map();
  for (const entity of Object.values(owners.world.snapshot().entities)) {
    if (entity.kind === 'tree' && entity.state === 'FELLED') {
      // The lumberjack still needs the old tree ID until the log has reached the hut.
      if (owners.productionSettlementIds.includes('harvest-tree:' + entity.id)) stumps.set(cell(entity.position), entity.id);
      else unavailable.add(cell(entity.position));
    } else if (['pond', 'outcrop', 'tree', 'deer'].includes(entity.kind)) {
      // Keep the wildlife clearing open while the next fawn is due.
      unavailable.add(cell(entity.position));
    }
  }
  for (const unit of Object.values(owners.domains.units.snapshot().items)) {
    if (unit.id !== worker.id && unit.planting?.target) unavailable.add(cell(unit.planting.target));
  }
  return { unavailable, stumps };
}

function chooseSite(owners, worker, hut, area, blocked, ground) {
  if (!area.valid) return null;
  const candidates = [];
  for (let y = Math.floor(area.cy - area.radius); y < area.cy + area.radius; y++) {
    for (let x = Math.floor(area.cx - area.radius); x < area.cx + area.radius; x++) {
      const target = { x: x + 0.5, y: y + 0.5 };
      if (!inArea(target, area) || ground.unavailable.has(cell(target))) continue;
      candidates.push({ target, stump: ground.stumps.has(cell(target)), distance: Math.hypot(target.x - hut.position.x, target.y - hut.position.y) });
    }
  }
  candidates.sort((a, b) => Number(b.stump) - Number(a.stump) || a.distance - b.distance);
  for (const { target } of candidates) {
    const path = findWorkerRoute(owners.map, blocked, worker.position, target);
    if (path && findWorkerRoute(owners.map, blocked, target, hut.position, true)) {
      return { phase: 'TO_SITE', target, path };
    }
  }
  return null;
}

export function advanceForester(owners, hut, worker, area, buildings, dtMs) {
  const work = worker.planting;
  const paused = isProductionPaused(hut);
  if (paused && (!work || work.phase === 'IDLE')) return;
  const write = (activity, position = worker.position) => {
    owners.domains.units.update(worker.id, draft => {
      draft.position = position;
      draft.planting = { buildingId: hut.id, ...activity };
    });
  };
  const idle = { phase: 'IDLE' };
  const blocked = new Set(buildings);
  for (const entity of Object.values(owners.world.snapshot().entities)) {
    if (entity.kind === 'pond') blocked.add(cell(entity.position));
  }
  // First reach the workplace. Its doorway can be the only passage from an
  // adjacent home to the planting ground in an already developed village.
  const away = cell(worker.position) !== cell(hut.position);
  if (work?.phase === 'RETURNING' || (away && (!work || work.phase === 'IDLE'))) {
    const journey = work?.phase === 'RETURNING' ? work : { phase: 'RETURNING' };
    const step = walkWorker(owners, worker, journey, hut.position, blocked, dtMs);
    if (!step.path) {
      if (!work?.blocked) write({ ...idle, blocked: true });
    } else write(step.arrived ? idle : { ...journey, path: step.path }, step.position);
    return;
  }
  const ground = plantingGround(owners, worker, blocked);
  if (!work || work.phase === 'IDLE') {
    const target = chooseSite(owners, worker, hut, area, blocked, ground);
    if (target || !work) write(target ?? idle);
    return;
  }
  // An area edit, another forester or a new construction site can invalidate a job.
  if (!work.target || !inArea(work.target, area) || ground.unavailable.has(cell(work.target))) {
    write(idle);
    return;
  }
  if (paused) return;
  if (work.phase === 'TO_SITE') {
    const step = walkWorker(owners, worker, work, work.target, blocked, dtMs);
    if (!step.path) write(idle);
    else if (step.arrived) write({ phase: 'PLANTING', target: work.target, elapsedMs: 0 }, step.position);
    else write({ ...work, path: step.path }, step.position);
    return;
  }
  if (work.phase !== 'PLANTING') return;
  const elapsedMs = work.elapsedMs + dtMs;
  if (elapsedMs < FORESTER.plantMs) {
    write({ ...work, elapsedMs });
    return;
  }

  const stump = ground.stumps.get(cell(work.target));
  if (stump) owners.world.remove(stump);
  // A new ID gives the next harvest its own settlement receipt.
  owners.world.create('tree', {
    position: work.target, state: 'SAPLING', plantedBy: worker.id, plantedAtHut: hut.id,
    plantedAtMs: owners.domains.buildings.get(hut.id).forestTimeMs ?? 0,
  });
  write({ phase: 'RETURNING' });
}
