import { STONES_PER_OUTCROP, stoneStockOf } from '../domain/stone-deposit.js';
import { BuildingWorkAreaAuthority } from '../domain/building-work-area-authority.js';

export function projectStoneDeposit(owners, quarry, work, terrain) {
  const area = quarry.workArea ?? new BuildingWorkAreaAuthority({
    domains: owners.domains, map: owners.map.dimensions(),
  }).project(quarry.id).area;
  const rocks = terrain.filter(entity => entity.kind === 'outcrop').sort((a, b) => a.id.localeCompare(b.id));
  const inside = rocks.filter(r => Math.hypot(r.position.x - area.cx, r.position.y - area.cy) <= area.radius);
  const total = inside.reduce((sum, rock) => sum + stoneStockOf(rock), 0);
  const spent = inside.filter(rock => stoneStockOf(rock) === 0);
  // Only highlight the actual target. On the return trip this can be the
  // exhausted rock, even when the player has just moved the work circle.
  const rock = rocks.find(r => r.id === (work?.outcropId ?? work?.lastOutcropId));
  const remaining = rock ? stoneStockOf(rock) : null;
  const label = rock ? `Fels ${rocks.indexOf(rock) + 1} · ${remaining} von ${STONES_PER_OUTCROP} Steinen`
    : !total ? 'Kein Stein mehr im Arbeitsbereich' : 'Steinvorrat im Arbeitsbereich';
  const supply = total === 1 ? '1 Stein' : `${total} Steine`;
  const exhausted = spent.length === 1 ? '1 Fels erschöpft' : `${spent.length} Felsen erschöpft`;
  const detail = total || rock ? `${supply} im Arbeitsbereich${spent.length ? ' · ' + exhausted : ''}`
    : 'Arbeitsbereich mit ◎ verschieben';
  return { focusId: rock?.id, remaining, total, label, detail };
}

export function renderStoneDeposit(panel, info) {
  const group = panel.querySelector('[data-context-quarry]');
  if (!group) return;
  group.hidden = !info;
  if (!info) return;
  const title = group.querySelector('strong');
  const detail = group.querySelector('span');
  if (title.textContent !== info.label) title.textContent = info.label;
  if (detail.textContent !== info.detail) detail.textContent = info.detail;
  const bar = group.querySelector('[data-stone-steps]');
  bar.hidden = info.remaining === null;
  if (bar.dataset.remaining !== String(info.remaining)) {
    bar.dataset.remaining = String(info.remaining);
    for (let i = 0; i < bar.children.length; i++) bar.children[i].classList.toggle('filled', i < info.remaining);
  }
}
