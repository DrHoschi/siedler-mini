// Follow a single shore through depletion, a renewed catch and a full recovery.
import assert from 'node:assert/strict';
import { WorldStore } from '../world/world-store.js';
import { MapStructure } from '../world/map-structure.js';
import { initializeFishStocks, advanceFishStocks } from '../runtime/fish-stocks.js';
import { hud } from './player-entry-test-dom.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

// Independent ponds without workers, including a catch from before finite stocks.
{
  const world = new WorldStore();
  const map = new MapStructure(world, { width: 3, height: 1 });
  const a = world.create('pond', { position: { x: 0.5, y: 0.5 }, state: 'CAUGHT', catches: 32 });
  const b = world.create('pond', { position: { x: 1.5, y: 0.5 }, state: 'AVAILABLE', catches: 12 });
  const c = world.create('pond', { position: { x: 2.5, y: 0.5 }, state: 'EMPTY', catches: 7, fishStock: 0, nextFishAtMs: 3000 });
  const stocks = () => [a, b, c].map(p => world.get(p.id).fishStock);
  initializeFishStocks({ world, map });
  assert.deepEqual(stocks(), [3, 4, 0]);
  advanceFishStocks({ world, map }, 2999);
  assert.deepEqual(stocks(), [3, 4, 0]);
  advanceFishStocks({ world, map }, 1);
  assert.deepEqual(stocks(), [3, 4, 1]);
  assert.equal(world.get(c.id).state, 'AVAILABLE');
  advanceFishStocks({ world, map }, 9000);
  assert.deepEqual(stocks(), [4, 4, 1]);
  assert.equal(world.get(a.id).state, 'CAUGHT', 'renewal cannot release a pending catch');
  assert.equal(world.get(a.id).catches, 32);
  advanceFishStocks({ world, map }, 50000);
  assert.deepEqual(stocks(), [4, 4, 4]);
  assert.ok([a, b, c].every(p => world.get(p.id).nextFishAtMs === undefined));
}

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const ponds = () => Object.values(game.world.snapshot().entities).filter(entity => entity.kind === 'pond');

