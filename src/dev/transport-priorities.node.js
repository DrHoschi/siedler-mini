// Real construction, extraction, dispatch, saving and delivery in the player runtime.
import assert from 'node:assert/strict';
import { hud } from './player-entry-test-dom.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const building = id => game.domains.buildings.get(id);
const job = id => game.domains.jobs.get(id);
const pending = () => game.domains.jobs.ids().map(job).filter(row => row.status === 'PENDING');
const executions = () => owners().transportExecutions;
const active = id => executions().find(row => row.jobId === id);
const worker = role => owners().workforceProfiles.find(row => row.specialization === role).personId;
const stock = (id, name) => owners().buildingStocks.find(row => row.buildingId === id
  && owners().resourceState.getDefinition(row.resourceTypeId).technicalName === name)?.quantity ?? 0;

function step() {
  game.runtime.scheduler.step(100);
  const activeLoads = executions();
  for (const ids of [activeLoads.map(row => row.unitId), activeLoads.map(row => job(row.jobId).resourceId)]) {
    assert.equal(new Set(ids).size, ids.length, 'no double dispatch of a carrier or resource');
  }
}

function until(test, description) {
  for (let i = 0; i < 500; i++) {
    if (test()) return;
    step();
  }
  assert.fail('Timed out waiting for ' + description);
}

function place(definitionId, x, y) {
  const result = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId, targetCellId: game.map.cellIdAt(x, y) }),
    deactivate() {},
  } }).confirm();
  assert.equal(result.status, 'COMMITTED', definitionId);
  return result.commitResult.buildingId;
}

async function reload(label) {
  const before = executions().map(({ jobId, unitId, state }) => ({ jobId, unitId, state }));
  game.runtime.pause();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?transport-priorities=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
  assert.deepEqual(executions().map(({ jobId, unitId, state }) => ({ jobId, unitId, state })), before);
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const miner = worker('QUARRY_WORKER');
  const quarry = place('QUARRY', 6, 1);
  assert.equal(game.setTransportPriority(hq, 'HIGH'), false);
  assert.equal(game.setTransportPriority(quarry, 'UNKNOWN'), false);
  assert.equal(game.setTransportPriority(quarry, 'LOW'), true);
  until(() => game.domains.units.get(miner).quarrying?.phase === 'RETURNING', 'first stone');
  assert.equal(building(quarry).transportPriority, undefined, 'construction preference ends at completion');
  assert.equal(game.setProductionPaused(quarry, true), true);

  // The only carrier starts fetching wood. The house stone is queued before the
  // miner deposits his stone, so choosing the quarry next must override FIFO.
  const house = place('HOUSE_SMALL', 6, 5);
  until(() => pending().length === 3, 'two materials and one pickup');
  const [wood, stone, pickup] = pending();
  assert.equal(wood.targetId, house);
  assert.equal(stone.targetId, house);
  assert.equal(pickup.sourceLocation.refId, quarry);
  assert.equal(pickup.targetId, hq);
  const carrier = worker('CARRIER');
  assert.equal(active(wood.id).state, 'TO_PICKUP');
  assert.equal(game.setTransportPriority(house, 'LOW'), true);
  assert.equal(game.setTransportPriority(quarry, 'HIGH'), true);
  await reload('before-pickup');
  assert.equal(building(house).transportPriority, 'LOW');
  assert.equal(building(quarry).transportPriority, 'HIGH');
  until(() => {
    if (job(wood.id).status === 'RELEASED') return true;
    assert.equal(active(wood.id).unitId, carrier);
    return false;
  }, 'uninterrupted wood delivery');
  assert.equal(stock(house, 'wood'), 3);
  assert.equal(active(pickup.id).unitId, carrier);
  assert.equal(active(pickup.id).state, 'TO_PICKUP');
  assert.ok(!active(stone.id));

  // Reverse priorities while the carrier walks to the quarry. The assigned trip
  // must still complete, including a reload while carrying the stone to the HQ.
  assert.equal(game.setTransportPriority(house, 'HIGH'), true);
  assert.equal(game.setTransportPriority(quarry, 'LOW'), true);
  until(() => {
    assert.equal(active(pickup.id).unitId, carrier);
    assert.equal(stock(hq, 'stone'), 19);
    return active(pickup.id).state === 'TO_DROPOFF';
  }, 'loaded carrier');
  await reload('with-stone');
  until(() => {
    const arrived = job(pickup.id).status === 'RELEASED';
    assert.equal(stock(hq, 'stone'), 19 + Number(arrived));
    assert.equal(hud['#hud-stone'].textContent, String(stock(hq, 'stone')));
    return arrived;
  }, 'one HQ credit');
  assert.deepEqual(game.domains.units.get(carrier).position, building(hq).position);
  assert.equal(stock(quarry, 'stone'), 0);
  assert.equal(active(stone.id).unitId, carrier);
  until(() => owners().populationProjection.count === 7, 'house completion and arrival');
  assert.equal(stock(hq, 'stone'), 19);
  assert.equal(building(house).transportPriority, undefined);
  assert.equal(game.setTransportPriority(house, 'HIGH'), false);

  // Two carriers share the same HQ wood and stone stacks. Both must pick a
  // different load for the newer, higher-priority site before the older one.
  assert.equal(game.setProfession(worker('GENERAL_RESIDENT'), 'CARRIER'), 'CHANGED');
  const older = place('HOUSE_MIDDLE', 5, 4);
  const newer = place('HOUSE_MIDDLE', 3, 2);
  assert.equal(game.setTransportPriority(older, 'LOW'), true);
  step();
  assert.equal(pending().length, 4);
  assert.equal(executions().length, 2);
  assert.ok(executions().every(row => job(row.jobId).targetId === newer));
  assert.deepEqual(executions().map(row => job(row.jobId).amount).sort(), [2, 4]);
  until(() => !pending().length, 'both sites supplied');
  assert.equal(stock(hq, 'wood'), 8);
  assert.equal(stock(hq, 'stone'), 15);
  assert.equal(executions().length, 0);

  // Each woodcutter site needs one load. Three newer HIGH jobs may pass the
  // oldest LOW job. Continuing mid-trip must not give the fourth one a turn first.
  game.runtime.pause();
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [freshHq] = game.domains.buildings.ids();
  const sites = [[4, 3], [3, 2], [3, 3], [4, 1], [5, 4]].map(([x, y]) => place('WOODCUTTER', x, y));
  assert.equal(game.setTransportPriority(sites[0], 'LOW'), true);
  step();
  assert.equal(pending().length, sites.length);
  for (const index of [1, 2, 3, 0, 4]) {
    assert.equal(executions().length, 1);
    const [{ jobId }] = executions();
    assert.equal(job(jobId).targetId, sites[index], 'expected site ' + index);
    if (index === 3) await reload('third-overtake');
    until(() => job(jobId).status === 'RELEASED', 'wood delivered to site ' + index);
  }
  assert.equal(stock(freshHq, 'wood'), 10);
  console.log('Transport priority, uninterrupted trips, Continue, HQ delivery, two carriers and fairness passed.');
} finally {
  game.runtime.pause();
}
