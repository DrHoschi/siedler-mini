// One habitat per original deer. The vacancy starts when the hunter deposits the meat.
export const WILDLIFE = Object.freeze({ vacancyMs: 12000, youngMs: 10000, adultMs: 20000 });

export function deerStage(ageMs) {
  return ageMs >= WILDLIFE.adultMs ? 'ALIVE' : ageMs >= WILDLIFE.youngMs ? 'YOUNG' : 'FAWN';
}

export function isLivingDeer(entity) {
  return entity.kind === 'deer' && ['FAWN', 'YOUNG', 'ALIVE'].includes(entity.state);
}

export function wildlifeTime(entities, mapId) {
  return entities[mapId]?.metadata?.wildlifeMs ?? 0;
}
