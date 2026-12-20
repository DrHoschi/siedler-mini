// Follow the same hunting ground through two generations in the actual player runtime.
import assert from 'node:assert/strict';
import { WorldStore } from '../world/world-store.js';
import { MapStructure } from '../world/map-structure.js';
import { CoreDomainStores } from '../domain/core-domain-stores.js';
import { advanceWildlife } from '../runtime/wildlife.js';
import { projectWoodcuttingView } from '../ui/woodcutting-view.js';
import { hud } from './player-entry-test-dom.js';
import { hitTestWorldCommands } from '../ui/world-selection-context-projection.js';
import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

// A depleted old map, with a house over the old clearing and no free ground yet.
{
  const world = new WorldStore();
  const map = new MapStructure(world, { width: 3, height: 1 });
  const owners = { world, map, domains: new CoreDomainStores(), productionSettlementIds: [] };
  const buildings = [{ position: { x: 0, y: 0 } }];
  const harvested = world.create('deer', { position: { x: 0.5, y: 0.5 }, state: 'HARVESTED' });
  const pond = world.create('pond', { position: { x: 1.5, y: 0.5 } });
  const tree = world.create('tree', { position: { x: 2.5, y: 0.5 }, state: 'SAPLING' });
  advanceWildlife(owners, buildings, 30000);
  assert.deepEqual(world.get(harvested.id), harvested, 'no renewal before meat deposit');
  owners.productionSettlementIds.push('hunt-deer:' + harvested.id);
  advanceWildlife(owners, buildings, 12000);
  assert.ok(world.has(harvested.id), 'never spawn on a building, pond or sapling');
  world.remove(tree.id);
  advanceWildlife(owners, buildings, 1000);
  assert.ok(!world.has(harvested.id));
  const herd = () => Object.values(world.snapshot().entities).filter(entity => entity.kind === 'deer');
  assert.equal(herd().length, 1);
  assert.deepEqual(herd()[0].position, { x: 2.5, y: 0.5 });
  assert.equal(herd()[0].state, 'FAWN');
  assert.deepEqual(world.get(pond.id), pond);
  advanceWildlife(owners, buildings, 20000);
  advanceWildlife(owners, buildings, 60000);
  assert.equal(herd().length, 1, 'a herd at capacity must stop growing');
  assert.equal(herd()[0].state, 'ALIVE');
}

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const step = () => game.runtime.scheduler.step(100);
const deer = () => Object.values(game.world.snapshot().entities).filter(row => row.kind === 'deer');

function until(predicate, description) {
  for (let i = 0; i < 500; i++) {
    if (predicate()) return;
    step();
  }
  assert.fail('Timed out waiting for ' + description);
}

function place(definitionId, x, y) {
  const targetCellId = game.map.cellIdAt(x, y);
  return createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId, targetCellId }),
    deactivate() {},
  } }).confirm();
}

