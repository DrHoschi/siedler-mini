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
