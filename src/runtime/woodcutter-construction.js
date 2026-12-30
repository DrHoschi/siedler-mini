import { CONSTRUCTION_SITES } from '../domain/construction-sites.js';
import { BuildingConstructionProgressTransitionContract as Progress } from '../domain/building-construction-progress-transition-contract.js';
import { ConstructionCompletionIntegration } from '../domain/construction-completion-integration.js';
import { ConstructionDemandExistingLogisticsIntegration } from '../domain/construction-demand-existing-logistics-integration.js';
import { EconomicConstructionRequirementContract } from '../domain/economic-construction-requirement-contract.js';
import { BuildingStockMutationContract } from '../domain/building-stock-mutation-contract.js';
import { BuildingStockTransportReservationContract as Reservation } from '../domain/building-stock-transport-reservation-contract.js';
import { WorkforceAssignmentStateContract as Workforce } from '../domain/workforce-assignment-state-contract.js';
import { ResourceAssignment } from '../resources/resource-assignment.js';
import { ResourceMatching } from '../resources/resource-matching.js';
import { DirectTargetMovementExecution } from '../transport/direct-target-movement-execution.js';
import { TransportJobService } from '../transport/transport-job-service.js';
import { StableIdAllocator } from '../world/stable-id.js';
import { withUpdatedOwners } from './update-authoritative-owners.js';
import { findWorkerRoute } from './worker-route.js';

import { OperationalBuildingAdmissionContract } from '../domain/operational-building-admission-contract.js';
import { HousingHomeCapacityIntegrationContract as Housing } from '../domain/housing-home-capacity-integration-contract.js';
import { ResidentialBuildingAdmissionContract } from '../domain/residential-building-admission-contract.js';
import { ResidentialHousingCapacityOccupancyIntegration } from '../domain/residential-housing-capacity-occupancy-integration.js';
import { ResidentHousingAssignmentIntegration } from '../domain/resident-housing-assignment-integration.js';
import { projectAuthoritativePopulation } from '../ui/authoritative-population-projection.js';

function openHouse(owners, building, constructionCompletion, capacity) {
  const housingCapability = Housing.defineHousing({
    buildingIdentity: building.identity, capacity, populationPolicy: 'NO_AUTO_POPULATION',
  });
  const operationalAdmission = OperationalBuildingAdmissionContract.evaluate({ constructionCompletion, lifecycle: building.lifecycle });
  const residentialAdmission = ResidentialBuildingAdmissionContract.evaluate({
    operationalAdmission, buildingIdentity: building.identity, housingCapability,
  });
  const house = ResidentialHousingCapacityOccupancyIntegration.integrate({ residentialAdmission });
  const residentHousingAssignment = ResidentHousingAssignmentIntegration.integrate({
    housingIntegrations: [...owners.residentHousingAssignment.housingStates, house],
    assignments: owners.homeAssignments,
  });
  return {
    housingCapabilities: Object.freeze([...owners.housingCapabilities, housingCapability]),
    residentHousingAssignment,
    populationProjection: projectAuthoritativePopulation({
      assignmentIntegration: residentHousingAssignment, personIdentities: owners.populationProjection.sources.personIdentities,
    }),
  };
}

const BUILD_TIME_MS = 2500;
const WALK_CELLS_PER_SECOND = 2.5;

