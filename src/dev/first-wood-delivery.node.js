// Exercise the real player entry with its normal scheduler and persistent owners.
import assert from 'node:assert/strict';
import { projectPlayerSelectionContextPanel } from '../ui/player-selection-context-panel-integration.js';
import { hud } from './player-entry-test-dom.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const woodStock = buildingId => owners().buildingStocks.find(stock =>
  stock.buildingId === buildingId && owners().resourceState.getDefinition(stock.resourceTypeId).technicalName === 'wood')?.quantity ?? 0;

function advanceUntil(predicate, description) {
  for (let step = 0; step < 1000; step++) {
    if (predicate()) return;
    game.runtime.scheduler.step(100);
  }
  assert.fail('Timed out waiting for ' + description);
}

async function reload(saveNumber) {
  game.runtime.pause();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?wood-reload=' + saveNumber);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', result.error ?? result.reason);
  game.runtime.scheduler.pause();
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const founders = game.domains.units.ids();
  assert.equal(founders.length, 6);
  const [hqId] = game.domains.buildings.ids();
  assert.equal(woodStock(hqId), 20);
  const placement = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: 'WOODCUTTER', targetCellId: game.map.cellIdAt(4, 3) }),
    deactivate() {},
  } });
  const placed = placement.confirm();
  assert.equal(placed.status, 'COMMITTED');
  const hutId = placed.commitResult.buildingId;
  advanceUntil(() => owners().constructionProgress.some(row => row.buildingId === hutId && row.state === 'IN_PROGRESS'), 'builder at site');
  assert.equal(woodStock(hqId), 18);
  await reload(1);
  advanceUntil(() => owners().productionEffectReceipts.some(row => row.buildingId === hutId), 'first log at hut');
  assert.equal(woodStock(hutId), 1);
  assert.equal(woodStock(hqId), 18);
  assert.equal(hud['#hud-wood'].textContent, '18');
  const outputInTransit = () => owners().transportExecutions.find(execution =>
    execution.state === 'TO_DROPOFF' && game.domains.jobs.get(execution.jobId).targetId === hqId);
  advanceUntil(outputInTransit, 'first log carried to town hall');
  const jobId = outputInTransit().jobId;
  await reload(2);
  assert.equal(outputInTransit().jobId, jobId);
  assert.equal(woodStock(hqId), 18);
  advanceUntil(() => woodStock(hqId) > 18, 'first arrival at the town hall');
  assert.equal(woodStock(hqId), 19);
  assert.equal(hud['#hud-wood'].textContent, '19');
  assert.equal(game.domains.jobs.get(jobId).status, 'RELEASED');
  await reload(3);
  assert.equal(woodStock(hqId), 19);
  assert.deepEqual(game.domains.units.ids(), founders);
  assert.deepEqual(Object.values(hud).map(item => item.textContent), ['19', '20', '0', '0', '0', '100', '6']);
  // Continue the established wood settlement through the older slot, then keep
  // the new quarry save separate while both industries share the same carrier.
  game.runtime.pause();
  await game.saveToBrowserStorage();
  const storage = window.localStorage;
  const oldKey = 'neue-siedler.savegame.first-wood.v2';
  const newKey = game.browserSaveGameStorage.key;
  const previous = storage.getItem(newKey);
  storage.setItem(oldKey, previous);
  storage.removeItem(newKey);
  await import('../main.js?quarry-migration');
  game = window.CleanRuntime;
  assert.equal(game.continueFromBrowserStorage().status, 'CONTINUED');
  game.runtime.scheduler.pause();
  const quarry = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: 'QUARRY', targetCellId: game.map.cellIdAt(5, 3) }),
    deactivate() {},
  } }).confirm().commitResult.buildingId;
  assert.ok(quarry);
  const stone = owners().resourceState.definitionIds().find(id => owners().resourceState.getDefinition(id).technicalName === 'stone');
  const stones = id => owners().buildingStocks.find(row => row.buildingId === id && row.resourceTypeId === stone)?.quantity ?? 0;
  const miner = () => game.domains.units.get(owners().workforceProfiles.find(p => p.specialization === 'QUARRY_WORKER').personId);
  advanceUntil(() => miner().quarrying?.phase === 'MINING', 'worker mining a real deposit');
  assert.equal(stones(hqId), 19);
  const source = miner().quarrying.outcropId;
  await reload(4);
  assert.equal(miner().quarrying.outcropId, source);
  advanceUntil(() => miner().quarrying?.phase === 'RETURNING', 'mined stone en route to quarry');
  assert.equal(owners().world.get(source).state, 'MINED');
  assert.equal(owners().world.get(source).stoneStock, 4);
  assert.equal(stones(quarry), 0);
  advanceUntil(() => stones(quarry) === 1, 'stone deposited at quarry');
  assert.equal(owners().world.get(source).state, 'AVAILABLE');
  assert.equal(stones(hqId), 19);
  const stoneInTransit = () => owners().transportExecutions.find(execution => {
    const job = game.domains.jobs.get(execution.jobId);
    return execution.state === 'TO_DROPOFF' && job.definitionId === stone && job.targetId === hqId;
  });
  advanceUntil(stoneInTransit, 'carrier returning with stone');
  const shipment = stoneInTransit().jobId;
  await reload(5);
  assert.equal(stoneInTransit().jobId, shipment);
  assert.equal(hud['#hud-stone'].textContent, '19');
  advanceUntil(() => stones(hqId) === 20, 'stone delivered to town hall');
  assert.equal(game.domains.jobs.get(shipment).status, 'RELEASED');
  assert.equal(hud['#hud-stone'].textContent, '20');
  await reload(6);
  assert.deepEqual(game.domains.units.ids(), founders);
  assert.equal(stones(hqId), 20);
  assert.equal(storage.getItem(oldKey), previous);
  const placeFishery = (x, y) => createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: 'FISHER', targetCellId: game.map.cellIdAt(x, y) }),
    deactivate() {},
  } }).confirm();
  assert.notEqual(placeFishery(3, 3).status, 'COMMITTED');
  assert.notEqual(placeFishery(4, 0).status, 'COMMITTED');
  const fishery = placeFishery(4, 1).commitResult.buildingId;
  const fish = owners().resourceState.definitionIds().find(id => owners().resourceState.getDefinition(id).technicalName === 'fish');
  const fishStock = id => owners().buildingStocks.find(row => row.buildingId === id && row.resourceTypeId === fish)?.quantity ?? 0;
  const fisher = () => game.domains.units.get(owners().workforceProfiles.find(p => p.specialization === 'FISHER').personId);
  advanceUntil(() => fisher().fishing?.phase === 'FISHING', 'fisher casting at the shore');
  advanceUntil(() => fisher().fishing?.phase === 'RETURNING', 'fisher returning with catch');
  assert.equal(fishStock(fishery), 0);
  await reload(7);
  advanceUntil(() => fishStock(fishery) === 1, 'first fish at hut');
  assert.equal(fishStock(hqId), 0);
  advanceUntil(() => owners().transportExecutions.some(row => row.state === 'TO_DROPOFF'
    && game.domains.jobs.get(row.jobId).definitionId === fish), 'fish in transit');
  assert.equal(hud['#hud-fish'].textContent, '0');
  await reload(8);
  advanceUntil(() => fishStock(hqId) === 1, 'first fish arrival');
  assert.equal(hud['#hud-fish'].textContent, '1');
  await reload(9);
  assert.equal(fishStock(hqId), 1);
  advanceUntil(() => fishStock(hqId) === 2, 'second catch delivered');
  const lodge = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: 'HUNTER', targetCellId: game.map.cellIdAt(3, 3) }),
    deactivate() {},
  } }).confirm().commitResult.buildingId;
  const meat = owners().resourceState.definitionIds().find(id => owners().resourceState.getDefinition(id).technicalName === 'meat');
  const meatStock = id => owners().buildingStocks.find(row => row.buildingId === id && row.resourceTypeId === meat)?.quantity ?? 0;
  const hunter = () => game.domains.units.get(owners().workforceProfiles.find(p => p.specialization === 'HUNTER').personId);
  advanceUntil(() => hunter().hunting?.phase === 'HUNTING', 'hunter reaches live deer');
  const deer = hunter().hunting.deerId;
  assert.equal(owners().world.get(deer).state, 'ALIVE');
  advanceUntil(() => hunter().hunting?.phase === 'RETURNING', 'hunter returning with game');
  assert.equal(owners().world.get(deer).state, 'HARVESTED');
  assert.equal(meatStock(lodge), 0);
  await reload(10);
  advanceUntil(() => meatStock(lodge) === 1, 'first meat at hut');
  assert.equal(meatStock(hqId), 0);
  const shipmentWithMeat = () => owners().transportExecutions.find(row => row.state === 'TO_DROPOFF'
    && game.domains.jobs.get(row.jobId).targetId === hqId && game.domains.jobs.get(row.jobId).definitionId === meat);
  advanceUntil(shipmentWithMeat, 'carrier returning with first meat');
  const meatJob = shipmentWithMeat().jobId;
  assert.equal(hud['#hud-meat'].textContent, '0');
  await reload(11);
  assert.equal(shipmentWithMeat().jobId, meatJob);
  assert.equal(meatStock(hqId), 0);
  advanceUntil(() => meatStock(hqId) === 1, 'first meat at HQ');
  assert.equal(hud['#hud-meat'].textContent, '1');
  assert.equal(game.domains.jobs.get(meatJob).status, 'RELEASED');
  await reload(12);
  assert.equal(meatStock(hqId), 1);
  assert.equal(owners().world.get(deer).state, 'HARVESTED');
  assert.deepEqual(game.domains.units.ids(), founders);
  const placeHouse = (x, y, definitionId = 'HOUSE_SMALL') => createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId, targetCellId: game.map.cellIdAt(x, y) }),
    deactivate() {},
  } }).confirm().commitResult.buildingId;
  const house = placeHouse(3, 2);
  const state = () => owners().constructionProgress.find(row => row.buildingId === house)?.state;
  const capacity = () => owners().residentHousingAssignment.housingStates.reduce((total, row) => total + row.capacity, 0);
  assert.equal(capacity(), 6);
  advanceUntil(() => state() === 'IN_PROGRESS', 'builder constructing small house');
  assert.equal(woodStock(house), 3);
  assert.equal(stones(house), 1);
  assert.equal(capacity(), 6);
  await reload(13);
  assert.equal(capacity(), 6);
  advanceUntil(() => state() === 'COMPLETED', 'small house completed');
  assert.equal(capacity(), 8);
  assert.equal(woodStock(house), 0);
  assert.equal(stones(house), 0);
  await reload(14);
  assert.equal(capacity(), 8);
  assert.equal(owners().populationProjection.occupiedHousingSlots, 6);
  assert.deepEqual(game.domains.units.ids(), founders);
  const panel = projectPlayerSelectionContextPanel({
    selectionContext: { selected: { kind: 'building', id: hqId, definitionId: 'HQ' } },
    runtimeComposition: game.getActiveRuntimeComposition(),
  });
  assert.equal(panel.selected.metric, '6 von 8 Wohnplätzen belegt');
  const visitor = game.domains.buildings.get(house).incomingResident;
  assert.ok(visitor);
  advanceUntil(() => owners().populationProjection.count === 7, 'first resident arrives');
  const newcomer = game.domains.units.ids().find(id => !founders.includes(id));
  const metric = (id, definitionId) => projectPlayerSelectionContextPanel({
    selectionContext: { selected: { kind: 'building', id, definitionId } }, runtimeComposition: game.getActiveRuntimeComposition(),
  }).selected.metric;
  assert.equal(metric(house, 'HOUSE_SMALL'), 'Wohnen 1/2');
  assert.equal(metric(hqId, 'HQ'), '7 von 8 Wohnplätzen belegt');
  const second = placeHouse(2, 4);
  advanceUntil(() => capacity() === 10, 'second small house completed');
  await reload(15);
  for (let step = 0; step < 100; step++) game.runtime.scheduler.step(100);
  assert.equal(metric(hqId, 'HQ'), '7 von 10 Wohnplätzen belegt');
  assert.equal(metric(house, 'HOUSE_SMALL'), 'Wohnen 1/2');
  assert.equal(metric(second, 'HOUSE_SMALL'), 'Wohnen 0/2');
  assert.deepEqual(game.domains.units.ids(), [...founders, newcomer]);
  game.appointCarrier(newcomer);
  game.appointCarrier(newcomer);
  const carrierIds = () => game.domains.units.ids().filter(id => game.domains.units.get(id).carrier);
  assert.deepEqual(carrierIds(), [founders[0], newcomer]);
  const fishRun = () => owners().transportExecutions.find(row => row.unitId === newcomer
    && game.domains.jobs.get(row.jobId).definitionId === fish);
  advanceUntil(() => fishRun()?.state === 'TO_DROPOFF', 'second carrier picks up a fish');
  const deliveryId = fishRun().jobId;
  assert.equal(game.domains.jobs.get(deliveryId).sourceLocation.refId, fishery);
  assert.equal(game.domains.jobs.get(deliveryId).amount, 1);
  const beforeFish = fishStock(hqId);
  await reload(16);
  assert.equal(fishRun().jobId, deliveryId);
  advanceUntil(() => {
    const delivered = game.domains.jobs.get(deliveryId).status === 'RELEASED';
    assert.equal(fishStock(hqId), beforeFish + Number(delivered));
    return delivered;
  }, 'second carrier arrives with exactly one fish');
  assert.equal(hud['#hud-fish'].textContent, String(beforeFish + 1));
  assert.equal(metric(hqId, 'HQ'), '7 von 10 Wohnplätzen belegt');
  await reload(17);
  assert.deepEqual(carrierIds(), [founders[0], newcomer]);
  assert.equal(metric(house, 'HOUSE_SMALL'), 'Wohnen 1/2');
  const medium = placeHouse(4, 4, 'HOUSE_MIDDLE');
  assert.equal(game.inviteResident(medium), false);
  const hauling = new Set();
  const mediumState = () => owners().constructionProgress.find(row => row.buildingId === medium)?.state;
  advanceUntil(() => {
    for (const execution of owners().transportExecutions) {
      if (game.domains.jobs.get(execution.jobId).targetId === medium) hauling.add(execution.unitId);
    }
    assert.equal(capacity(), 10);
    return mediumState() === 'IN_PROGRESS';
  }, 'two carriers supply the medium house');
  assert.deepEqual([...hauling].sort(), carrierIds());
  assert.equal(woodStock(medium), 4);
  assert.equal(stones(medium), 2);
  await reload(18);
  assert.equal(metric(hqId, 'HQ'), '7 von 10 Wohnplätzen belegt');
  advanceUntil(() => {
    const complete = mediumState() === 'COMPLETED';
    assert.equal(capacity(), complete ? 13 : 10);
    return complete;
  }, 'medium house completed');
  assert.equal(woodStock(medium), 0);
  assert.equal(stones(medium), 0);
  await reload(19);
  assert.equal(metric(hqId, 'HQ'), '7 von 13 Wohnplätzen belegt');
  assert.equal(metric(medium, 'HOUSE_MIDDLE'), 'Wohnen 0/3');
  const afterConstruction = fishStock(hqId);
  advanceUntil(() => fishStock(hqId) > afterConstruction, "fish delivered after loading completed village");
  await reload(20);
  advanceUntil(() => fishStock(hqId) > afterConstruction + 1, "fish delivered after second Continue");

  const incoming = () => game.domains.buildings.get(medium).incomingResident;
  const previousResidents = [...founders, newcomer];
  assert.equal(game.inviteResident(hqId), false);
  assert.equal(game.inviteResident(fishery), false);
  assert.equal(game.inviteResident(second), false);
  assert.equal(game.inviteResident(medium), true);
  assert.equal(game.inviteResident(medium), false);
  const departure = { ...incoming().position };
  game.runtime.scheduler.step(100);
  const enRoute = { ...incoming().position };
  assert.notDeepEqual(enRoute, departure);
  await reload(21);
  assert.deepEqual(incoming().position, enRoute);
  assert.equal(game.inviteResident(medium), false);
  assert.deepEqual(incoming().position, enRoute);
  assert.equal(metric(hqId, 'HQ'), '7 von 13 Wohnplätzen belegt');
  assert.equal(metric(medium, 'HOUSE_MIDDLE'), 'Wohnen 0/3');
  advanceUntil(() => {
    if (!incoming()) return true;
    assert.equal(owners().populationProjection.count, 7);
    assert.equal(owners().homeAssignments.length, 7);
    assert.deepEqual(game.domains.units.ids(), previousResidents);
    return false;
  }, 'invited resident reaches the medium house');
  const eighth = game.domains.units.ids().find(id => !previousResidents.includes(id));
  assert.ok(eighth);
  const checkSecondArrival = () => {
    assert.ok(!incoming());
    assert.deepEqual(game.domains.units.ids(), [...previousResidents, eighth]);
    assert.equal(game.domains.units.get(eighth).residentOrigin, 'SECOND_ARRIVAL');
    assert.deepEqual(carrierIds(), [founders[0], newcomer]);
    assert.equal(owners().populationProjection.count, 8);
    assert.equal(owners().homeAssignments.length, 8);
    assert.deepEqual(owners().homeAssignments.filter(row => row.homeBuildingId === medium)
      .map(row => row.personId), [eighth]);
    assert.equal(metric(hqId, 'HQ'), '8 von 13 Wohnplätzen belegt');
    assert.equal(metric(medium, 'HOUSE_MIDDLE'), 'Wohnen 1/3');
    assert.equal(hud['#hud-population'].textContent, '8');
    assert.equal(game.inviteResident(medium), false);
  };
  checkSecondArrival();
  await reload(22);
  for (let step = 0; step < 100; step++) game.runtime.scheduler.step(100);
  checkSecondArrival();

  const profession = id => owners().workforceProfiles.find(row => row.personId === id).specialization;
  const eighthUnit = () => game.domains.units.get(eighth);
  const eighthAssignment = () => owners().workforceAssignments.find(row => row.personId === eighth);
  for (const id of founders) assert.equal(game.setProfession(id, 'GENERAL_RESIDENT'), 'REJECTED');
  assert.equal(game.setProfession(eighth, 'UNKNOWN'), 'REJECTED');
  assert.equal(game.setProfession(eighth, 'GENERAL_RESIDENT'), 'UNCHANGED');
  assert.equal(game.setProfession(eighth, 'CARRIER'), 'CHANGED');
  assert.deepEqual(carrierIds(), [founders[0], newcomer, eighth]);
  await reload(23);
  assert.equal(profession(eighth), 'CARRIER');
  assert.equal(eighthUnit().carrier.state, 'AVAILABLE');
  const extraDelivery = () => owners().transportExecutions.find(row =>
    row.unitId === eighth && row.state === 'TO_DROPOFF' && game.domains.jobs.get(row.jobId).definitionId === fish);
  advanceUntil(extraDelivery, 'eighth resident carries fish');
  const extraJob = extraDelivery().jobId;
  const beforeDropoff = fishStock(hqId);
  assert.equal(game.setProfession(eighth, 'BUILDER'), 'QUEUED');
  await reload('carrier-change');
  assert.equal(eighthUnit().pendingProfession, 'BUILDER');
  assert.equal(profession(eighth), 'CARRIER');
  advanceUntil(() => profession(eighth) === 'BUILDER', 'switched after fish delivery');
  assert.equal(game.domains.jobs.get(extraJob).status, 'RELEASED');
  assert.equal(fishStock(hqId), beforeDropoff + 1);
  assert.ok(!eighthUnit().carrier);
  for (const role of ['LUMBERJACK', 'QUARRY_WORKER', 'HUNTER', 'FISHER']) {
    assert.equal(game.setProfession(eighth, role), 'CHANGED');
    assert.equal(profession(eighth), role);
    assert.ok(!eighthUnit().carrier);
  }
  // The first hut stays staffed. A free second fisher takes the next completed hut.
  const secondFishery = placeFishery(5, 4).commitResult.buildingId;
  assert.ok(secondFishery);
  advanceUntil(() => eighthUnit().fishing?.phase === 'FISHING', 'second fisher casting');
  assert.equal(eighthUnit().fishing.buildingId, secondFishery);
  assert.equal(fisher().fishing.buildingId, fishery);
  assert.notEqual(eighthUnit().fishing.pondId, fisher().fishing.pondId);
  assert.ok(!eighthUnit().carrier, 'other deliveries must not restore a previous carrier role');
  const fisherBinding = eighthAssignment().assignmentId;
  assert.ok(fisherBinding);
  assert.equal(game.setProfession(eighth, 'GENERAL_RESIDENT'), 'QUEUED');
  assert.equal(eighthUnit().pendingProfession, 'GENERAL_RESIDENT');
  assert.equal(profession(eighth), 'FISHER');
  await reload(24);
  assert.equal(eighthUnit().pendingProfession, 'GENERAL_RESIDENT');
  assert.equal(eighthAssignment().assignmentId, fisherBinding);
  advanceUntil(() => eighthUnit().fishing?.phase === 'RETURNING', 'finish catch before profession change');
  assert.equal(profession(eighth), 'FISHER');
  assert.equal(fishStock(secondFishery), 0);
  advanceUntil(() => profession(eighth) === 'GENERAL_RESIDENT', 'change profession after depositing catch');
  assert.equal(fishStock(secondFishery), 1);
  assert.ok(!eighthUnit().pendingProfession && !eighthUnit().fishing);
  assert.equal(eighthAssignment().availability, 'FREE');
  assert.ok(!owners().workforceBindings.some(row => row.buildingId === secondFishery));
  await reload(25);
  assert.equal(profession(eighth), 'GENERAL_RESIDENT');
  assert.equal(game.setProfession(eighth, 'FISHER'), 'CHANGED');
  advanceUntil(() => eighthUnit().fishing?.phase === 'FISHING', 'released hut staffed again');
  assert.equal(eighthUnit().fishing.buildingId, secondFishery);
  assert.equal(owners().workforceBindings.filter(row => row.buildingId === secondFishery).length, 1);
  assert.equal(game.setProfession(eighth, 'BUILDER'), 'QUEUED');
  assert.equal(game.setProfession(eighth, 'FISHER'), 'CANCELLED');
  assert.ok(!eighthUnit().pendingProfession);
  checkSecondArrival();
  console.log('Resident professions, second fisher, deferred change and reassignment passed.');
  console.log('Second resident invitation, arrival and reload without duplicates passed.');
  console.log('Medium house, two carrier deliveries, completion and reload passed.');
  console.log('Second carrier fish delivery and reload passed.');
  console.log('First resident arrival, two houses and reload passed.');
  console.log('Small house construction, occupancy and reload passed.');
  console.log('Wood, stone, fish and meat deliveries passed, including twelve reloads.');
} finally {
  game.runtime.pause();
}
