// Play through a single planting cell twice with the actual browser entry and simulation clock.
import assert from 'node:assert/strict';
import { hud } from './player-entry-test-dom.js';
import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';
import { createPlayerPlacementConfirmCancelInteraction } from '../ui/player-placement-confirm-cancel-interaction.js';
import '../main.js';
import '../ui/runtime-hud-projection.js';

let game = window.CleanRuntime;
const owners = () => game.getActiveRuntimeComposition().authoritative;
const step = () => game.runtime.scheduler.step(100);
const stock = (id, name) => owners().buildingStocks.find(row => row.buildingId === id
  && owners().resourceState.getDefinition(row.resourceTypeId).technicalName === name)?.quantity ?? 0;
const progress = id => owners().constructionProgress.find(row => row.buildingId === id)?.state;

function until(test, description) {
  for (let i = 0; i < 500; i++) {
    if (test()) return;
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

function setArea(id, cx, cy) {
  const authority = new BuildingWorkAreaAuthority({ domains: game.domains, map: game.map.dimensions() });
  const result = authority.commit(id, { shape: 'circle', cx, cy, radius: 0.5 });
  assert.equal(result.status, 'COMMITTED');
}

async function reload(label) {
  game.runtime.pause();
  assert.equal((await game.saveToBrowserStorage()).status, 'SAVED');
  await import('../main.js?forester=' + label);
  game = window.CleanRuntime;
  const result = game.continueFromBrowserStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result.restored?.validation?.errors) ?? result.reason);
  game.runtime.scheduler.pause();
}

try {
  assert.equal(game.im21fNewGameLifecycle.startFresh().status, 'STARTED');
  game.runtime.scheduler.pause();
  const [hq] = game.domains.buildings.ids();
  const founders = game.domains.units.ids();
  const lumberjack = owners().workforceProfiles.find(row => row.specialization === 'LUMBERJACK').personId;
  const cutting = () => game.domains.units.get(lumberjack).woodcutting;

  assert.equal(place('HOUSE_SMALL', 3, 2).status, 'COMMITTED');
  until(() => owners().populationProjection.count === 7, 'resident arrival');
  const resident = game.domains.units.ids().find(id => !founders.includes(id));
  assert.equal(game.setProfession(resident, 'FORESTER'), 'CHANGED');
  const planting = () => game.domains.units.get(resident).planting;
  const planted = () => Object.values(game.world.snapshot().entities)
    .filter(tree => tree.kind === 'tree' && tree.plantedBy === resident && tree.state !== 'FELLED');

  // The lumberjack can reach only the intended planting cell. It starts completely empty.
  const cutter = place('WOODCUTTER', 4, 3).commitResult.buildingId;
  setArea(cutter, 4.5, 2.5);
  until(() => progress(cutter) === 'COMPLETED', 'woodcutter hut');
  const hut = place('FORESTER', 3, 3).commitResult.buildingId;
  setArea(hut, 5.5, 4.5);
  until(() => progress(hut) === 'IN_PROGRESS', 'construction materials');
  assert.equal(stock(hut, 'wood'), 2);
  assert.equal(stock(hut, 'stone'), 1);
  assert.equal(planted().length, 0);
  await reload('construction');
  until(() => planting()?.phase === 'TO_SITE', 'walk to first planting site');
  assert.deepEqual(planting().target, { x: 5.5, y: 4.5 });
  assert.equal(progress(hut), 'COMPLETED');
  assert.equal(stock(hut, 'wood'), 0);
  assert.equal(stock(hut, 'stone'), 0);
  assert.equal(stock(hq, 'wood'), 13);

  // Moving the circle during a job must invalidate the old planting target.
  setArea(hut, 4.5, 2.5);
  until(() => planting()?.phase === 'PLANTING', 'planting in new area');
  step();
  const partial = planting();
  assert.equal(partial.elapsedMs, 100);
  await reload('planting');
  assert.deepEqual(planting(), partial);
  assert.equal(planted().length, 0);
  until(() => planted().length > 0, 'sapling');
  const [sapling] = planted();
  assert.equal(sapling.plantedAtHut, hut);
  assert.deepEqual(sapling.position, { x: 4.5, y: 2.5 });
  assert.equal(sapling.state, 'SAPLING');
  assert.equal(place('HOUSE_SMALL', 4, 2).status, 'REJECTED');

  const tree = () => game.world.get(sapling.id);
  const sprite = () => game.renderCurrentWorld().commands.find(row => row.sourceId === sapling.id && row.role === 'tree');
  const firstSize = sprite().radius;
  assert.equal(sprite().sprite, 'sapling');
  let youngSize;
  let ageMs = 0;
  while (tree().state !== 'STANDING') {
    assert.ok(ageMs < 26000, 'tree must mature even after Continue');
    assert.equal(planted().length, 1, 'no duplicate planting on occupied ground');
    assert.equal(tree().state, ageMs < 10000 ? 'SAPLING' : 'YOUNG');
    assert.notEqual(cutting()?.treeId, sapling.id, 'immature tree cannot be targeted');
    assert.equal(stock(cutter, 'wood'), 0);
    if (ageMs === 10000) {
      assert.equal(sprite().sprite, 'youngTree');
      youngSize = sprite().radius;
      assert.ok(youngSize > firstSize);
    }
    if (ageMs === 5400 || ageMs === 17000) {
      const before = tree();
      await reload('growth-' + ageMs);
      assert.deepEqual(tree(), before);
      assert.equal(game.domains.buildings.get(hut).workArea.cx, 4.5);
    }
    step();
    ageMs += 100;
  }
  assert.equal(ageMs, 25000);
  assert.equal(sprite().sprite, 'tree');
  assert.ok(sprite().radius > youngSize);
  until(() => cutting()?.phase === 'FELLING', 'mature tree selected');
  assert.equal(cutting().treeId, sapling.id);
  until(() => tree().state === 'FELLED', 'mature tree felled');
  assert.equal(tree().felledBy, lumberjack);
  assert.equal(stock(cutter, 'wood'), 0);
  await reload('return');
  until(() => stock(cutter, 'wood') === 1, 'log at hut');
  assert.equal(stock(hq, 'wood'), 13);
  until(() => stock(hq, 'wood') === 14, 'first delivery to HQ');
  assert.equal(hud['#hud-wood'].textContent, '14');

  // A renewed tree needs its own identity so the first harvest receipt cannot suppress the next one.
  until(() => planted().length > 0, 'replanted stump');
  const [replacement] = planted();
  assert.notEqual(replacement.id, sapling.id);
  assert.deepEqual(replacement.position, sapling.position);
  // A tree already in the ground keeps growing after the forester leaves the job.
  assert.ok(['CHANGED', 'QUEUED'].includes(game.setProfession(resident, 'GENERAL_RESIDENT')));
  await reload('replanted');
  assert.deepEqual(planted(), [replacement]);
  until(() => !planting(), 'forester released after return');
  until(() => stock(hq, 'wood') === 15, 'second delivery from the same cell');
  assert.equal(owners().productionEffectReceipts.filter(row => row.buildingId === cutter).length, 2);
  assert.equal(owners().populationProjection.count, 7);
  console.log('Forester construction, moved area, growth, Continue and two mature-tree deliveries passed.');
} finally {
  game.runtime.pause();
}