function requestMaterial(owners, building, demand, typeId, cost, source) {
  const { resourceState, resourceClaims: claims, resourceDemands: demands } = owners;
  const requirements = new EconomicConstructionRequirementContract({ demands });
  const requirement = demand ? requirements.get(demand.id) : requirements.create({
    buildingId: building.id,
    definitionId: typeId,
    targetAmount: cost,
    metadata: { source },
  });
  if (!requirement.remainingAmount) return owners;

  // Construction consumes central stock. Output awaiting pickup at another hut
  // is already represented by its own source-bound delivery.
  const hqResources = resourceState.ids().filter(id => {
    const resource = resourceState.get(id);
    return owners.domains.buildings.get(resource.ownerId)?.identity?.definitionId === 'HQ';
  });
  const matching = new ResourceMatching({
    resourceState: { ids: () => hqResources, get: id => resourceState.get(id) }, claims, demands,
  });
  const ids = new StableIdAllocator();
  for (const reservation of owners.buildingStockTransportReservations) ids.reserve(reservation.id);
  const links = new ConstructionDemandExistingLogisticsIntegration({
    resourceState, claims, demands, matching,
    assignment: new ResourceAssignment({ resourceState, claims, demands }),
    transportJobs: new TransportJobService({ jobStore: owners.domains.jobs, resourceState, claims, demands }),
  });
  const delivery = links.connect({
    requirement, sourceStocks: owners.buildingStocks,
    existingTransportReservations: owners.buildingStockTransportReservations,
    reservationIds: matching.matchDemand(requirement.demandId).selections.map(() => ids.next('transport-reservation')),
  });
  if (!delivery.reservations.length) return owners;
  const bound = delivery.reservations.map((reservation, index) =>
    Reservation.define({ ...reservation, jobId: delivery.transportJobs.jobs[index].id }));
  return withUpdatedOwners(owners, {
    buildingStockTransportReservations: Object.freeze([...owners.buildingStockTransportReservations, ...bound]),
  });
}

function routeToSite(owners, unit, site) {
  const blocked = new Set(Object.values(owners.domains.buildings.snapshot().items)
    .filter(building => building.lifecycle?.state === 'EXISTS' && building.position)
    .map(building => Math.floor(building.position.x) + ',' + Math.floor(building.position.y)));
  return findWorkerRoute(owners.map, blocked, unit.position, site.position, true);
}

function builderAssignment(owners, site, builders) {
  const buildingId = site.id;
  const buildingBinding = owners.workforceBindings.find(binding => binding.buildingId === buildingId);
  if (buildingBinding) {
    const worker = owners.workforceAssignments.find(state => state.assignmentId === buildingBinding.assignmentId);
    return { owners, worker: builders.some(profile => profile.personId === worker?.personId) ? worker : null };
  }
  const worker = owners.workforceAssignments.find(state =>
    state.availability === 'FREE' && builders.some(profile => profile.personId === state.personId)
    && !owners.domains.units.get(state.personId).pendingProfession
    && routeToSite(owners, owners.domains.units.get(state.personId), site));
  if (!worker) return { owners, worker: null };

  const ids = new StableIdAllocator();
  for (const state of owners.workforceAssignments) if (state.assignmentId) ids.reserve(state.assignmentId);
  for (const id of owners.domains.jobs.ids()) ids.reserve('assignment:' + id.split(':')[1]);
  const assigned = Workforce.assign(worker, ids.next('assignment'));
  const binding = Object.freeze({ kind: 'workforce-building-binding', buildingId, assignmentId: assigned.assignmentId });
  return {
    worker: assigned,
    owners: withUpdatedOwners(owners, {
      workforceAssignments: Object.freeze(owners.workforceAssignments.map(state =>
        state.personId === assigned.personId ? assigned : state)),
      workforceBindings: Object.freeze([...owners.workforceBindings, binding]),
    }),
  };
}

function releaseBuilder(owners, worker) {
  return {
    workforceAssignments: Object.freeze(owners.workforceAssignments.map(state =>
      state.personId === worker.personId ? Workforce.release(state) : state)),
    workforceBindings: Object.freeze(owners.workforceBindings.filter(binding =>
      binding.assignmentId !== worker.assignmentId)),
  };
}

