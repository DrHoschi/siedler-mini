import { isNewcomer } from '../runtime/resident-profession.js';
import { SPECIALIST_NAMES } from './woodcutting-view.js';

const labels = Object.freeze({ ...SPECIALIST_NAMES, GENERAL_RESIDENT: 'Ohne Beruf' });
const waiting = {
  FORESTER: 'Wartet auf eine freie Försterhütte',
  CARRIER: 'Wartet auf einen Transportauftrag',
  BUILDER: 'Wartet auf eine Baustelle mit Material',
  LUMBERJACK: 'Wartet auf eine freie Holzfällerhütte',
  QUARRY_WORKER: 'Wartet auf einen freien Steinbruch',
  FISHER: 'Wartet auf eine freie Fischerhütte',
  HUNTER: 'Wartet auf eine freie Jägerhütte',
  GENERAL_RESIDENT: 'Bereit für eine Aufgabe',
};

export function professionView(owners, id) {
  const unit = owners.domains.units.get(id);
  if (!isNewcomer(unit)) return null;
  const role = owners.workforceProfiles.find(row => row.personId === id)?.specialization;
  if (!Object.hasOwn(labels, role)) return null;
  const active = owners.workforceAssignments.find(row => row.personId === id)?.availability === 'ASSIGNED';
  const pending = unit.pendingProfession;
  const work = role === 'CARRIER' ? 'Transport läuft' : role === 'BUILDER' ? 'Bauauftrag läuft' : 'Im Einsatz';
  return {
    id, name: unit.residentOrigin === 'FIRST_ARRIVAL' ? 'Siedler 7' : 'Siedler 8',
    role, label: labels[role], pending, pendingLabel: labels[pending],
    status: active ? work : waiting[role],
  };
}

export function renderProfessionPicker(panel, view) {
  const picker = panel.querySelector('[data-profession-picker]');
  if (!picker) return;
  picker.hidden = !view;
  const queue = panel.querySelector('[data-profession-queue]');
  queue.hidden = !view?.pending;
  if (picker.dataset.person !== (view?.id ?? '')) {
    picker.open = false;
    picker.dataset.person = view?.id ?? '';
  }
  if (!view) return;
  const key = [view.id, view.role, view.pending].join('/');
  if (picker.dataset.state === key) return;
  picker.dataset.state = key;
  picker.querySelector('summary').textContent = view.role === 'GENERAL_RESIDENT' ? 'Beruf wählen' : 'Beruf wechseln';
  for (const button of picker.querySelectorAll('[data-profession]')) {
    const role = button.dataset.profession;
    button.setAttribute('aria-pressed', String(role === view.role));
    button.dataset.queued = String(role === view.pending);
    button.textContent = labels[role];
  }
  queue.querySelector('span').textContent = view.pending ? 'Nach dem Auftrag · ' + view.pendingLabel : '';
}

export function renderNewcomers(root, owners) {
  if (!root || !owners) return;
  const people = owners.workforceProfiles.map(row => professionView(owners, row.personId)).filter(Boolean);
  const key = people.map(person => [person.id, person.role, person.pending].join('/')).join('|');
  if (root.dataset.state === key) return;
  root.dataset.state = key;
  root.hidden = !people.length;
  const list = root.querySelector('[data-newcomer-list]');
  list.replaceChildren();
  for (const person of people) {
    const button = root.ownerDocument.createElement('button');
    button.type = 'button';
    button.dataset.settlementAction = 'SELECT_RESIDENT';
    button.dataset.person = person.id;
    const label = root.ownerDocument.createElement('strong');
    label.textContent = person.name;
    const role = root.ownerDocument.createElement('span');
    role.textContent = person.label + (person.pending ? ' → ' + person.pendingLabel : '');
    button.append(label, role);
    list.append(button);
  }
}
