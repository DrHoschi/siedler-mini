import assert from 'node:assert/strict';
import { AuthoritativePlacementCommitBuildingRegistrationContract as Placement } from '../domain/authoritative-placement-commit-building-registration-contract.js';
import { Runtime } from '../runtime/runtime.js';
import { RuntimeConfig } from '../runtime/config.js';
import { createNewGameEconomyComposition } from '../runtime/new-game-economy-composition.js';
import { ActiveRuntimeProductionOutputAvailabilityOrchestration } from '../runtime/active-runtime-production-output-availability-orchestration.js';
import { ActiveRuntimeProductionLogisticsLoopOrchestration } from '../runtime/active-runtime-production-logistics-loop-orchestration.js';
import { advanceWoodcutterConstruction } from '../runtime/woodcutter-construction.js';

let composition = createNewGameEconomyComposition();
const initial = composition.authoritative;
const placement = new Placement(initial);
const tree = Object.values(initial.world.snapshot().entities).find(record => record.kind === 'tree');
const treeCell = initial.map.cellIdAt(Math.floor(tree.position.x), Math.floor(tree.position.y));
assert.equal(placement.commit({ definitionId: 'WOODCUTTER', cellId: treeCell }).reason, 'TARGET_CELL_OCCUPIED');
const huts = [[4, 3], [3, 3]].map(([x, y]) => {
  const result = placement.commit({ definitionId: 'WOODCUTTER', cellId: initial.map.cellIdAt(x, y) });
  assert.equal(result.status, 'COMMITTED');
  return result.buildingId;
});
const runtime = new Runtime(RuntimeConfig);
const owners = { getComposition: () => composition, publishComposition: next => { composition = next; } };
const loop = new ActiveRuntimeProductionLogisticsLoopOrchestration({
  ...owners, runtime, outputAvailability: new ActiveRuntimeProductionOutputAvailabilityOrchestration(owners),
  reEvaluation: { requestSettledOutput: assert.fail, flush: () => [] }, resolveProductionContext: assert.fail,
});
const hq = initial.domains.buildings.ids().find(id => initial.domains.buildings.get(id).identity.definitionId === 'HQ');
const builder = initial.workforceProfiles.find(profile => profile.specialization === 'BUILDER').personId;
const wood = initial.resourceState.definitionIds().find(id => initial.resourceState.getDefinition(id).technicalName === 'wood');
runtime.scheduler.register({ id: 'build', phase: 'work', tick(dt) { composition = advanceWoodcutterConstruction(composition, dt); } });
runtime.boot();
runtime.start();
runtime.scheduler.pause();
try {
  let completed = [];
  for (let step = 0; step < 150 && completed.length < huts.length; step++) {
    runtime.scheduler.step(100);
    const state = composition.authoritative;
    for (const site of state.constructionProgress.filter(row => row.state === 'IN_PROGRESS')) {
      assert.deepEqual(state.domains.units.get(builder).position, state.domains.buildings.get(site.buildingId).position);
    }
    completed = state.constructionProgress.filter(row => huts.includes(row.buildingId) && row.state === 'COMPLETED');
  }
  assert.equal(completed.length, 2);
  const state = composition.authoritative;
  const jobs = state.domains.jobs.ids().map(id => state.domains.jobs.get(id));
  assert.deepEqual(jobs.map(job => job.targetId).sort(), huts.sort());
  assert.equal(jobs[0].resourceId, jobs[1].resourceId);
  assert.ok(jobs.every(job => job.amount === 2 && job.status === 'RELEASED'));
  assert.equal(state.buildingStocks.find(stock => stock.resourceTypeId === wood && stock.buildingId === hq).quantity, 16);
  assert.equal(state.workforceBindings.length, 0);
  assert.ok(state.workforceAssignments.every(person => person.availability === 'FREE'));
  console.log('Two sites: sequential HQ pickups, builder arrival, stock and worker release PASS');
} finally {
  runtime.stop();
  loop.dispose();
}
