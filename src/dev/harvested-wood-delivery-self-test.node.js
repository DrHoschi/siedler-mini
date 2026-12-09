import assert from 'node:assert/strict';
import { BuildingIdentityOwnershipContract } from '../domain/building-identity-ownership-contract.js';
import { BuildingLifecycleStateContract } from '../domain/building-lifecycle-state-contract.js';
import { BuildingConstructionProgressTransitionContract as Progress } from '../domain/building-construction-progress-transition-contract.js';
import { advanceWoodcutters } from '../runtime/woodcutter-harvest.js';
import { settleHarvestedWood } from '../domain/harvested-wood-output.js';
import { Runtime } from '../runtime/runtime.js';
import { RuntimeConfig } from '../runtime/config.js';
import { createNewGameEconomyComposition, createStartMenuComposition } from '../runtime/new-game-economy-composition.js';
import { ActiveRuntimeProductionOutputAvailabilityOrchestration } from '../runtime/active-runtime-production-output-availability-orchestration.js';
import { ActiveRuntimeProductionLogisticsLoopOrchestration } from '../runtime/active-runtime-production-logistics-loop-orchestration.js';
import { PostIM13BrowserSaveContinueLifecycle } from '../savegame/post-im13-browser-save-continue-lifecycle.js';
import { PostIM13SaveGameValidationContract } from '../savegame/post-im13-savegame-validation-contract.js';

let composition = createNewGameEconomyComposition();
const initial = composition.authoritative;
const hq = initial.domains.buildings.ids()[0];
const hut = initial.domains.buildings.allocateId();
initial.domains.buildings.create({
  identity: BuildingIdentityOwnershipContract.define({ buildingId: hut, definitionId: 'WOODCUTTER' }),
  lifecycle: BuildingLifecycleStateContract.define({ buildingId: hut }),
  position: { x: 6, y: 2 },
}, { id: hut });
const resourceTypeId = initial.resourceState.definitionIds().find(id => initial.resourceState.getDefinition(id).technicalName === 'wood');
const finished = Progress.define({ buildingId: hut, progress: 1 });
composition = { ...composition, authoritative: { ...initial, constructionProgress: [...initial.constructionProgress, finished] } };
let harvest;
const stock = buildingId => composition.authoritative.buildingStocks.find(s => s.buildingId === buildingId && s.resourceTypeId === resourceTypeId)?.quantity ?? 0;
const apply = () => { composition = { ...composition, authoritative: settleHarvestedWood(composition.authoritative, harvest) }; };

let runtime, loop, lifecycle, saved;
function boot() {
  runtime = new Runtime(RuntimeConfig);
  const getComposition = () => composition;
  const publishComposition = next => { composition = next; };
  const outputAvailability = new ActiveRuntimeProductionOutputAvailabilityOrchestration({ getComposition, publishComposition });
  loop = new ActiveRuntimeProductionLogisticsLoopOrchestration({
    runtime, getComposition, publishComposition, outputAvailability, carrierCellsPerSecond: 2,
    reEvaluation: { requestSettledOutput: assert.fail, flush: () => [] },
    resolveProductionContext: assert.fail,
  });
  lifecycle = new PostIM13BrowserSaveContinueLifecycle({
    storage: { read: () => saved, write: data => { saved = data; } },
    runtime, getComposition, publishComposition,
    createTransportAdapter: options => loop.createTransportAdapter(options),
  });
  runtime.boot();
}
const carrier = initial.workforceProfiles.find(p => p.specialization === 'CARRIER').personId;
const position = () => composition.authoritative.domains.units.get(carrier).position;
async function saveAndContinue() {
  runtime.pause();
  await lifecycle.save();
  const valid = PostIM13SaveGameValidationContract.validate(JSON.parse(saved));
  assert.equal(valid.status, 'VALID', JSON.stringify(valid));
  runtime.stop();
  loop.dispose();
  composition = createStartMenuComposition();
  boot();
  const result = lifecycle.continueFromStorage();
  assert.equal(result.status, 'CONTINUED', JSON.stringify(result));
  runtime.scheduler.pause();
}

try {
  boot();
  runtime.start();
  runtime.scheduler.pause();
  composition = advanceWoodcutters(composition, 100);
  const worker = initial.workforceProfiles.find(p => p.specialization === 'LUMBERJACK').personId;
  const treeId = initial.domains.units.get(worker).woodcutting.treeId;
  assert.ok(treeId);
  harvest = { buildingId: hut, treeId, resourceTypeId };
  assert.throws(apply, /felled tree/);
  const negative = initial.world.create('tree', { state: 'FELLED', position: { x: 1, y: 1 }, sourceBuildingId: hq, felledBy: worker });
  assert.throws(() => settleHarvestedWood(composition.authoritative, { ...harvest, treeId: negative.id }), /felled tree/);
  initial.world.update(negative.id, draft => { draft.sourceBuildingId = hut; draft.felledBy = carrier; });
  assert.throws(() => settleHarvestedWood(composition.authoritative, { ...harvest, treeId: negative.id }), /assigned lumberjack/);
  initial.world.remove(negative.id);
  for (let i = 0; i < 160 && stock(hut) === 0; i++) composition = advanceWoodcutters(composition, 100);
  assert.equal(stock(hut), 1);
  apply();
  assert.deepEqual([stock(hut), stock(hq)], [1, 20]);
  runtime.scheduler.step(100);
  const a = composition.authoritative;
  const [job] = a.domains.jobs.ids();
  assert.equal(a.carrierBindings[0].unitId, carrier);
  assert.equal(a.buildingStockTransportReservations.find(r => r.jobId === job).state, 'ACTIVE');
  assert.equal(a.transportExecutions[0].state, 'TO_PICKUP');
  const start = position();
  runtime.scheduler.step(100);
  assert.notDeepEqual(position(), start);
  const walking = position();
  await saveAndContinue();
  assert.deepEqual(position(), walking);
  for (let i = 0; i < 80 && composition.authoritative.transportExecutions[0]?.state !== 'TO_DROPOFF'; i++) runtime.scheduler.step(100);
  assert.equal(composition.authoritative.transportExecutions[0].state, 'TO_DROPOFF');
  assert.equal(stock(hq), 20);
  runtime.scheduler.step(100);
  const carrying = position();
  await saveAndContinue();
  assert.deepEqual(position(), carrying);
  assert.equal(stock(hq), 20);
  for (let i = 0; i < 80 && stock(hq) === 20; i++) runtime.scheduler.step(100);
  assert.deepEqual([stock(hut), stock(hq)], [0, 21]);
  assert.equal(composition.authoritative.domains.jobs.get(job).status, 'RELEASED');
  assert.equal(composition.authoritative.workforceAssignments.find(w => w.personId === carrier).availability, 'FREE');
  assert.deepEqual(position(), composition.authoritative.domains.buildings.get(hq).position);
  await saveAndContinue();
  apply();
  for (let i = 0; i < 15; i++) runtime.scheduler.step(100);
  assert.deepEqual([stock(hut), stock(hq)], [0, 21]);
  assert.deepEqual(composition.authoritative.domains.jobs.ids(), [job]);
  assert.equal(composition.authoritative.productionEffectReceipts.length, 1);
  console.log('Harvested wood: local output, founder transport, saved movement, single HQ intake PASS');
} finally {
  runtime.stop();
  loop.dispose();
}