function advanceSite(owners, building, builders, dtMs) {
  let progress = owners.constructionProgress.find(row => row.buildingId === building.id);
  if (progress?.state === 'COMPLETED') return owners;
  if (!progress) {
    progress = Progress.define({ buildingId: building.id });
    owners = withUpdatedOwners(owners, { constructionProgress: Object.freeze([...owners.constructionProgress, progress]) });
  }
  const site = CONSTRUCTION_SITES[building.identity.definitionId];
  const materials = new Map();
  let ready = true;
  for (const [name, cost] of Object.entries(site.cost)) {
    const typeId = owners.resourceState.definitionIds().find(id => owners.resourceState.getDefinition(id).technicalName === name);
    if (!typeId) return owners;
    const demand = owners.resourceDemands.ids().map(id => owners.resourceDemands.get(id)).find(row =>
      row.consumerId === building.id && row.definitionId === typeId && row.metadata.source === site.construction);
    if (!demand || demand.remainingAmount) owners = requestMaterial(owners, building, demand, typeId, cost, site.construction);
    const stock = owners.buildingStocks.find(row => row.buildingId === building.id && row.resourceTypeId === typeId);
    if (demand?.fulfilledAmount !== cost || (stock?.quantity ?? 0) < cost) ready = false;
    materials.set(stock, cost);
  }
  if (!ready) return owners;

  const assignment = builderAssignment(owners, building, builders);
  const worker = assignment.worker;
  if (!worker) return owners;
  owners = assignment.owners;
  const unit = owners.domains.units.get(worker.personId);
  const target = building.position;
  if (unit.position.x !== target.x || unit.position.y !== target.y) {
    const route = routeToSite(owners, unit, building);
    if (!route) return withUpdatedOwners(owners, releaseBuilder(owners, worker));
    const movement = DirectTargetMovementExecution.advance({
      unitId: unit.id, currentPosition: unit.position, state: 'MOVING', targetPosition: route[0],
    }, dtMs * WALK_CELLS_PER_SECOND / 1000);
    owners.domains.units.update(unit.id, draft => { draft.position = movement.currentPosition; });
    return owners;
  }

  // Persist the actual work fraction. Reloading an occupied site resumes at
  // the saved position and progress with exactly the same assigned builder.
  const fraction = Math.min(progress.progress === 0 ? 0.5 : 1, progress.progress + dtMs / BUILD_TIME_MS);
  const next = Progress.advance(progress, fraction);
  const changes = {
    constructionProgress: Object.freeze(owners.constructionProgress.map(row => row.buildingId === building.id ? next : row)),
  };
  if (next.state === 'COMPLETED') {
    const completion = ConstructionCompletionIntegration.complete({ previousProgress: progress, transitions: [next], progress: next });
    if (site.capacity) Object.assign(changes, openHouse(owners, building, completion, site.capacity));
    changes.buildingStocks = Object.freeze(owners.buildingStocks.map(stock =>
      materials.has(stock) ? BuildingStockMutationContract.remove(stock, materials.get(stock)) : stock));
    // Material delivery and the later pickup service are distinct choices.
    if (building.transportPriority !== undefined) {
      owners.domains.buildings.update(building.id, draft => { delete draft.transportPriority; });
    }
    Object.assign(changes, releaseBuilder(owners, worker));
  }
  return withUpdatedOwners(owners, changes);
}

export function advanceWoodcutterConstruction(composition, dtMs) {
  if (!(dtMs > 0) || !Number.isFinite(dtMs)) return composition;
  let owners = composition.authoritative;
  const huts = owners.domains.buildings.ids().map(id => owners.domains.buildings.get(id)).filter(building =>
    CONSTRUCTION_SITES[building.identity?.definitionId] && building.lifecycle?.state === 'EXISTS');
  if (!huts.length) return composition;
  const builders = owners.workforceProfiles.filter(profile => profile.capabilities.includes('CAN_BUILD'));
  if (!builders.some(profile => owners.domains.units.get(profile.personId)?.residentOrigin === 'NEW_GAME_FOUNDER')) return composition;
  for (const hut of huts) owners = advanceSite(owners, hut, builders, dtMs);
  return owners === composition.authoritative ? composition : Object.freeze({ ...composition, authoritative: owners });
}
