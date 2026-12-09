import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';
import { ConstructionCompletionIntegration } from '../domain/construction-completion-integration.js';
import { OperationalBuildingAdmissionContract } from '../domain/operational-building-admission-contract.js';
import { OperationalBuildingWorkforceRequirementEligibilityContract as WorkforceEligibility } from '../domain/operational-building-workforce-requirement-eligibility-contract.js';
import { OperationalBuildingWorkforceAssignmentIntegration as WorkforceAssignment } from '../domain/operational-building-workforce-assignment-integration.js';
import { settleHarvestedWood } from '../domain/harvested-wood-output.js';
import { findWorkerRoute } from './worker-route.js';
import { DirectTargetMovementExecution } from '../transport/direct-target-movement-execution.js';
import { seedStartingForest } from '../world/starting-forest.js';
import { StableIdAllocator } from '../world/stable-id.js';
import { withUpdatedOwners } from './update-authoritative-owners.js';

const FELLING_TIME_MS = 1400;
const WALK_CELLS_PER_SECOND = 2;
const founderWorlds = new WeakMap();

function isFounderSettlement(owners) {
  if (!founderWorlds.has(owners.world)) {
    const hasFounders = Object.values(owners.domains.units.snapshot().items).some(unit => unit.residentOrigin === 'NEW_GAME_FOUNDER');
    // Older IM-38 saves predate tree entities. Add terrain once to their original settlement.
    if (hasFounders) seedStartingForest(owners.world, owners.map, owners.domains);
    founderWorlds.set(owners.world, hasFounders);
  }
  return founderWorlds.get(owners.world);
}

function bindLumberjack(owners, hut, progress) {
  const candidates = owners.workforceProfiles.map(profile => ({
    profile, state: owners.workforceAssignments.find(state => state.personId === profile.personId),
  }));
  const admission = OperationalBuildingAdmissionContract.evaluate({
    constructionCompletion: ConstructionCompletionIntegration.fromProgress(progress), lifecycle: hut.lifecycle,
  });
  const requirement = WorkforceEligibility.defineRequirement({
    operationalAdmission: admission, count: 1, requiredSpecialization: 'LUMBERJACK', requiredCapabilities: ['CAN_LUMBERJACK'],
  });
  const eligibility = WorkforceEligibility.evaluate({ requirement, candidates });
  if (!eligibility.requirementSatisfied) return owners;
  const ids = new StableIdAllocator();
  for (const state of owners.workforceAssignments) if (state.assignmentId) ids.reserve(state.assignmentId);
  for (const jobId of owners.domains.jobs.ids()) ids.reserve('assignment:' + jobId.split(':')[1]);
  const assignment = WorkforceAssignment.assign({ eligibility, candidates, assignmentId: ids.next('assignment') });
  const selected = assignment.assignments[0];
  const binding = Object.freeze({ kind: 'workforce-building-binding', buildingId: hut.id, assignmentId: assignment.assignmentId });
  return withUpdatedOwners(owners, {
    workforceRequirements: Object.freeze([...owners.workforceRequirements.filter(row => row.buildingId !== hut.id), requirement]),
    workforceBindings: Object.freeze([...owners.workforceBindings, binding]),
    workforceAssignments: Object.freeze(owners.workforceAssignments.map(row => row.personId === selected.personId ? selected.assignedState : row)),
  });
}

function workArea(owners, hut) {
  const bounds = owners.map.dimensions();
  const authority = new BuildingWorkAreaAuthority({ domains: owners.domains, map: bounds });
  const area = authority.project(hut.id).area;
  if (area.valid || hut.workArea) return area;
  // At a map edge start with the nearest valid work circle, also visible in the editor.
  const radius = Math.min(area.radius, bounds.width / 2, bounds.height / 2);
  return authority.commit(hut.id, {
    shape: area.shape, radius,
    cx: Math.max(radius, Math.min(bounds.width - radius, area.cx)),
    cy: Math.max(radius, Math.min(bounds.height - radius, area.cy)),
  }).area;
}

const key = position => Math.floor(position.x) + ',' + Math.floor(position.y);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const idle = buildingId => ({ buildingId, treeId: null, phase: 'IDLE' });

function writeActivity(owners, worker, activity, position = worker.position) {
  owners.domains.units.update(worker.id, unit => {
    unit.woodcutting = activity;
    unit.position = position;
  });
}

