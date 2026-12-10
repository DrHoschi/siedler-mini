import { HousingHomeCapacityIntegrationContract as Housing } from '../domain/housing-home-capacity-integration-contract.js';
import { PersonResidentIdentityContract } from '../domain/person-resident-identity-contract.js';
import { PersonWorkforceProfileContract } from '../domain/person-workforce-profile-contract.js';
import { ResidentHousingAssignmentIntegration } from '../domain/resident-housing-assignment-integration.js';
import { WorkforceAssignmentStateContract } from '../domain/workforce-assignment-state-contract.js';
import { projectAuthoritativePopulation } from '../ui/authoritative-population-projection.js';
import { withUpdatedOwners } from './update-authoritative-owners.js';
import { findWorkerRoute } from './worker-route.js';

export function advanceFirstResidentArrival(composition, dtMs) {
  const owners = composition.authoritative;
  if (!(dtMs > 0) || owners.populationProjection?.count !== 6) return composition;
  const { buildings, units } = owners.domains;
  const homes = owners.residentHousingAssignment.housingStates.filter(state => state.canAcceptResident
    && buildings.get(state.buildingId)?.identity.definitionId === 'HOUSE_SMALL');
  if (!homes.length || !owners.populationProjection.personIds.every(id => units.get(id)?.residentOrigin === 'NEW_GAME_FOUNDER')) return composition;

  const sites = buildings.ids().map(id => buildings.get(id)).filter(site => site.lifecycle?.state === 'EXISTS');
  const hq = sites.find(site => site.identity.definitionId === 'HQ');
  if (!hq) return composition;
  const blocked = new Set(sites.map(site => Math.floor(site.position.x) + ',' + Math.floor(site.position.y)));
  const active = homes.find(state => buildings.get(state.buildingId).incomingResident);
  for (const home of active ? [active] : homes) {
    const house = buildings.get(home.buildingId);
    const visitor = house.incomingResident;
    const position = visitor?.position ?? hq.position;
    const target = { x: house.position.x + 0.25, y: house.position.y + 0.25 };
    const route = findWorkerRoute(owners.map, blocked, position, target, true);
    if (!route) continue;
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
    units.create({ identity, position: next, residentClass: 'GENERAL_RESIDENT', residentOrigin: 'FIRST_ARRIVAL' }, { id: personId });
    buildings.update(house.id, draft => { delete draft.incomingResident; });
    return Object.freeze({ ...composition, authoritative: withUpdatedOwners(owners, {
      residentHousingAssignment, populationProjection, homeAssignments: residentHousingAssignment.assignments,
      workforceProfiles: Object.freeze([...owners.workforceProfiles, profile]),
      workforceAssignments: Object.freeze([...owners.workforceAssignments, workforce]),
    }) });
  }
  return composition;
}
