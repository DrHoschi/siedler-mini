export const FORESTER = Object.freeze({
  building: 'FORESTER', worker: 'FORESTER', capability: 'CAN_PLANT', activity: 'planting',
  construction: 'FORESTER_CONSTRUCTION', cost: Object.freeze({ wood: 2, stone: 1 }),
  plantMs: 2000, youngMs: 10000, matureMs: 25000,
});

export function treeStage(ageMs) {
  return ageMs >= FORESTER.matureMs ? 'STANDING' : ageMs >= FORESTER.youngMs ? 'YOUNG' : 'SAPLING';
}
