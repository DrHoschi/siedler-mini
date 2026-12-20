export const FISH_STOCK = Object.freeze({ capacity: 4, intervalMs: 12000 });

export const fishTime = (entities, mapId) => entities[mapId]?.metadata?.fishTimeMs ?? 0;

// In saves from before finite stocks, a caught fish can already be on its way
// back to the hut. Historical delivery numbers are never a measure of stock.
export const fishStockOf = pond => pond.fishStock ?? (FISH_STOCK.capacity - (pond.state === 'CAUGHT' ? 1 : 0));

export function isAdjacentPond(hut, pond) {
  return pond.kind === 'pond' && Math.abs(Math.floor(hut.position.x) - Math.floor(pond.position.x))
    + Math.abs(Math.floor(hut.position.y) - Math.floor(pond.position.y)) === 1;
}

// A later catch must not postpone a renewal that is already in progress.
export function takeFish(pond, now) {
  if (pond.fishStock === FISH_STOCK.capacity) pond.nextFishAtMs = now + FISH_STOCK.intervalMs;
  pond.fishStock--;
}
