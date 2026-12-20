import { HUNTING } from '../domain/extraction-sites.js';
import { WILDLIFE, deerStage, wildlifeTime } from '../domain/wildlife.js';

const cell = p => Math.floor(p.x) + ',' + Math.floor(p.y);

function occupiedGround(owners, buildings, entities) {
  const occupied = new Set(buildings.map(b => cell(b.position)));
  for (const entity of entities) {
    // Even vacant habitats are reserved so two returning animals cannot share a tile.
    if (['pond', 'outcrop', 'tree', 'deer'].includes(entity.kind)) occupied.add(cell(entity.position));
  }
  for (const unit of Object.values(owners.domains.units.snapshot().items)) {
    if (unit.planting?.target) occupied.add(cell(unit.planting.target));
  }
  return occupied;
}

// A building or an older save's new forest may cover the former clearing.
// Search near the original home, never following a moved hunting circle.
function birthPosition(owners, buildings, animal) {
  const home = animal.habitat ?? animal.position;
  const others = Object.values(owners.world.snapshot().entities).filter(entity => entity.id !== animal.id);
  const occupied = occupiedGround(owners, buildings, others);
  let nearest = null, distance = Infinity;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const d = dx * dx + dy * dy;
      if (d > 4 || d >= distance) continue;
      const p = { x: home.x + dx, y: home.y + dy };
      if (!owners.map.contains(Math.floor(p.x), Math.floor(p.y)) || occupied.has(cell(p))) continue;
      nearest = p;
      distance = d;
    }
  }
  return nearest;
}

// Run once per simulation step, irrespective of how many hunters are working.
// Only one clock needs saving and no per-frame updates are needed for adult herds.
export function advanceWildlife(owners, buildings, dtMs) {
  const { world, map } = owners;
  const entities = world.snapshot().entities;
  const changing = Object.values(entities).filter(animal => animal.kind === 'deer' &&
    (animal.state === 'FAWN' || animal.state === 'YOUNG' ||
      (animal.state === 'HARVESTED' && (animal.vacantAtMs !== undefined ||
        owners.productionSettlementIds.includes(HUNTING.receipt + animal.id)))));
  if (!changing.length) return;
  const before = wildlifeTime(entities, map.mapId);
  const now = before + dtMs;
  world.update(map.mapId, draft => { draft.metadata.wildlifeMs = now; });
  for (const animal of changing) {
    if (animal.state === 'HARVESTED') {
      // The old identity is still needed on the return trip. A settlement receipt
      // is also present in pre-renewal saves after the hunter has returned.
      const vacantAt = animal.vacantAtMs ?? before;
      if (animal.vacantAtMs === undefined) {
        world.update(animal.id, draft => { draft.vacantAtMs = vacantAt; });
      }
      const elapsed = now - vacantAt;
      if (elapsed < WILDLIFE.vacancyMs) continue;
      // If the entire habitat is occupied, retry once per second of play.
      if (elapsed - dtMs >= WILDLIFE.vacancyMs &&
        Math.floor(elapsed / 1000) === Math.floor((elapsed - dtMs) / 1000)) continue;
      const position = birthPosition(owners, buildings, animal);
      if (!position) continue;
      world.remove(animal.id);
      // A new ID keeps its eventual delivery distinct from the previous generation.
      world.create('deer', {
        position, habitat: animal.habitat ?? animal.position, state: 'FAWN', bornAtMs: now,
      });
    } else {
      const stage = deerStage(now - animal.bornAtMs);
      if (stage !== animal.state) world.update(animal.id, draft => { draft.state = stage; });
    }
  }
}
