import { STONES_PER_OUTCROP } from '../domain/stone-deposit.js';
import { FISH_STOCK } from '../domain/fish-stock.js';

const FOREST_CELLS = Object.freeze([
  [0, 1], [1, 1], [3, 0], [5, 1], [5, 2], [6, 2],
  [6, 3], [7, 4], [4, 5], [2, 5], [0, 4],
]);

// Standing timber and stumps are world entities, separate from produced goods.
export function seedStartingForest(world, map, domains) {
  if (map.map().metadata?.startingForest === 1) return;
  const occupied = new Set(Object.values(domains.buildings.snapshot().items).map(building =>
    Math.floor(building.position.x) + ',' + Math.floor(building.position.y)));
  for (const [x, y] of FOREST_CELLS) {
    if (map.contains(x, y) && !occupied.has(x + ',' + y)) {
      world.create('tree', { position: { x: x + 0.5, y: y + 0.5 }, state: 'STANDING' });
    }
  }
  world.update(map.mapId, draft => { draft.metadata = { ...draft.metadata, startingForest: 1 }; });
}

// Each deposit is finite. Depleted sites remain in the saved world.
export function seedStartingOutcrops(world, map, domains) {
  if (map.map().metadata?.startingOutcrops === 1) return;
  const occupied = new Set([...Object.values(domains.buildings.snapshot().items),
    ...Object.values(world.snapshot().entities).filter(entity => entity.kind === 'tree')]
    .filter(entity => entity.position)
    .map(entity => Math.floor(entity.position.x) + ',' + Math.floor(entity.position.y)));
  for (const [x, y] of [[6, 0], [7, 1], [7, 2], [6, 4], [1, 5], [0, 3]]) {
    if (map.contains(x, y) && !occupied.has(x + ',' + y)) {
      world.create('outcrop', { position: { x: x + 0.5, y: y + 0.5 }, state: 'AVAILABLE', stoneStock: STONES_PER_OUTCROP });
    }
  }
  world.update(map.mapId, draft => { draft.metadata.startingOutcrops = 1; });
}

// Use free edge cells so existing settlements can acquire a shore on Continue.
export function seedFishingWater(world, map, domains) {
  if (map.map().metadata?.fishingWater) return;
  const occupied = new Set([...Object.values(domains.buildings.snapshot().items),
    ...Object.values(world.snapshot().entities).filter(entity => ['tree', 'outcrop'].includes(entity.kind))]
    .filter(entity => entity.position)
    .map(entity => Math.floor(entity.position.x) + ',' + Math.floor(entity.position.y)));
  for (const [x, y] of [[4, 0], [0, 0], [7, 5], [5, 5], [7, 0], [0, 5]]) {
    if (map.contains(x, y) && !occupied.has(x + ',' + y)) {
      world.create('pond', { position: { x: x + 0.5, y: y + 0.5 }, state: 'AVAILABLE', catches: 0, fishStock: FISH_STOCK.capacity });
    }
  }
  world.update(map.mapId, draft => { draft.metadata.fishingWater = 1; });
}

export function seedStartingWildlife(world, map, domains) {
  if (map.map().metadata?.startingWildlife) return;
  const occupied = new Set([...Object.values(domains.buildings.snapshot().items),
    ...Object.values(world.snapshot().entities).filter(entity => ['tree', 'outcrop', 'pond'].includes(entity.kind))]
    .filter(entity => entity.position)
    .map(entity => Math.floor(entity.position.x) + ',' + Math.floor(entity.position.y)));
  for (const [x, y] of [[3, 1], [1, 0], [3, 5], [7, 3], [1, 3]]) {
    if (map.contains(x, y) && !occupied.has(x + ',' + y)) {
      world.create('deer', { position: { x: x + 0.5, y: y + 0.5 }, state: 'ALIVE' });
    }
  }
  world.update(map.mapId, draft => { draft.metadata.startingWildlife = 1; });
}
