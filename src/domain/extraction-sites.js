import { stoneStockOf } from './stone-deposit.js';

// Field names for forestry retain the V2 wood-delivery save format.
export const FORESTRY = Object.freeze({
  building: 'WOODCUTTER', worker: 'LUMBERJACK', capability: 'CAN_LUMBERJACK',
  resource: 'wood', sourceKind: 'tree', available: 'STANDING', exhausted: 'FELLED',
  activity: 'woodcutting', target: 'treeId', harvestedBy: 'felledBy',
  outbound: 'TO_TREE', extracting: 'FELLING', workMs: 1400, receipt: 'harvest-tree:',
  construction: 'WOODCUTTER_CONSTRUCTION', cost: Object.freeze({ wood: 2 }),
});

export const QUARRY = Object.freeze({
  building: 'QUARRY', worker: 'QUARRY_WORKER', capability: 'CAN_QUARRY',
  resource: 'stone', sourceKind: 'outcrop', available: 'AVAILABLE', exhausted: 'EXHAUSTED',
  activity: 'quarrying', target: 'outcropId', harvestedBy: 'minedBy',
  outbound: 'TO_OUTCROP', extracting: 'MINING', workMs: 3200, receipt: 'extract-stone:',
  construction: 'QUARRY_CONSTRUCTION', cost: Object.freeze({ wood: 1, stone: 1 }),
});

export const FISHERY = Object.freeze({
  building: 'FISHER', worker: 'FISHER', capability: 'CAN_FISH',
  resource: 'fish', sourceKind: 'pond', available: 'AVAILABLE', exhausted: 'CAUGHT',
  activity: 'fishing', target: 'pondId', harvestedBy: 'caughtBy',
  outbound: 'TO_SHORE', extracting: 'FISHING', workMs: 3500, receipt: 'catch-fish:',
  construction: 'FISHER_CONSTRUCTION', cost: Object.freeze({ wood: 2 }),
});

export const HUNTING = Object.freeze({
  building: 'HUNTER', worker: 'HUNTER', capability: 'CAN_HUNT',
  resource: 'meat', secondaryResource: 'pelt', sourceKind: 'deer', available: 'ALIVE', exhausted: 'HARVESTED',
  activity: 'hunting', target: 'deerId', harvestedBy: 'huntedBy',
  outbound: 'TO_GAME', extracting: 'HUNTING', workMs: 3000, receipt: 'hunt-deer:',
  construction: 'HUNTER_CONSTRUCTION', cost: Object.freeze({ wood: 3, stone: 1 }),
});

// A partly mined rock remains occupied until this worker deposits the stone.
export function extractionState(site, source) {
  return site === QUARRY && stoneStockOf(source) > 0 ? 'MINED' : site.exhausted;
}

export const EXTRACTION_SITES = Object.freeze({ WOODCUTTER: FORESTRY, QUARRY, FISHER: FISHERY, HUNTER: HUNTING });
