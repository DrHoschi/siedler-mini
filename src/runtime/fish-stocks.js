import { FISH_STOCK, fishStockOf, fishTime } from '../domain/fish-stock.js';

export function initializeFishStocks({ world, map }) {
  const entities = world.snapshot().entities;
  for (const pond of Object.values(entities)) {
    if (pond.kind !== 'pond' || pond.fishStock !== undefined) continue;
    world.update(pond.id, draft => {
      draft.fishStock = fishStockOf(pond);
      if (draft.fishStock < FISH_STOCK.capacity) draft.nextFishAtMs = fishTime(entities, map.mapId) + FISH_STOCK.intervalMs;
    });
  }
}

// One simulation clock for all recovering ponds. A full pond banks no time.
// A returning fisher keeps the reservation even if a fish appears in transit.
export function advanceFishStocks({ world, map }, dtMs) {
  const entities = world.snapshot().entities;
  const recovering = Object.values(entities).filter(entity => entity.kind === 'pond' && entity.nextFishAtMs !== undefined);
  if (!recovering.length) return;
  const now = fishTime(entities, map.mapId) + dtMs;
  world.update(map.mapId, draft => { draft.metadata.fishTimeMs = now; });
  for (const pond of recovering) {
    if (pond.nextFishAtMs > now) continue;
    const added = 1 + Math.floor((now - pond.nextFishAtMs) / FISH_STOCK.intervalMs);
    world.update(pond.id, draft => {
      draft.fishStock = Math.min(FISH_STOCK.capacity, draft.fishStock + added);
      if (draft.state === 'EMPTY') draft.state = 'AVAILABLE';
      if (draft.fishStock === FISH_STOCK.capacity) delete draft.nextFishAtMs;
      else draft.nextFishAtMs += added * FISH_STOCK.intervalMs;
    });
  }
}

export function changeFishingPause(owners, buildingId, paused) {
  if (typeof paused !== 'boolean' || !owners.constructionProgress.some(p => p.buildingId === buildingId && p.state === 'COMPLETED')) return false;
  const hut = owners.domains.buildings.get(buildingId);
  if (hut?.identity?.definitionId !== 'FISHER' || hut.lifecycle?.state !== 'EXISTS') return false;
  owners.domains.buildings.update(buildingId, draft => { draft.fishingPaused = paused; });
  return true;
}
