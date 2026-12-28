// A local pause stops the selected workplace, never the settlement or its deliveries.
import assert from 'node:assert/strict';
import { hud } from './player-entry-test-dom.js';
import { WORKPLACES } from '../domain/construction-sites.js';
import { projectWoodcuttingView } from '../ui/woodcutting-view.js';
import { hitTestWorldCommands } from '../ui/world-selection-context-projection.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const stock = (id, name) => owners().buildingStocks.find(row => row.buildingId === id
  && owners().resourceState.getDefinition(row.resourceTypeId).technicalName === name)?.quantity ?? 0;
const receipts = id => owners().productionEffectReceipts.filter(row => row.buildingId === id);
const work = (id, activity) => game.domains.units.get(id)[activity];
const worker = role => owners().workforceProfiles.find(row => row.specialization === role).personId;
const step = () => game.runtime.scheduler.step(100);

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

function paused(id) {
  const hut = game.domains.buildings.get(id);
  return hut.identity.definitionId === 'FISHER' ? hut.fishingPaused : hut.productionPaused;
}

function toggle(id, value) {
  assert.equal(game.setProductionPaused(id, value), true);
  assert.equal(paused(id), value);
  assert.equal(game.runtime.state, 'RUNNING');
  const { commands } = game.renderCurrentWorld();
  const badge = commands.find(c => c.role === 'production-paused' && c.sourceId === id);
  assert.equal(Boolean(badge), value);
  if (badge) assert.deepEqual(hitTestWorldCommands(commands, badge), { kind: 'building', id });
}

