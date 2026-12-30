import { CONSTRUCTION_SITES, constructionDefinitionFor } from './construction-sites.js';
import { EXTRACTION_SITES } from './extraction-sites.js';
import { parseStableId } from '../world/stable-id.js';

export const TRANSPORT_PRIORITIES = Object.freeze(['LOW', 'NORMAL', 'HIGH']);
export const MAX_OVERTAKES = 3;

export function transportControl(building, progress) {
  const type = building?.identity?.definitionId;
  if (building?.lifecycle?.state !== 'EXISTS' || !Object.hasOwn(CONSTRUCTION_SITES, type)) return null;
  const construction = progress?.state !== 'COMPLETED';
  if (!construction && !Object.hasOwn(EXTRACTION_SITES, type)) return null;
  return {
    buildingId: building.id, construction,
    priority: building.transportPriority ?? (construction ? 'HIGH' : 'NORMAL'),
  };
}

export function changeTransportPriority(owners, buildingId, priority) {
  if (typeof buildingId !== 'string' || !TRANSPORT_PRIORITIES.includes(priority)) return false;
  const buildings = owners.domains.buildings;
  const building = buildings.get(buildingId);
  const progress = owners.constructionProgress.find(row => row.buildingId === buildingId);
  if (!transportControl(building, progress)) return false;
  if (building.transportPriority !== priority) {
    buildings.update(buildingId, draft => { draft.transportPriority = priority; });
  }
  return true;
}

function rank(row) {
  return row.overtakes >= MAX_OVERTAKES ? TRANSPORT_PRIORITIES.length : TRANSPORT_PRIORITIES.indexOf(row.priority);
}

function compare(a, b) {
  return rank(b) - rank(a) || a.sequence - b.sequence;
}

// Derived from the original jobs, reservations and assignments, including after
// Continue. The only persisted choice is the building's current priority.
export function transportQueue(owners) {
  const jobs = owners.domains.jobs.snapshot().items;
  const reservations = new Map();
  for (const row of owners.buildingStockTransportReservations) {
    if (row.state !== 'ACTIVE' || !row.jobId) continue;
    // A dispatch requires exactly one matching active reservation.
    reservations.set(row.jobId, reservations.has(row.jobId) ? null : row);
  }
  const active = [], waiting = [];
  if (!reservations.size) return { active, waiting };
  const buildings = owners.domains.buildings.snapshot().items;
  const demands = owners.resourceDemands.rawSnapshot().items;
  const bound = new Set(owners.carrierBindings.map(row => row.jobId));
  const executions = new Map(owners.transportExecutions.map(row => [row.jobId, row]));
  for (const [id, reservation] of reservations) {
    const job = jobs[id];
    if (!reservation || job?.status !== 'PENDING') continue;
    const source = demands[job.demandId]?.metadata?.source;
    const construction = Boolean(constructionDefinitionFor(source));
    const buildingId = construction ? reservation.targetBuildingId
      : source === 'IM-36_SETTLED_OUTPUT_HQ_DELIVERY' ? reservation.sourceBuildingId : null;
    const priority = buildings[buildingId]?.transportPriority ?? (construction ? 'HIGH' : 'NORMAL');
    const execution = executions.get(id);
    const entry = { job, reservation, buildingId, construction, priority, execution,
      sequence: parseStableId(id).sequence, overtakes: 0 };
    if (execution || bound.has(id)) active.push(entry);
    else waiting.push(entry);
  }

  if (waiting.length) {
    // Only the three newest jobs already assigned or delivered can affect
    // protection. A shortage of carriers or a mere tick never ages a job.
    const recent = active.map(row => row.sequence).sort((a, b) => a - b).slice(-MAX_OVERTAKES);
    const claims = owners.resourceClaims.snapshot().items;
    for (const job of Object.values(jobs)) {
      if (job.status !== 'RELEASED' || claims[job.claimId]?.state !== 'CONSUMED') continue;
      const sequence = parseStableId(job.id).sequence;
      if (recent.length < MAX_OVERTAKES || sequence > recent[0]) {
        recent.push(sequence);
        recent.sort((a, b) => a - b);
        if (recent.length > MAX_OVERTAKES) recent.shift();
      }
    }
    for (const row of waiting) row.overtakes = recent.filter(n => n > row.sequence).length;
    waiting.sort(compare);
  }
  return { active, waiting };
}

// A second carrier can become free in the same step. Count successful
// assignments only and re-rank when a waiting job gains protection.
export function recordTransportDispatch(waiting, assigned) {
  let changed = false;
  for (const row of waiting) {
    if (row.sequence < assigned.sequence && ++row.overtakes === MAX_OVERTAKES) changed = true;
  }
  if (changed) waiting.sort(compare);
}
