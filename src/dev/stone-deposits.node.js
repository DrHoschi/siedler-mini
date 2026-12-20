// Watch a new quarry exhaust one rock and select another in its default work area.
import assert from 'node:assert/strict';
import { hud } from './player-entry-test-dom.js';
import { projectWoodcuttingView } from '../ui/woodcutting-view.js';
import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const outcrops = () => Object.values(game.world.snapshot().entities).filter(row => row.kind === 'outcrop');
const tick = () => game.runtime.scheduler.step(100);

async function reload(label) {
  game.runtime.pause();
  const before = outcrops();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?stone-deposits=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
  assert.deepEqual(outcrops(), before, 'Continue must preserve every deposit, including exhausted rocks');
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const minerId = owners().workforceProfiles.find(row => row.specialization === 'QUARRY_WORKER').personId;
  const mining = () => game.domains.units.get(minerId).quarrying;
  const placement = createPlayerPlacementConfirmCancelInteraction({ runtime: game, placementController: {
    getState: () => ({ status: 'ACTIVE', definitionId: 'QUARRY', targetCellId: game.map.cellIdAt(6, 1) }),
    deactivate() {},
  } }).confirm();
  assert.equal(placement.status, 'COMMITTED');
  const quarry = placement.commitResult.buildingId;
  const display = () => projectWoodcuttingView(owners()).huts.get(quarry).stoneDeposit;
  for (let i = 0; i < 500 && mining()?.phase !== 'MINING'; i++) tick();
  assert.equal(mining()?.phase, 'MINING');
  const first = mining().outcropId;
  assert.deepEqual(game.world.get(first).position, { x: 6.5, y: 0.5 });
  const second = outcrops().find(row => row.position.x === 7.5 && row.position.y === 1.5).id;
  assert.ok(outcrops().every(rock => rock.stoneStock === 5));
  const stone = owners().resourceState.definitionIds().find(id => owners().resourceState.getDefinition(id).technicalName === 'stone');
  const stock = id => owners().buildingStocks.find(row => row.buildingId === id && row.resourceTypeId === stone)?.quantity ?? 0;
  const receipts = () => owners().productionEffectReceipts.filter(row => row.buildingId === quarry);
  const shipment = () => owners().transportExecutions.find(row => {
    const job = game.domains.jobs.get(row.jobId);
    return row.state === 'TO_DROPOFF' && job.definitionId === stone && job.sourceLocation.refId === quarry && job.targetId === hq;
  });
  const deliveries = new Set();
  function checkBalance() {
    // The construction site used one of the twenty starting stones.
    assert.equal(stock(hq), 19 + deliveries.size);
    assert.equal(hud['#hud-stone'].textContent, String(stock(hq)));
    // The quarry's authoritative stock still includes reserved cargo until drop-off.
    assert.equal(stock(quarry), receipts().length - deliveries.size);
    const extracted = receipts().length + Number(mining().phase === 'RETURNING');
    assert.equal(game.world.get(first).stoneStock, Math.max(0, 5 - extracted));
    assert.equal(game.world.get(second).stoneStock, 5 - Math.max(0, extracted - 5));
  }
  function step() {
    const load = shipment();
    tick();
    if (load && game.domains.jobs.get(load.jobId).status === 'RELEASED') {
      assert.equal(game.domains.jobs.get(load.jobId).amount, 1);
      assert.deepEqual(game.domains.units.get(load.unitId).position, game.domains.buildings.get(hq).position);
      assert.ok(!deliveries.has(load.jobId), 'a load can only be delivered once');
      deliveries.add(load.jobId);
    }
    checkBalance();
  }
  function until(predicate, description) {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return;
      step();
    }
    assert.fail('Timed out waiting for ' + description);
  }

  const sprite = () => game.renderCurrentWorld().commands.find(command =>
    command.role === 'outcrop' && command.sourceId === first);
  let previous = sprite();
  checkBalance();
  for (let n = 1; n <= 6; n++) {
    until(() => mining().phase === 'MINING', 'mining cycle ' + n);
    const target = n <= 5 ? first : second;
    assert.equal(mining().outcropId, target);
    assert.equal(game.world.get(target).state, 'AVAILABLE');
    if (n === 3) {
      until(() => mining().elapsedMs >= 1500, 'partial progress');
      const partial = mining();
      await reload('mining');
      assert.deepEqual(mining(), partial);
    }
    until(() => mining().phase === 'RETURNING', 'return with stone ' + n);
    const deposit = display();
    assert.equal(deposit.focusId, target);
    assert.equal(deposit.remaining, n <= 5 ? 5 - n : 4);
    assert.equal(deposit.total, 20 - n);
    assert.equal(receipts().length, n - 1, 'a returning worker has not deposited the stone yet');
    assert.equal(game.world.get(target).state, n === 5 ? 'EXHAUSTED' : 'MINED');
    if (n <= 5) {
      const current = sprite();
      assert.ok(current.radius < previous.radius, 'the first rock must shrink after stone ' + n);
      assert.equal(current.sprite, n === 5 ? 'rubble' : 'rock');
      assert.ok(Math.abs(current.y + current.radius - previous.y - previous.radius) < 1e-6, 'rock base stays fixed');
      previous = current;
    }
    if (n === 5) {
      await reload('last-stone');
      assert.equal(mining().outcropId, first);
      assert.equal(mining().phase, 'RETURNING');
    }
    until(() => receipts().length === n, 'stone deposited at quarry');
    assert.deepEqual(display(), deposit);
    assert.deepEqual(game.domains.units.get(minerId).position, game.domains.buildings.get(quarry).position);
    assert.equal(game.world.get(target).state, n === 5 ? 'EXHAUSTED' : 'AVAILABLE');
    assert.equal(new Set(receipts().map(row => row.settlementId)).size, n);
    if (n === 1) {
      until(shipment, 'carrier returning with first stone');
      const { jobId } = shipment();
      await reload('carrier');
      assert.equal(shipment()?.jobId, jobId);
      checkBalance();
    }
  }

  // With the only remaining work area centered on the spent rock, mining must stop.
  const area = new BuildingWorkAreaAuthority({ domains: game.domains, map: game.map.dimensions() });
  assert.equal(area.commit(quarry, { shape: 'circle', cx: 6.5, cy: 0.5, radius: 0.5 }).status, 'COMMITTED');
  until(() => deliveries.size === 6, 'all six deliveries');
  await reload('exhausted');
  for (let i = 0; i < 80; i++) {
    step();
    assert.equal(mining().phase, 'IDLE');
  }
  assert.equal(stock(quarry), 0);
  assert.equal(display().total, 0);
  assert.equal(display().focusId, undefined);
  assert.equal(stock(hq), 25);
  assert.ok(outcrops().filter(row => ![first, second].includes(row.id)).every(row => row.stoneStock === 5));
  console.log('Five mining stages, automatic retargeting, separate carrier arrivals and Continue passed.');
} finally {
  game.runtime.pause();
}
