// One mature deer produces two goods together, with separate physical deliveries.
import assert from 'node:assert/strict';
import { projectWoodcuttingView } from '../ui/woodcutting-view.js';
import { hud } from './player-entry-test-dom.js';
import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const step = () => game.runtime.scheduler.step(100);

async function reload(label) {
  game.runtime.pause();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?hunting-fur=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const founder = role => owners().workforceProfiles.find(p => p.specialization === role).personId;
  const hunter = founder('HUNTER'), carrier = founder('CARRIER');
  const hunting = () => game.domains.units.get(hunter).hunting;
  const placement = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: 'HUNTER', targetCellId: game.map.cellIdAt(3, 3) }),
    deactivate() {},
  } }).confirm();
  assert.equal(placement.status, 'COMMITTED');
  const hut = placement.commitResult.buildingId;
  const area = new BuildingWorkAreaAuthority({ domains: game.domains, map: game.map.dimensions() });
  assert.equal(area.commit(hut, { shape: 'circle', cx: 3.5, cy: 1.5, radius: 0.5 }).status, 'COMMITTED');
  for (let i = 0; i < 500 && hunting()?.phase !== 'HUNTING'; i++) step();
  assert.equal(hunting()?.phase, 'HUNTING');
  const { deerId } = hunting();
  assert.equal(game.world.get(deerId).state, 'ALIVE');
  assert.deepEqual(game.world.get(deerId).position, { x: 3.5, y: 1.5 });

  const goods = ['meat', 'pelt'];
  const ids = goods.map(name => owners().resourceState.definitionIds().find(id =>
    owners().resourceState.getDefinition(id).technicalName === name));
  assert.ok(ids.every(Boolean), 'both hunting resources must be defined');
  const stocks = building => ids.map(id => owners().buildingStocks.find(row =>
    row.resourceTypeId === id && row.buildingId === building)?.quantity ?? 0);
  const receipts = () => owners().productionEffectReceipts.filter(row => row.buildingId === hut);
  const delivered = [0, 0];
  function checkTownHall() {
    assert.deepEqual(stocks(hq), delivered);
    assert.deepEqual(goods.map(name => hud['#hud-' + name].textContent), delivered.map(String));
  }
  function checkLodge(cargoIndex = -1) {
    const view = projectWoodcuttingView(owners());
    const rows = view.huts.get(hut).huntingGoods;
    const piles = game.renderCurrentWorld().commands.filter(row => row.role === 'stockpile' && row.sourceId === hut);
    for (const [index, name] of goods.entries()) {
      const row = rows[name];
      const carried = Number(index === cargoIndex);
      assert.equal(row.delivered, delivered[index]);
      assert.equal(row.inTransit, carried);
      assert.equal(row.stored, 1 - delivered[index] - carried);
      assert.equal(piles.filter(p => p.sprite === name).length, row.stored);
    }
    if (cargoIndex !== -1) assert.equal(view.persons.get(carrier).carrying, goods[cargoIndex]);
  }
  function waitFor(predicate, message) {
    for (let i = 0; i < 200; i++) {
      checkTownHall();
      if (predicate()) return;
      step();
    }
    assert.fail('Timed out waiting for ' + message);
  }

  waitFor(() => hunting().phase === 'RETURNING', 'hunter returning with the deer');
  assert.equal(game.world.get(deerId).state, 'HARVESTED');
  assert.deepEqual(stocks(hut), [0, 0]);
  assert.equal(receipts().length, 0);
  await reload('hunter');
  assert.equal(hunting().phase, 'RETURNING');
  const returning = game.renderCurrentWorld().commands.find(c => c.role === 'person' && c.sourceId === hunter);
  assert.equal(returning.carrying, 'meat');
  assert.equal(returning.carryingPelt, true);
  waitFor(() => {
    if (receipts().length) return true;
    assert.deepEqual(stocks(hut), [0, 0], 'no goods before the hunter returns to the lodge');
    return false;
  }, 'both goods at the lodge');
  assert.deepEqual(game.domains.units.get(hunter).position, game.domains.buildings.get(hut).position);
  assert.deepEqual(stocks(hut), [1, 1]);
  checkLodge();
  assert.equal(receipts().length, 1);
  assert.equal(receipts()[0].settlementId, 'hunt-deer:' + deerId);
  assert.deepEqual(receipts()[0].outputs, ids.slice().sort().map(resourceTypeId => ({ resourceTypeId, amount: 1 })));

  // Accept either delivery order. The first arrival must leave the other counter at zero.
  const shipment = () => owners().transportExecutions.find(row =>
    row.state === 'TO_DROPOFF' && ids.includes(game.domains.jobs.get(row.jobId).definitionId));
  for (let trip = 0; trip < 2; trip++) {
    waitFor(shipment, 'carrier heading to the town hall');
    const { jobId, unitId } = shipment();
    const job = game.domains.jobs.get(jobId);
    const index = ids.indexOf(job.definitionId);
    assert.equal(unitId, carrier);
    assert.equal(job.sourceLocation.refId, hut);
    assert.equal(job.targetId, hq);
    assert.equal(job.amount, 1);
    assert.equal(delivered[index], 0, 'each good may be delivered only once');
    await reload('carrier-' + trip);
    assert.equal(shipment()?.jobId, jobId);
    checkLodge(index);
    for (let i = 0; i < 200 && game.domains.jobs.get(jobId).status !== 'RELEASED'; i++) {
      assert.notDeepEqual(game.domains.units.get(unitId).position, game.domains.buildings.get(hq).position);
      checkTownHall();
      step();
    }
    assert.equal(game.domains.jobs.get(jobId).status, 'RELEASED');
    assert.deepEqual(game.domains.units.get(unitId).position, game.domains.buildings.get(hq).position);
    delivered[index]++;
    checkTownHall();
    await reload('arrival-' + trip);
    checkTownHall();
    assert.deepEqual(stocks(hut), delivered.map(count => 1 - count));
    checkLodge();
  }

  for (let i = 0; i < 100; i++) {
    step();
    checkTownHall();
  }
  assert.deepEqual(stocks(hq), [1, 1]);
  assert.deepEqual(stocks(hut), [0, 0]);
  assert.equal(receipts().length, 1);
  console.log('One deer, separate meat and pelt deliveries, HUD and Continue passed.');
} finally {
  game.runtime.pause();
}
