import { HousingHomeCapacityIntegrationContract as Housing } from '../domain/housing-home-capacity-integration-contract.js';
import { PersonResidentIdentityContract } from '../domain/person-resident-identity-contract.js';
import { PersonWorkforceProfileContract } from '../domain/person-workforce-profile-contract.js';
import { ResidentHousingAssignmentIntegration } from '../domain/resident-housing-assignment-integration.js';
import { WorkforceAssignmentStateContract } from '../domain/workforce-assignment-state-contract.js';
import { projectAuthoritativePopulation } from '../ui/authoritative-population-projection.js';
import { withUpdatedOwners } from './update-authoritative-owners.js';
import { findWorkerRoute } from './worker-route.js';

function arrivalRoute(owners, house) {
  const { buildings } = owners.domains;
  const sites = buildings.ids().map(id => buildings.get(id)).filter(site => site.lifecycle?.state === 'EXISTS');
  const hq = sites.find(site => site.identity.definitionId === 'HQ');
  if (!hq) return null;
  const blocked = new Set(sites.map(site => Math.floor(site.position.x) + ',' + Math.floor(site.position.y)));
  const position = house.incomingResident?.position ?? hq.position;
  const target = { x: house.position.x + 0.25, y: house.position.y + 0.25 };
  const route = findWorkerRoute(owners.map, blocked, position, target, true);
  return route ? { position, target, route } : null;
}

function firstArrivalComplete(owners) {
  const { units } = owners.domains;
  const origins = owners.populationProjection.personIds.map(id => units.get(id)?.residentOrigin);
  return origins.filter(origin => origin === 'NEW_GAME_FOUNDER').length === 6 && origins.includes('FIRST_ARRIVAL');
}

export function canInviteResident(owners, buildingId) {
  if (owners.populationProjection?.count !== 7 || !firstArrivalComplete(owners)) return false;
  const { buildings } = owners.domains;
  if (buildings.ids().some(id => buildings.get(id).incomingResident)) return false;
  const home = owners.residentHousingAssignment.housingStates.find(row => row.buildingId === buildingId);
  if (!home?.canAcceptResident) return false;
  const house = buildings.get(buildingId);
  return house?.identity.definitionId === 'HOUSE_MIDDLE' && house.lifecycle?.state === 'EXISTS'
    && owners.constructionProgress.some(row => row.buildingId === buildingId && row.state === 'COMPLETED');
}

// Only the walk is persisted until arrival. No person, assignment or occupancy is created on click.
export function inviteResident(owners, buildingId) {
  if (!canInviteResident(owners, buildingId)) return false;
  const { buildings } = owners.domains;
  const journey = arrivalRoute(owners, buildings.get(buildingId));
  if (!journey) return false;
  buildings.update(buildingId, draft => { draft.incomingResident = { position: { ...journey.position } }; });
  return true;
}

export function advanceResidentArrival(composition, dtMs) {
  const owners = composition.authoritative;
  const count = owners.populationProjection?.count;
  if (!(dtMs > 0) || (count !== 6 && count !== 7)) return composition;
  const { buildings, units } = owners.domains;
  const invited = count === 7;
  const homes = owners.residentHousingAssignment.housingStates.filter(state => {
    if (!state.canAcceptResident) return false;
    const house = buildings.get(state.buildingId);
    return invited ? house?.identity.definitionId === 'HOUSE_MIDDLE' && house.incomingResident
      : house?.identity.definitionId === 'HOUSE_SMALL';
  });
  if (!homes.length) return composition;
  if (invited ? !firstArrivalComplete(owners)
    : !owners.populationProjection.personIds.every(id => units.get(id)?.residentOrigin === 'NEW_GAME_FOUNDER')) return composition;

  const active = homes.find(state => buildings.get(state.buildingId).incomingResident);
  for (const home of active ? [active] : homes) {
    const house = buildings.get(home.buildingId);
    const journey = arrivalRoute(owners, house);
    if (!journey) {
      // A new construction site may have cut off the walk. Release the invitation
      // so another reachable home can be chosen without losing a housing slot.
      if (invited) buildings.update(house.id, draft => { delete draft.incomingResident; });
      continue;
    }
    const { position, target, route } = journey;
    const waypoint = route[0];
    const dx = waypoint.x - position.x, dy = waypoint.y - position.y;
    const distance = Math.hypot(dx, dy);
    const step = dtMs / 1000;
    const next = distance <= step ? waypoint : {
      x: position.x + dx * step / distance, y: position.y + dy * step / distance,
    };
    if (next.x !== target.x || next.y !== target.y) {
      buildings.update(house.id, draft => { draft.incomingResident = { position: next }; });
      return composition;
    }

    const personId = units.allocateId();
    const identity = PersonResidentIdentityContract.define({ personId });
    const assignment = Housing.assignHome({
      personIdentity: identity, housing: home.residentialAdmission.housingCapability, assignments: owners.homeAssignments,
    });
    const residentHousingAssignment = ResidentHousingAssignmentIntegration.integrate({
      housingIntegrations: owners.residentHousingAssignment.housingStates,
      assignments: [...owners.homeAssignments, assignment],
    });
    const populationProjection = projectAuthoritativePopulation({
      assignmentIntegration: residentHousingAssignment, personIdentities: [...owners.populationProjection.sources.personIdentities, identity],
    });
    const profile = PersonWorkforceProfileContract.define({ personId, specialization: 'GENERAL_RESIDENT', capabilities: ['CAN_MOVE'] });
    const workforce = WorkforceAssignmentStateContract.define({ personId, availability: 'FREE' });
    units.create({ identity, position: next, residentClass: 'GENERAL_RESIDENT', residentOrigin: invited ? 'SECOND_ARRIVAL' : 'FIRST_ARRIVAL' }, { id: personId });
    buildings.update(house.id, draft => { delete draft.incomingResident; });
    return Object.freeze({ ...composition, authoritative: withUpdatedOwners(owners, {
      residentHousingAssignment, populationProjection, homeAssignments: residentHousingAssignment.assignments,
      workforceProfiles: Object.freeze([...owners.workforceProfiles, profile]),
      workforceAssignments: Object.freeze([...owners.workforceAssignments, workforce]),
    }) });
  }
  return composition;
}
