import { stoneStockOf, stoneReceiptId } from './stone-deposit.js';
import { FORESTRY, QUARRY, FISHERY, extractionState } from './extraction-sites.js';
import { BuildingStockContract } from './building-stock-contract.js';
import { BuildingStockMutationContract } from './building-stock-mutation-contract.js';
import { SettlementEffectReceiptContract } from '../savegame/settlement-effect-receipt-contract.js';
import { withUpdatedOwners } from '../runtime/update-authoritative-owners.js';

// The returned local stock and receipt are published together when the worker
// returns. The normal production logistics loop transports this output to HQ.
export function settleHarvestedWood(owners, { buildingId, treeId, resourceTypeId }) {
  return settleExtractedResource(owners, { buildingId, sourceId: treeId, resourceTypeId }, FORESTRY);
}

export function settleExtractedResource(owners, { buildingId, sourceId, resourceTypeId }, site) {
  const source = owners.world.get(sourceId);
  const base = site.receipt + sourceId;
  const settlementId = site === QUARRY && source ? stoneReceiptId(base, stoneStockOf(source))
    : site === FISHERY ? base + ':' + source?.catches : base;
  if (owners.productionSettlementIds.includes(settlementId)) return owners;
  if (source?.kind !== site.sourceKind || source.state !== extractionState(site, source) || source.sourceBuildingId !== buildingId) {
    throw new Error(site === FORESTRY ? 'a felled tree belonging to this hut is required' : 'a harvested source belonging to this workplace is required');
  }
  const worker = owners.workforceAssignments.find(state => state.personId === source[site.harvestedBy]);
  const binding = owners.workforceBindings.find(item => item.buildingId === buildingId);
  const qualified = owners.workforceProfiles.some(profile => profile.personId === source[site.harvestedBy]
    && profile.specialization === site.worker && profile.capabilities.includes(site.capability));
  if (!qualified || !binding || worker?.availability !== 'ASSIGNED' || worker.assignmentId !== binding.assignmentId) {
    throw new Error(site === FORESTRY ? 'the assigned lumberjack must have felled the tree' : 'the assigned quarry worker must have mined the outcrop');
  }
  if (owners.domains.buildings.get(buildingId)?.identity?.definitionId !== site.building) {
    throw new Error('extraction site does not match the output');
  }
  if (owners.resourceState.getDefinition(resourceTypeId)?.technicalName !== site.resource) {
    throw new Error('resource definition does not match the output');
  }

  // One receipt per source prevents duplicate yields on Continue. Each resource
  // on it gets its own stock entry, claim, carrier job and arrival at HQ.
  const outputIds = [resourceTypeId];
  if (site.secondaryResource) {
    const secondary = owners.resourceState.definitionIds().find(id =>
      owners.resourceState.getDefinition(id).technicalName === site.secondaryResource);
    if (!secondary) throw new Error('missing output definition: ' + site.secondaryResource);
    outputIds.push(secondary);
  }
  const before = outputIds.map(id => owners.buildingStocks.find(item =>
    item.buildingId === buildingId && item.resourceTypeId === id)
    ?? BuildingStockContract.define({ buildingId, resourceTypeId: id }));
  const after = before.map(stock => BuildingStockMutationContract.add(stock, 1));
  const receipt = SettlementEffectReceiptContract.production({
    kind: 'production-effect-receipt',
    settlementId, buildingId,
    inputs: [],
    outputs: outputIds.map(id => ({ resourceTypeId: id, amount: 1 })),
    stockBefore: before,
    stockAfter: after,
  });
  return withUpdatedOwners(owners, {
    buildingStocks: Object.freeze([...owners.buildingStocks.filter(item => !before.includes(item)), ...after]),
    productionSettlementIds: Object.freeze([...owners.productionSettlementIds, settlementId]),
    productionEffectReceipts: Object.freeze([...owners.productionEffectReceipts, receipt]),
  });
}
