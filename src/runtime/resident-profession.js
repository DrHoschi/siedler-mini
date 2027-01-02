import { WORKPLACES } from '../domain/construction-sites.js';
import { projectLocalStock } from '../domain/local-stock.js';
import { isProductionPaused } from '../domain/production-control.js';
import { PersonWorkforceProfileContract as Profile } from '../domain/person-workforce-profile-contract.js';
import { WorkforceAssignmentStateContract as Workforce } from '../domain/workforce-assignment-state-contract.js';
import { CarrierContract } from '../transport/carrier-contract.js';
import { NEW_GAME_ECONOMY_BASELINE } from './new-game-economy-composition.js';
import { withUpdatedOwners } from './update-authoritative-owners.js';

const sites = Object.values(WORKPLACES);
const roles = new Map([
  ['GENERAL_RESIDENT', null], ['CARRIER', 'CAN_SIMPLE_TRANSPORT'], ['BUILDER', 'CAN_BUILD'],
  ...sites.map(site => [site.worker, site.capability]),
]);

export function isNewcomer(unit) {
  return unit?.residentOrigin === 'FIRST_ARRIVAL' || unit?.residentOrigin === 'SECOND_ARRIVAL';
}

function request(composition, personId, role, retry) {
  const owners = composition.authoritative;
  const { units } = owners.domains;
  const profile = owners.workforceProfiles.find(row => row.personId === personId);
  const state = owners.workforceAssignments.find(row => row.personId === personId);
  const unit = profile && units.get(personId);
  if (!roles.has(role) || !isNewcomer(unit) || !state || state.availability === 'UNAVAILABLE') {
    return { composition, status: 'REJECTED' };
  }

  if (role === profile.specialization) {
    if (!unit.pendingProfession) return { composition, status: 'UNCHANGED' };
    units.update(personId, draft => { delete draft.pendingProfession; });
    return { composition, status: 'CANCELLED' };
  }

  const site = sites.find(entry => entry.worker === profile.specialization);
  const activity = site && unit[site.activity];
  const binding = state.assignmentId && owners.workforceBindings.find(row => row.assignmentId === state.assignmentId);
  // An explicit change can cancel suspended work, never a return carrying goods.
  const releasable = activity && (activity.phase === 'IDLE' ||
    (activity.phase !== 'RETURNING' && (isProductionPaused(owners.domains.buildings.get(activity.buildingId))
      || projectLocalStock(owners, activity.buildingId, site)?.full)));
  const idleHut = binding && releasable && activity.buildingId === binding.buildingId;
  const busy = (state.availability !== 'FREE' && !idleHut)
    || (activity && !releasable)
    || (unit.carrier && unit.carrier.state !== 'AVAILABLE')
    || owners.carrierBindings.some(row => row.unitId === personId)
    || owners.transportExecutions.some(row => row.unitId === personId);
  if (busy) {
    if (!retry && role !== unit.pendingProfession) units.update(personId, draft => { draft.pendingProfession = role; });
    return { composition, status: 'QUEUED' };
  }

  const capability = roles.get(role);
  const nextProfile = Profile.define({ personId, specialization: role,
    capabilities: capability ? ['CAN_MOVE', capability] : ['CAN_MOVE'] });
  const changes = {
    workforceProfiles: Object.freeze(owners.workforceProfiles.map(row => row.personId === personId ? nextProfile : row)),
  };
  if (idleHut) {
    changes.workforceAssignments = Object.freeze(owners.workforceAssignments.map(row =>
      row.personId === personId ? Workforce.release(row) : row));
    changes.workforceBindings = Object.freeze(owners.workforceBindings.filter(row => row.assignmentId !== state.assignmentId));
  }
  const carrier = role === 'CARRIER' && CarrierContract.define({
    unitId: personId, state: 'AVAILABLE', capacity: NEW_GAME_ECONOMY_BASELINE.carrierCapacity,
    location: { kind: 'cell', refId: owners.map.cellIdAt(Math.floor(unit.position.x), Math.floor(unit.position.y)) },
  });
  const authoritative = withUpdatedOwners(owners, changes);
  units.update(personId, draft => {
    delete draft.pendingProfession;
    if (site) delete draft[site.activity];
    if (carrier) draft.carrier = carrier;
    else delete draft.carrier;
  });
  return { composition: Object.freeze({ ...composition, authoritative }), status: 'CHANGED' };
}

export function assignProfession(composition, personId, role) {
  return request(composition, personId, role, false);
}

// Called after the work phase, before the next dispatch. Intent lives on the saved
// person, so a Continue halfway through a delivery resumes the same change.
export function finishProfessionChanges(composition) {
  const owners = composition.authoritative;
  for (const { personId } of owners.workforceProfiles) {
    const role = owners.domains.units.get(personId)?.pendingProfession;
    if (role) composition = request(composition, personId, role, true).composition;
  }
  return composition;
}
