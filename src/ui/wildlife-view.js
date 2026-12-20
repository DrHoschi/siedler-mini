import { WILDLIFE, wildlifeTime } from '../domain/wildlife.js';
import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';

// Show only the animals inside this lodge's own circle, even if another circle overlaps.
export function projectHuntingGround(owners, lodge, entities) {
  const area = lodge.workArea ?? new BuildingWorkAreaAuthority({
    domains: owners.domains, map: owners.map.dimensions(),
  }).project(lodge.id).area;
  const now = wildlifeTime(entities, owners.map.mapId);
  let fawns = 0, young = 0, adults = 0, blocked = false;
  let next = null, returning = false;
  function countdown(animal, elapsed, duration) {
    const remaining = duration - elapsed;
    if (remaining <= 0) { blocked = true; return; }
    if (next && remaining >= next.remaining) return;
    const time = Math.ceil(remaining / 1000) + ' s';
    const label = animal.state === 'FAWN' ? `Kitz wird in ${time} zum Jungtier`
      : animal.state === 'YOUNG' ? `Jungtier ist in ${time} ausgewachsen` : `Neues Kitz in ${time}`;
    next = { id: animal.id, remaining, label, fraction: elapsed / duration };
  }
  for (const animal of Object.values(entities)) {
    if (animal.kind !== 'deer' ||
        Math.hypot(animal.position.x - area.cx, animal.position.y - area.cy) > area.radius) continue;
    if (animal.state === 'ALIVE') adults++;
    if (animal.state === 'FAWN') {
      fawns++;
      countdown(animal, now - animal.bornAtMs, WILDLIFE.youngMs);
    }
    if (animal.state === 'YOUNG') {
      young++;
      countdown(animal, now - animal.bornAtMs - WILDLIFE.youngMs, WILDLIFE.adultMs - WILDLIFE.youngMs);
    }
    if (animal.state === 'HARVESTED') {
      if (animal.vacantAtMs === undefined) returning = true;
      else countdown(animal, now - animal.vacantAtMs, WILDLIFE.vacancyMs);
    }
  }
  const hint = blocked ? 'Kein freier Platz für Nachwuchs'
    : returning ? 'Nachwuchs nach Abgabe der Beute'
    : adults ? 'Nur ausgewachsene Rehe werden gejagt' : 'Arbeitsbereich mit ◎ verschieben';
  return { fawns, young, adults, focusId: next?.id, label: next?.label ?? hint, fraction: next?.fraction ?? null };
}