async function reload(label) {
  game.runtime.pause();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?production-controls=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
  assert.equal(game.runtime.state, 'RUNNING');
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const miner = worker('QUARRY_WORKER');
  const mining = () => work(miner, 'quarrying');
  const quarry = place('QUARRY', 6, 1);
  const deposit = () => projectWoodcuttingView(owners()).huts.get(quarry).stoneDeposit;
  assert.equal(game.setProductionPaused(hq, true), false);
  assert.equal(game.setProductionPaused(quarry, true), false, 'no production on a construction site');
  until(() => mining()?.phase === 'MINING', 'first rock');
  assert.equal(game.setProductionPaused(quarry, 'false'), false);
  const rockId = mining().outcropId;
  const remaining = () => game.world.get(rockId).stoneStock;
  assert.equal(stock(hq, 'stone'), 19);

  // Two extractions leave 3/5. Save immediately, before the second stone reaches the quarry.
  until(() => remaining() === 3, 'second extraction');
  assert.equal(mining().phase, 'RETURNING');
  assert.equal(receipts(quarry).length, 1);
  toggle(quarry, true);
  await reload('returning');
  assert.equal(paused(quarry), true);
  assert.equal(mining().outcropId, rockId);
  until(() => receipts(quarry).length === 2, 'second stone deposited during pause');
  assert.equal(stock(quarry, 'stone') + stock(hq, 'stone'), 21);
  assert.ok(stock(quarry, 'stone') > 0);
  const shipment = () => owners().transportExecutions.find(row =>
    row.state === 'TO_DROPOFF' && game.domains.jobs.get(row.jobId).sourceLocation.refId === quarry);
  until(shipment, 'carrier delivering during pause');
  const { jobId, unitId } = shipment();
  const beforeDelivery = stock(hq, 'stone');
  await reload('delivery');
  assert.equal(shipment()?.jobId, jobId);
  assert.equal(paused(quarry), true);
  until(() => {
    const delivered = game.domains.jobs.get(jobId).status === 'RELEASED';
    assert.equal(stock(hq, 'stone'), beforeDelivery + Number(delivered));
    return delivered;
  }, 'exactly one credit on arrival');
  assert.deepEqual(game.domains.units.get(unitId).position, game.domains.buildings.get(hq).position);
  until(() => stock(hq, 'stone') === 21, 'both stones delivered during pause');
  for (let i = 0; i < 80; i++) step();
  assert.equal(stock(quarry, 'stone'), 0);
  assert.equal(hud['#hud-stone'].textContent, '21');
  assert.equal(receipts(quarry).length, 2);
  assert.equal(remaining(), 3);
  assert.equal(deposit().focusId, rockId);
  assert.equal(deposit().remaining, 3);
  assert.equal(worker('QUARRY_WORKER'), miner);

  toggle(quarry, false);
  until(() => mining().phase === 'MINING' && mining().elapsedMs >= 1000, 'resumed work');
  assert.equal(mining().outcropId, rockId);
  const partial = mining();
  toggle(quarry, true);
  await reload('mining');
  for (let i = 0; i < 60; i++) step();
  assert.equal(paused(quarry), true);
  assert.deepEqual(mining(), partial, 'no work lost or accrued during the pause');
  assert.equal(remaining(), 3);
  toggle(quarry, false);
  until(() => remaining() === 2, 'third extraction on the same rock');
  toggle(quarry, true);
  until(() => stock(hq, 'stone') === 22, 'third delivery');

  // Keep the quarry paused while each other workplace runs and ships its first yield.
  const workplaces = [quarry];
  for (const [type, x, y] of [['WOODCUTTER', 4, 3], ['FISHER', 4, 1], ['HUNTER', 3, 3]]) {
    const hut = place(type, x, y);
    workplaces.push(hut);
    const site = WORKPLACES[type];
    const person = worker(site.worker);
    const activity = () => work(person, site.activity);
    until(() => activity()?.phase === site.extracting, type);
    const goods = [site.resource, site.secondaryResource].filter(Boolean);
    const before = goods.map(name => stock(hq, name));
    toggle(hut, true);
    for (let t = 0; t < site.workMs + 2000; t += 100) step();
    assert.equal(receipts(hut).length, 0);
    assert.deepEqual(goods.map(name => stock(hq, name)), before);
    toggle(hut, false);
    until(() => activity().phase === 'RETURNING', type + ' return');
    toggle(hut, true);
    until(() => goods.every((name, i) => stock(hq, name) === before[i] + 1), type + ' delivery');
    assert.equal(receipts(hut).length, 1);
  }

  const house = place('HOUSE_SMALL', 3, 2);
  until(() => owners().populationProjection.count === 7, 'resident arrival');
  assert.equal(game.setProductionPaused(house, true), false);
  const resident = worker('GENERAL_RESIDENT');
  assert.equal(game.setProfession(resident, 'FORESTER'), 'CHANGED');
  const forest = place('FORESTER', 2, 4);
  workplaces.push(forest);
  const trees = () => Object.values(game.world.snapshot().entities).filter(tree => tree.plantedAtHut === forest);
  until(() => work(resident, 'planting')?.phase === 'PLANTING', 'first planting site');
  toggle(forest, true);
  for (let i = 0; i < 50; i++) step();
  assert.equal(trees().length, 0);
  toggle(forest, false);
  until(() => trees().length === 1, 'first sapling');
  toggle(forest, true);
  await reload('all-paused');
  for (const id of workplaces) assert.equal(paused(id), true);
  until(() => trees()[0].state === 'STANDING', 'natural growth during pause');
  assert.equal(trees().length, 1);
  assert.equal(remaining(), 2);
  assert.equal(receipts(quarry).length, 3);
  for (const id of workplaces.slice(1, 4)) assert.equal(receipts(id).length, 1);

  // Pausing preserves the profession, but must not block an explicit reassignment.
  assert.equal(worker('FORESTER'), resident);
  toggle(forest, false);
  until(() => work(resident, 'planting')?.phase === 'PLANTING', 'second planting site');
  toggle(forest, true);
  assert.equal(game.setProfession(resident, 'GENERAL_RESIDENT'), 'CHANGED');
  step();
  assert.equal(worker('GENERAL_RESIDENT'), resident);
  assert.ok(!work(resident, 'planting'));
  assert.ok(!owners().workforceBindings.some(row => row.buildingId === forest));
  assert.equal(paused(forest), true);
  assert.equal(trees().length, 1);
  console.log('Local production controls, pending deliveries, same-rock resume, growth and Continue passed.');
} finally {
  game.runtime.pause();
}
