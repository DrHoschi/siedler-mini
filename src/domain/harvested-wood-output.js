import { BuildingStockContract } from './building-stock-contract.js';
import { BuildingStockMutationContract } from './building-stock-mutation-contract.js';
import { SettlementEffectReceiptContract } from '../savegame/settlement-effect-receipt-contract.js';
import { withUpdatedOwners } from '../runtime/update-authoritative-owners.js';

// The returned local stock and receipt are published together when the worker
// returns. The normal production logistics loop transports this output to HQ.
export function settleHarvestedWood(owners, { buildingId, treeId, resourceTypeId }) {
  const settlementId = `harvest-tree:${treeId}`;
  if (owners.productionSettlementIds.includes(settlementId)) return owners;
  const tree = owners.world.get(treeId);
  if (tree?.kind !== 'tree' || tree.state !== 'FELLED' || tree.sourceBuildingId !== buildingId) {
    throw new Error('a felled tree belonging to this hut is required');
  }
  const worker = owners.workforceAssignments.find(state => state.personId === tree.felledBy);
  const binding = owners.workforceBindings.find(item => item.buildingId === buildingId);
  const lumberjack = owners.workforceProfiles.some(profile => profile.personId === tree.felledBy
    && profile.specialization === 'LUMBERJACK' && profile.capabilities.includes('CAN_LUMBERJACK'));
  if (!lumberjack || !binding || worker?.availability !== 'ASSIGNED' || worker.assignmentId !== binding.assignmentId) {
    throw new Error('the assigned lumberjack must have felled the tree');
  }
  if (owners.domains.buildings.get(buildingId)?.identity?.definitionId !== 'WOODCUTTER') {
    throw new Error('harvested wood requires a woodcutter hut');
  }
  if (owners.resourceState.getDefinition(resourceTypeId)?.technicalName !== 'wood') {
    throw new Error('wood resource definition required');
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
