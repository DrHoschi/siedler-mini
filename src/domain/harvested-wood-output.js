import { FORESTRY } from './extraction-sites.js';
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
  const settlementId = site.receipt + sourceId + (site.building === 'FISHER' ? ':' + source?.catches : '');
  if (owners.productionSettlementIds.includes(settlementId)) return owners;
  if (source?.kind !== site.sourceKind || source.state !== site.exhausted || source.sourceBuildingId !== buildingId) {
    throw new Error(site === FORESTRY ? 'a felled tree belonging to this hut is required' : 'an exhausted outcrop belonging to this quarry is required');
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

  const stock = owners.buildingStocks.find(item =>
    item.buildingId === buildingId && item.resourceTypeId === resourceTypeId);
  const before = stock ?? BuildingStockContract.define({ buildingId, resourceTypeId });
  const after = BuildingStockMutationContract.add(before, 1);
  const receipt = SettlementEffectReceiptContract.production({
    kind: 'production-effect-receipt',
    settlementId, buildingId,
    inputs: [],
    outputs: [{ resourceTypeId, amount: 1 }],
    stockBefore: [before],
    stockAfter: [after],
  });
  return withUpdatedOwners(owners, {
    buildingStocks: Object.freeze([...owners.buildingStocks.filter(item => item !== stock), after]),
    productionSettlementIds: Object.freeze([...owners.productionSettlementIds, settlementId]),
    productionEffectReceipts: Object.freeze([...owners.productionEffectReceipts, receipt]),
  });
}
