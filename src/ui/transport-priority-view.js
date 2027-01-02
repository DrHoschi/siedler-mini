import { isLoadInTransit } from '../domain/local-stock.js';
import { MAX_OVERTAKES, transportControl, transportQueue } from '../domain/transport-priority.js';
import { transportBuildingName } from './woodcutting-view.js';

const PRIORITY = { LOW: 'Niedrig', NORMAL: 'Normal', HIGH: 'Hoch' };
const GOODS = { wood: 'Holz', stone: 'Stein', meat: 'Fleisch', fish: 'Fisch', pelt: 'Fell' };

function counts(active, waiting) {
  return `${active} aktiv · ${waiting} offen`;
}

export function projectTransportControl(owners, buildingId) {
  const progress = owners.constructionProgress.find(row => row.buildingId === buildingId);
  const control = transportControl(owners.domains.buildings.get(buildingId), progress);
  if (!control) return null;
  const { active, waiting } = transportQueue(owners);
  const here = row => row.buildingId === buildingId;
  return { ...control, counts: counts(active.filter(here).length, waiting.filter(here).length) };
}

function update(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

export function renderTransportControl(panel, value) {
  const box = panel.querySelector('[data-context-transport]');
  if (!box) return;
  box.hidden = !value;
  if (!value) return;
  update(box.querySelector('strong'), value.construction ? 'Priorität · Baumaterial' : 'Priorität · Abholung');
  update(box.querySelector('span'), value.counts);
  for (const button of box.querySelectorAll('[data-transport-priority]')) {
    const pressed = String(button.dataset.transportPriority === value.priority);
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
  }
}

function describe(owners, row, active) {
  const { job, buildingId, reservation, priority, execution, overtakes } = row;
  const resource = owners.resourceState.getDefinition(job.definitionId)?.technicalName;
  const name = id => transportBuildingName(owners.domains.buildings.get(id)?.identity?.definitionId);
  const route = name(reservation.sourceBuildingId) + ' → ' + name(reservation.targetBuildingId);
  const goods = resource === 'stone' && job.amount > 1 ? 'Steine' : GOODS[resource] ?? 'Ware';
  const loaded = isLoadInTransit(execution);
  const status = active ? (loaded ? 'Unterwegs' : 'Abholung')
    : overtakes >= MAX_OVERTAKES ? 'Vorrang' : PRIORITY[priority];
  return { buildingId, amount: job.amount, goods, resource, route, active, status };
}

export function renderTransportOverview(box, owners) {
  if (!box || !owners?.buildingStockTransportReservations) return;
  const { active, waiting } = transportQueue(owners);
  const visible = active.map(row => describe(owners, row, true))
    .concat(waiting.slice(0, 3).map(row => describe(owners, row, false)));
  update(box.querySelector('[data-transport-count]'), counts(active.length, waiting.length));
  const list = box.querySelector('[data-transport-list]');
  const state = JSON.stringify(visible);
  if (list.dataset.state === state) return;
  list.dataset.state = state;
  const create = tag => box.ownerDocument.createElement(tag);
  list.replaceChildren(...visible.map(row => {
    const button = create('button');
    button.type = 'button';
    button.disabled = !row.buildingId;
    button.dataset.building = row.buildingId ?? '';
    button.dataset.settlementAction = 'SELECT_TRANSPORT';
    button.dataset.active = String(row.active);
    const icon = create('img');
    icon.alt = '';
    if (Object.hasOwn(GOODS, row.resource)) icon.src = './assets/icons/resources/' + row.resource + '.png';
    const load = create('strong');
    load.textContent = row.amount + ' ' + row.goods;
    const route = create('small');
    route.textContent = row.route;
    const status = create('span');
    status.textContent = row.status;
    button.append(icon, load, route, status);
    return button;
  }));
  update(box.querySelector('[data-transport-note]'), !visible.length ? 'Keine Transportaufträge'
    : waiting.length > 3 ? 'Die ersten drei offenen Aufträge sind sichtbar.' : 'Tippe auf einen Auftrag, um das Gebäude zu öffnen.');
}