async function reload(label) {
  game.runtime.pause();
  const before = ponds();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?fish-stocks=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
  assert.deepEqual(ponds(), before, 'Continue must preserve pond stocks and pending catches');
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const fisherId = owners().workforceProfiles.find(row => row.specialization === 'FISHER').personId;
  const fishing = () => game.domains.units.get(fisherId).fishing;
  const placement = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: 'FISHER', targetCellId: game.map.cellIdAt(4, 1) }),
    deactivate() {},
  } }).confirm();
  assert.equal(placement.status, 'COMMITTED');
  const hut = placement.commitResult.buildingId;
  for (let i = 0; i < 500 && fishing()?.phase !== 'FISHING'; i++) game.runtime.scheduler.step(100);
  assert.equal(fishing()?.phase, 'FISHING');
  const { pondId } = fishing();
  const pond = () => game.world.get(pondId);
  assert.deepEqual(pond().position, { x: 4.5, y: 0.5 });
  assert.equal(pond().fishStock, 4, 'casting does not yet remove a fish');
  const fish = owners().resourceState.definitionIds().find(id => owners().resourceState.getDefinition(id).technicalName === 'fish');
  assert.ok(fish);
  const stock = id => owners().buildingStocks.find(row => row.buildingId === id && row.resourceTypeId === fish)?.quantity ?? 0;
  const shipment = () => owners().transportExecutions.find(row => row.state === 'TO_DROPOFF'
    && game.domains.jobs.get(row.jobId).definitionId === fish);

  // Count game time below capacity, independently of any saved regeneration timer.
  let catches = 0, elapsedMs = 0, expected = 4, nextRenewal = null;
  function step() {
    const previous = fishing()?.phase;
    const inTransit = shipment();
    const stored = stock(hq);
    if (pond().fishStock < 4) elapsedMs += 100;
    game.runtime.scheduler.step(100);
    if (previous === 'FISHING' && fishing()?.phase === 'RETURNING') catches++;
    const renewed = Math.floor(elapsedMs / 12000);
    assert.equal(pond().fishStock, 4 + renewed - catches, 'exact stock at ' + elapsedMs + ' ms');
    assert.ok(pond().fishStock >= 0 && pond().fishStock <= 4);
    const delivered = Object.values(game.domains.jobs.snapshot().items).filter(job =>
      job.definitionId === fish && job.targetId === hq && job.sourceLocation.refId === hut && job.status === 'RELEASED');
    assert.equal(stock(hq), delivered.length, 'only a completed carrier delivery credits the town hall');
    assert.equal(hud['#hud-fish'].textContent, String(delivered.length));
    assert.ok(delivered.length <= catches);
    if (stock(hq) !== stored) {
      assert.equal(stock(hq), stored + 1);
      assert.ok(inTransit && delivered.some(job => job.id === inTransit.jobId));
      assert.deepEqual(game.domains.units.get(inTransit.unitId).position, game.domains.buildings.get(hq).position);
    }
  }
  function until(predicate, description) {
    for (let i = 0; i < 500; i++) {
      if (predicate()) return;
      step();
    }
    assert.fail('Timed out waiting for ' + description);
  }

  until(() => catches === 1, 'first catch');
  assert.equal(pond().fishStock, 3);
  assert.equal(stock(hut), 0);
  await reload('return');
  assert.equal(fishing().phase, 'RETURNING');
  until(() => stock(hut) === 1, 'fish deposited at hut');
  until(shipment, 'carrier heading for town hall');
  const { jobId } = shipment();
  assert.equal(game.domains.jobs.get(jobId).amount, 1);
  assert.equal(stock(hq), 0);
  await reload('carrier');
  assert.equal(shipment().jobId, jobId);
  assert.equal(stock(hq), 0);
  until(() => game.domains.jobs.get(jobId).status === 'RELEASED', 'carrier arrival');
  assert.equal(stock(hq), 1);

  until(() => pond().fishStock === 0 && fishing().phase === 'IDLE', 'fisher waiting at empty pond');
  const atDepletion = catches;
  const renewalAt = (Math.floor(elapsedMs / 12000) + 1) * 12000;
  function waitAtEmptyPond(deadline) {
    while (elapsedMs < deadline) {
      assert.equal(fishing().phase, 'IDLE');
      assert.equal(pond().fishStock, 0);
      assert.equal(catches, atDepletion);
      step();
    }
  }
  waitAtEmptyPond((elapsedMs + renewalAt) / 2);
  await reload('empty');
  waitAtEmptyPond(renewalAt);
  assert.equal(pond().fishStock, 1);
  until(() => fishing().phase === 'FISHING', 'automatic restart at the replenished pond');
  assert.equal(fishing().pondId, pondId);
  until(() => catches === atDepletion + 1, 'catch of the regenerated fish');
  assert.equal(pond().fishStock, 0);
  until(() => stock(hq) === catches, 'delivery of the regenerated fish');
  await reload('delivered');
  assert.equal(stock(hq), atDepletion + 1);

  // Pausing just this hut must allow the water to recover while the game runs.
  assert.equal(game.runtime.state, 'RUNNING');
  assert.equal(game.setFishingPaused(hut, true), true);
  assert.equal(game.domains.buildings.get(hut).fishingPaused, true);
  await reload('paused-hut');
  assert.equal(game.runtime.state, 'RUNNING');
  assert.equal(game.domains.buildings.get(hut).fishingPaused, true);
  for (let i = 0; i < 600; i++) {
    step();
    assert.equal(catches, atDepletion + 1);
    assert.equal(stock(hq), atDepletion + 1);
  }
  assert.equal(pond().fishStock, 4, 'no more than four fish even after an extra renewal interval');
  assert.equal(game.setFishingPaused(hut, false), true);
  until(() => catches === atDepletion + 2, 'first catch after resuming the hut');
  assert.equal(pond().fishStock, 3);
  assert.equal(pond().nextFishAtMs - game.map.map().metadata.fishTimeMs, 12000, 'a full pond never banks renewal time');
  until(() => stock(hq) === catches, 'delivery after resuming the hut');
  assert.equal(owners().productionEffectReceipts.filter(row => row.buildingId === hut).length, catches);
  assert.ok(ponds().filter(row => row.id !== pondId).every(row => row.fishStock === 4));
  console.log('Fish depletion, timed renewal, automatic restart, local pause, Continue and carrier deliveries passed.');
} finally {
  game.runtime.pause();
}
