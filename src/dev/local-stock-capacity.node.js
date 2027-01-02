// Exercise a backlog with real harvested goods, then let the ordinary scheduler
// handle every reservation, pickup, save recovery and HQ credit.
import assert from 'node:assert/strict';
import { hud } from './player-entry-test-dom.js';
import { hitTestWorldCommands } from '../ui/world-selection-context-projection.js';
import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';
import { EXTRACTION_SITES } from '../domain/extraction-sites.js';
import { projectLocalStock } from '../domain/local-stock.js';
import { advanceWoodcutters } from '../runtime/woodcutter-harvest.js';
import { projectWoodcuttingView } from '../ui/woodcutting-view.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const step = () => game.runtime.scheduler.step(100);
const stock = (id, name) => owners().buildingStocks.find(row => row.buildingId === id
  && owners().resourceState.getDefinition(row.resourceTypeId).technicalName === name)?.quantity ?? 0;

function until(test, label, tick = step) {
  for (let i = 0; i < 500; i++) {
    if (test()) return;
    tick();
  }
  assert.fail('Timed out waiting for ' + label);
}

// Advance only production to model a busy carrier without fabricating any
// resources or moving transport jobs. The natural renewal clocks run as usual.
function produce() {
  game.installActiveRuntimeComposition(advanceWoodcutters(game.getActiveRuntimeComposition(), 500));
}

async function reload(label) {
  game.runtime.pause();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?local-stock=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
}