async function reload(label) {
  game.runtime.pause();
  const before = deer();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?wildlife=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
  assert.deepEqual(deer(), before, 'Continue must preserve all animal IDs and clocks');
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const hunterId = owners().workforceProfiles.find(row => row.specialization === 'HUNTER').personId;
  const hunting = () => game.domains.units.get(hunterId).hunting;
  const hut = place('HUNTER', 3, 3).commitResult.buildingId;
  const area = new BuildingWorkAreaAuthority({ domains: game.domains, map: game.map.dimensions() });
  assert.equal(area.commit(hut, { shape: 'circle', cx: 3.5, cy: 1.5, radius: 0.5 }).status, 'COMMITTED');
  until(() => hunting()?.phase === 'TO_GAME', 'lodge opens');
  // The carrier can still be parked here after delivering the last construction material.
  const scene = game.renderCurrentWorld();
  const lodge = scene.commands.find(row => row.role === 'building' && row.sourceId === hut);
  const center = { x: lodge.x + lodge.width / 2, y: lodge.y + lodge.height / 2 };
  assert.deepEqual(hitTestWorldCommands(scene.commands, center), { kind: 'building', id: hut });
  until(() => hunting()?.phase === 'HUNTING', 'first hunt');
  const original = game.world.get(hunting().deerId);
  assert.deepEqual(original.position, { x: 3.5, y: 1.5 });
  assert.equal(original.state, 'ALIVE');
  const initialIds = deer().map(row => row.id);
  assert.equal(initialIds.length, 5);
  const meat = owners().resourceState.definitionIds().find(id => owners().resourceState.getDefinition(id).technicalName === 'meat');
  const stock = id => owners().buildingStocks.find(row => row.buildingId === id && row.resourceTypeId === meat)?.quantity ?? 0;
  assert.ok(meat);
  until(() => stock(hut) === 1, 'first meat at the lodge');
  assert.equal(stock(hq), 0);

  // Reload halfway through the vacancy. A restart of the wait would delay the birth.
  const newborn = () => deer().find(row => !initialIds.includes(row.id));
  let vacancyMs = 0;
  while (!newborn() && vacancyMs < 12200) {
    assert.equal(game.world.get(original.id).state, 'HARVESTED');
    if (vacancyMs === 6100) await reload('vacancy');
    step();
    vacancyMs += 100;
  }
  const fawn = newborn();
  assert.ok(fawn && Math.abs(vacancyMs - 12000) <= 100, 'an empty habitat recovers in 12 game seconds');
  assert.deepEqual(fawn.position, original.position);
  assert.equal(stock(hq), 1);
  const sprite = () => game.renderCurrentWorld().commands.find(row => row.role === 'wildlife' && row.sourceId === fawn.id);
  const sizes = [];
  const counts = () => projectWoodcuttingView(owners()).huts.get(hut).wildlife;
  for (let ageMs = 0; ageMs < 20000; ageMs += 100) {
    const animal = game.world.get(fawn.id);
    assert.equal(animal.state, ageMs < 10000 ? 'FAWN' : 'YOUNG');
    assert.equal(deer().length, initialIds.length, 'only one animal per habitat');
    assert.equal(hunting().deerId, null, 'neither juvenile stage is a valid target');
    assert.equal(stock(hut), 0);
    assert.equal(stock(hq), 1);
    if (ageMs === 0 || ageMs === 10000) {
      assert.equal(sprite().sprite, ageMs === 0 ? 'fawn' : 'youngDeer');
      sizes.push(sprite().radius);
      const info = counts();
      assert.equal(info.focusId, fawn.id);
      assert.equal(info.fraction, 0);
      assert.deepEqual([info.fawns, info.young, info.adults], ageMs === 0 ? [1, 0, 0] : [0, 1, 0]);
      assert.equal(place('HOUSE_SMALL', 3, 1).status, 'REJECTED', 'young wildlife occupies its cell');
    }
    if (ageMs === 4600 || ageMs === 15900) await reload('growth-' + ageMs);
    step();
  }
  assert.equal(game.world.get(fawn.id).state, 'ALIVE');
  assert.equal(sprite().sprite, 'deer');
  assert.equal(counts().adults, 1);
  assert.equal(counts().fraction, null);
  assert.ok(sizes[0] < sizes[1] && sizes[1] < sprite().radius);
  until(() => hunting()?.phase === 'HUNTING', 'hunt of the now mature replacement');
  assert.equal(hunting().deerId, fawn.id);
  until(() => hunting()?.phase === 'RETURNING', 'hunter returning with the second deer');
  assert.equal(game.world.get(fawn.id).state, 'HARVESTED');
  assert.equal(stock(hut), 0);
  await reload('hunter');
  until(() => stock(hut) === 1, 'second meat at lodge');
  assert.equal(stock(hq), 1);
  const shipment = () => owners().transportExecutions.find(row => row.state === 'TO_DROPOFF'
    && game.domains.jobs.get(row.jobId).definitionId === meat && game.domains.jobs.get(row.jobId).targetId === hq);
  until(shipment, 'second meat picked up');
  const { jobId } = shipment();
  assert.equal(game.domains.jobs.get(jobId).sourceLocation.refId, hut);
  assert.equal(game.domains.jobs.get(jobId).amount, 1);
  assert.equal(stock(hq), 1);
  await reload('carrier');
  assert.equal(shipment().jobId, jobId);
  until(() => {
    const delivered = game.domains.jobs.get(jobId).status === 'RELEASED';
    assert.equal(stock(hq), delivered ? 2 : 1);
    assert.equal(hud['#hud-meat'].textContent, delivered ? '2' : '1');
    return delivered;
  }, 'exactly one meat credited at carrier arrival');
  await reload('delivered');
  until(() => deer().some(row => row.state === 'FAWN' && row.id !== fawn.id), 'the next generation after Continue');
  assert.equal(deer().length, initialIds.length);
  assert.equal(stock(hq), 2);
  assert.equal(owners().productionEffectReceipts.filter(row => row.buildingId === hut).length, 2);
  console.log('Wildlife renewal, protected growth, Continue and two meat deliveries passed.');
} finally {
  game.runtime.pause();
}
