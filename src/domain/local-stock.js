// A slot is occupied until pickup. The settlement ledger keeps the source
// quantity until HQ delivery, so only loaded, still active trips come off it.
export const LOCAL_STOCK_CAPACITY = 6;

export function isLoadInTransit(execution) {
  return ['PICKED_UP', 'TO_DROPOFF', 'DELIVERED'].includes(execution?.state);
}

export function projectLocalStock(owners, buildingId, site) {
  if (!site?.resource) return null;
  const types = Object.values(owners.resourceState.definitionSnapshot().items);
  const jobs = owners.domains.jobs.snapshot().items;
  const goods = {};
  for (const resource of [site.resource, site.secondaryResource]) {
    if (!resource) continue;
    const typeId = types.find(type => type.technicalName === resource)?.id;
    const quantity = owners.buildingStocks.find(row =>
      row.buildingId === buildingId && row.resourceTypeId === typeId)?.quantity ?? 0;
    let inTransit = 0, collecting = false;
    for (const trip of owners.transportExecutions) {
      const job = jobs[trip.jobId];
      if (job?.sourceLocation?.refId !== buildingId || job.definitionId !== typeId) continue;
      if (!owners.buildingStockTransportReservations.some(row =>
        row.jobId === job.id && row.sourceBuildingId === buildingId && row.state === 'ACTIVE')) continue;
      if (isLoadInTransit(trip)) inTransit += job.amount;
      else collecting = true;
    }
    goods[resource] = { stored: Math.max(0, quantity - inTransit), inTransit, collecting };
  }

  // One hunt yields both goods. Keep any excess from an older save until
  // enough carriers have collected it. No capacity or wait flag is persisted.
  const full = Object.values(goods).some(row => row.stored >= LOCAL_STOCK_CAPACITY);
  return { capacity: LOCAL_STOCK_CAPACITY, full, goods };
}