async function checkSite(type, x, y) {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const site = EXTRACTION_SITES[type];
  const worker = owners().workforceProfiles.find(row => row.specialization === site.worker).personId;
  const work = () => game.domains.units.get(worker)[site.activity];
  const result = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: type, targetCellId: game.map.cellIdAt(x, y) }),
    deactivate() {},
  } }).confirm();
  assert.equal(result.status, 'COMMITTED', type);
  const hut = result.commitResult.buildingId;
  if (type === 'WOODCUTTER') {
    // At least one mature tree must still be in reach after the sixth log.
    const areas = new BuildingWorkAreaAuthority({ domains: game.domains, map: game.map.dimensions() });
    assert.equal(areas.commit(hut, { shape: 'circle', cx: 5, cy: 3, radius: 3 }).status, 'COMMITTED');
  }
  const receipts = () => owners().productionEffectReceipts.filter(row => row.buildingId === hut).length;
  const view = () => projectWoodcuttingView(owners()).huts.get(hut);
  const goods = [site.resource, site.secondaryResource].filter(Boolean);
  const local = () => projectLocalStock(owners(), hut, site);
  function checkLocal(counts) {
    const display = view();
    const actual = local();
    assert.equal(actual.capacity, 6);
    assert.deepEqual(goods.map(name => actual.goods[name].stored), counts);
    assert.equal(actual.full, counts.some(n => n >= 6));
    assert.deepEqual(display.localStock, actual);
    const { commands } = game.renderCurrentWorld();
    const markers = commands.filter(command => command.role === 'stockpile' && command.sourceId === hut);
    assert.deepEqual(markers.map(marker => marker.amount), counts.filter(Boolean));
    for (const marker of markers) {
      assert.equal(marker.full, marker.amount >= 6);
      assert.deepEqual(hitTestWorldCommands(commands, marker), { kind: 'building', id: hut });
    }
    assert.equal(display.stored, counts[0]);
    if (site.secondaryResource) assert.equal(display.peltStored, counts[1]);
  }
  const central = () => goods.map(name => stock(hq, name));
  until(() => work()?.phase === site.extracting, type);
  const before = central();
  if (type === 'FISHER') {
    // Older games can have more than six stored fish and a fisher returning
    // with another one. Supply this isolated stock fixture only to worker steps.
    until(() => receipts() === 5 && work().phase === 'RETURNING', 'sixth catch', produce);
    const original = game.getActiveRuntimeComposition();
    const pond = work().pondId;
    for (const quantity of [7, 6]) {
      const buildingStocks = original.authoritative.buildingStocks.map(row =>
        row.buildingId === hut ? { ...row, quantity } : row);
      game.installActiveRuntimeComposition({ ...original, authoritative: { ...original.authoritative, buildingStocks } });
      for (let t = 0; t < 10; t++) produce();
      assert.equal(work().phase, 'RETURNING');
      assert.equal(work().pondId, pond);
      assert.equal(game.world.get(pond).caughtBy, worker);
      assert.equal(receipts(), 5);
      checkLocal([quantity]);
    }
    game.installActiveRuntimeComposition(original);
  }
  until(() => receipts() === 6, 'six yields from ' + type, produce);
  const idle = work();
  assert.equal(idle.phase, 'IDLE');
  for (let i = 0; i < 100; i++) {
    produce();
    assert.deepEqual(work(), idle, type + ' must not start another extraction while full');
  }
  assert.equal(receipts(), 6);
  checkLocal(goods.map(() => 6));
  assert.deepEqual(central(), before);
  step();
  const execution = () => owners().transportExecutions[0];
  const first = execution().jobId;
  assert.equal(execution().state, 'TO_PICKUP');
  if (type === 'FISHER') await reload('full');
  assert.equal(execution().jobId, first);
  checkLocal(goods.map(() => 6));
  assert.equal(local().goods[site.resource].collecting, true);
  assert.equal(local().goods[site.resource].inTransit, 0);
  const manualPause = type === 'WOODCUTTER';
  if (manualPause) assert.equal(game.setProductionPaused(hut, true), true);
  assert.deepEqual(work(), idle);

  // The hunter must wait for one slot in BOTH output groups. Each trip frees
  // its own slot at pickup, before the stock ledger settles at the town hall.
  const delivered = new Set();
  for (const [index, name] of goods.entries()) {
    until(() => {
      if (['PICKED_UP', 'TO_DROPOFF'].includes(execution().state)) return true;
      assert.deepEqual(work(), idle);
      return false;
    }, 'pickup of ' + name);
    const { jobId } = execution();
    const job = game.domains.jobs.get(jobId);
    assert.equal(owners().resourceState.getDefinition(job.definitionId).technicalName, name);
    checkLocal(goods.map((_, n) => n <= index ? 5 : 6));
    assert.equal(local().goods[name].inTransit, 1);
    assert.deepEqual(central(), before.map((n, k) => n + Number(k < index)));
    assert.equal(stock(hut, name), 6, 'reserved cargo remains in the source ledger until arrival');
    if (index + 1 === goods.length) {
      if (manualPause) {
        step();
        assert.deepEqual(work(), idle, 'a pickup must not cancel a manual pause');
        assert.equal(game.setProductionPaused(hut, false), true);
      }
      until(() => work().phase !== 'IDLE', 'restart at ' + type);
      assert.equal(execution()?.jobId, jobId);
      assert.equal(stock(hq, name), before[index], 'restart precedes HQ delivery');
      if (type === 'QUARRY') assert.equal(work().outcropId, idle.lastOutcropId);
      if (type === 'FISHER') {
        await reload('pickup');
        checkLocal([5]);
        assert.equal(local().goods.fish.inTransit, 1);
      }
      assert.equal(game.setProductionPaused(hut, true), true);
    } else assert.deepEqual(work(), idle, 'no hunt while the pelt rack is still full');

    until(() => {
      const arrived = game.domains.jobs.get(jobId).status === 'RELEASED';
      assert.equal(stock(hq, name), before[index] + Number(arrived));
      assert.equal(hud['#hud-' + name].textContent, String(stock(hq, name)));
      if (index + 1 < goods.length) assert.deepEqual(work(), idle);
      return arrived;
    }, 'single arrival of ' + name);
    delivered.add(jobId);
  }
  assert.equal(delivered.size, goods.length);
  checkLocal(goods.map(() => 5));
  assert.deepEqual(central(), before.map(n => n + 1));
  assert.equal(receipts(), 6);
  game.runtime.pause();
}

try {
  await checkSite('FISHER', 6, 5);
  await checkSite('QUARRY', 6, 1);
  await checkSite('WOODCUTTER', 4, 3);
  await checkSite('HUNTER', 3, 3);
  console.log('Six-slot output limits, pickup, recovery, HQ settlement and paired hunting output passed.');
} finally {
  game.runtime.pause();
}
