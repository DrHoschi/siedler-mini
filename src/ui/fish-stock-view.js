import { FISH_STOCK, fishStockOf, fishTime, isAdjacentPond } from '../domain/fish-stock.js';

export function projectFishingGround(owners, hut, work, entities, units) {
  const claimed = new Set(units.map(unit => unit.fishing?.pondId).filter(Boolean));
  const adjacent = Object.values(entities).filter(entity => isAdjacentPond(hut, entity));
  // Follow the current cast through the return trip, then preview the next bank.
  const distance = pond => Math.hypot(pond.position.x - hut.position.x, pond.position.y - hut.position.y);
  adjacent.sort((a, b) => distance(a) - distance(b) || a.id.localeCompare(b.id));
  const pond = adjacent.find(p => p.id === work?.pondId)
    ?? adjacent.find(p => p.state === 'AVAILABLE' && !claimed.has(p.id))
    ?? adjacent.reduce((next, p) => !next || p.nextFishAtMs < (next.nextFishAtMs ?? Infinity) ? p : next, null);
  if (!pond) return null;
  const stock = fishStockOf(pond);
  const now = fishTime(entities, owners.map.mapId);
  const remaining = stock === FISH_STOCK.capacity ? null : (pond.nextFishAtMs ?? now + FISH_STOCK.intervalMs) - now;
  const paused = Boolean(hut.fishingPaused);
  let status = null;
  if (paused) status = work?.phase === 'RETURNING' ? 'Fischer bringt den letzten Fang' : 'Fang pausiert';
  else if (work?.phase === 'IDLE' && !stock) status = 'Fischer wartet auf Nachwuchs';
  else if (work?.phase === 'IDLE' && claimed.has(pond.id)) status = 'Ufer belegt';
  return {
    buildingId: hut.id, focusId: pond.id, paused, status,
    label: `Fischbestand ${stock} von ${FISH_STOCK.capacity}`,
    renewal: remaining === null ? 'Gewässer voll' : `Neuer Fisch in ${Math.ceil(remaining / 1000)} s`,
    fraction: remaining === null ? 1 : 1 - remaining / FISH_STOCK.intervalMs,
  };
}

export function renderFishingGround(panel, info) {
  const group = panel.querySelector('[data-context-fishery]');
  if (!group) return;
  group.hidden = !info;
  if (!info) return;
  const button = group.querySelector('button');
  const label = group.querySelector('strong');
  const renewal = group.querySelector('span');
  const action = info.paused ? 'Weiterfischen' : 'Fang pausieren';
  if (label.textContent !== info.label) label.textContent = info.label;
  if (renewal.textContent !== info.renewal) renewal.textContent = info.renewal;
  if (button.textContent !== action) button.textContent = action;
  button.dataset.paused = String(info.paused);
  group.querySelector('progress').value = info.fraction;
}
