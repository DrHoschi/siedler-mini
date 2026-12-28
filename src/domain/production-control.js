import { WORKPLACES } from './construction-sites.js';

// Keep the original fishing save field as the sole switch for that workplace.
export function productionPauseKey(hut) {
  const type = hut?.identity?.definitionId;
  if (!Object.hasOwn(WORKPLACES, type)) return null;
  return type === 'FISHER' ? 'fishingPaused' : 'productionPaused';
}

export function isProductionPaused(hut) {
  const key = productionPauseKey(hut);
  return key !== null && hut[key] === true;
}

export function changeProductionPause(owners, buildingId, paused) {
  if (typeof paused !== 'boolean' || !owners.constructionProgress.some(
    row => row.buildingId === buildingId && row.state === 'COMPLETED')) return false;
  const buildings = owners.domains.buildings;
  const hut = buildings.get(buildingId);
  const key = productionPauseKey(hut);
  if (!key || hut.lifecycle?.state !== 'EXISTS') return false;
  if (hut[key] !== paused) buildings.update(buildingId, draft => { draft[key] = paused; });
  return true;
}