function chooseTarget(owners, hut, worker, area, blocked) {
  if (!area.valid) return null;
  const claimed = new Set(Object.values(owners.domains.units.snapshot().items).map(unit => unit.woodcutting?.treeId).filter(Boolean));
  const trees = Object.values(owners.world.snapshot().entities).filter(entity => entity.kind === 'tree'
    && entity.state === 'STANDING' && !claimed.has(entity.id)
    && distance(entity.position, { x: area.cx, y: area.cy }) <= area.radius);
  trees.sort((a, b) => distance(a.position, hut.position) - distance(b.position, hut.position) || a.id.localeCompare(b.id));
  for (const tree of trees) {
    const path = findWorkerRoute(owners.map, blocked, worker.position, tree.position);
    if (path && findWorkerRoute(owners.map, blocked, tree.position, hut.position, true)) {
      return { buildingId: hut.id, treeId: tree.id, phase: 'TO_TREE', path };
    }
  }
  return null;
}

function walk(owners, worker, work, destination, blocked, dtMs) {
  const returning = work.phase === 'RETURNING';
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

function advanceWorker(owners, hut, worker, dtMs, blocked) {
  const area = workArea(owners, hut);
  const work = worker.woodcutting;
  if (!work || work.phase === 'IDLE') {
    const target = chooseTarget(owners, hut, worker, area, blocked);
    if (target || !work) writeActivity(owners, worker, target ?? idle(hut.id));
    return owners;
  }
  const tree = owners.world.get(work.treeId);
  const returning = work.phase === 'RETURNING';
  if (!tree || (!returning && (tree.state !== 'STANDING' || !area.valid
    || distance(tree.position, { x: area.cx, y: area.cy }) > area.radius))) {
    writeActivity(owners, worker, idle(hut.id));
    return owners;
  }
  if (work.phase === 'FELLING') {
    const elapsedMs = work.elapsedMs + dtMs;
    if (elapsedMs < FELLING_TIME_MS) {
      writeActivity(owners, worker, { ...work, elapsedMs });
    } else {
      owners.world.update(tree.id, draft => {
        draft.state = 'FELLED';
        draft.felledBy = worker.id;
        draft.sourceBuildingId = hut.id;
      });
      writeActivity(owners, worker, { buildingId: hut.id, treeId: tree.id, phase: 'RETURNING' });
    }
    return owners;
  }
  if (returning && (tree.state !== 'FELLED' || tree.felledBy !== worker.id || tree.sourceBuildingId !== hut.id)) return owners;
  const step = walk(owners, worker, work, returning ? hut.position : tree.position, blocked, dtMs);
  if (!step.path) {
    if (!returning) writeActivity(owners, worker, idle(hut.id));
  } else if (!step.arrived) {
    writeActivity(owners, worker, { ...work, path: step.path }, step.position);
  } else if (!returning) {
    writeActivity(owners, worker, { buildingId: hut.id, treeId: tree.id, phase: 'FELLING', elapsedMs: 0 }, step.position);
  } else {
    const wood = owners.resourceState.definitionIds().find(id => owners.resourceState.getDefinition(id).technicalName === 'wood');
    const next = settleHarvestedWood(owners, { buildingId: hut.id, treeId: tree.id, resourceTypeId: wood });
    writeActivity(next, worker, idle(hut.id), step.position);
    return next;
  }
  return owners;
}

export function advanceWoodcutters(composition, dtMs) {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return composition;
  let owners = composition.authoritative;
  if (!isFounderSettlement(owners)) return composition;
  const buildings = Object.values(owners.domains.buildings.snapshot().items).filter(b => b.lifecycle?.state === 'EXISTS');
  const huts = buildings.filter(b => b.identity?.definitionId === 'WOODCUTTER');
  if (!huts.length) return composition;
  const blocked = new Set(buildings.map(b => key(b.position)));
  for (const hut of huts) {
    const progress = owners.constructionProgress.find(row => row.buildingId === hut.id);
    if (progress?.state !== 'COMPLETED') continue;
    if (!owners.workforceBindings.some(row => row.buildingId === hut.id)) owners = bindLumberjack(owners, hut, progress);
    const binding = owners.workforceBindings.find(row => row.buildingId === hut.id);
    if (!binding) continue;
    const workerState = owners.workforceAssignments.find(row => row.assignmentId === binding.assignmentId && row.availability === 'ASSIGNED');
    if (!workerState) continue;
    const worker = owners.domains.units.get(workerState.personId);
    if (owners.workforceProfiles.find(p => p.personId === worker.id)?.specialization !== 'LUMBERJACK') continue;
    owners = advanceWorker(owners, hut, worker, dtMs, blocked);
  }
  return owners === composition.authoritative ? composition : Object.freeze({ ...composition, authoritative: owners });
}
