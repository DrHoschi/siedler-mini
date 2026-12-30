import { projectTransportControl, renderTransportControl } from './transport-priority-view.js';
import { renderStoneDeposit } from './stone-deposit-view.js';
import { renderFishingGround } from './fish-stock-view.js';
import { canInviteResident } from '../runtime/first-resident-arrival.js';
import { professionView, renderProfessionPicker } from './resident-profession-view.js';
import { projectWoodcuttingView, SPECIALIST_NAMES } from './woodcutting-view.js';

function deepFreeze(value) {
  if (value == null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export const PlayerSelectionContextPanelModes = Object.freeze({
  PEEK: 'PEEK',
  STANDARD: 'STANDARD',
  EXPANDED: 'EXPANDED',
});

const MODE_ORDER = Object.freeze([
  PlayerSelectionContextPanelModes.PEEK,
  PlayerSelectionContextPanelModes.STANDARD,
  PlayerSelectionContextPanelModes.EXPANDED,
]);

function normalizeMode(value) {
  return MODE_ORDER.includes(value) ? value : PlayerSelectionContextPanelModes.PEEK;
}

function definitionLabel(definitionId) {
  const labels = Object.freeze({
    HQ: 'Hauptquartier',
    HOUSE_SMALL: 'Kleines Wohnhaus',
    HOUSE_MIDDLE: 'Mittleres Wohnhaus',
    WOODCUTTER: 'Holzfäller',
    STOREHOUSE: 'Lagerhaus',
  });
  return labels[definitionId] ?? definitionId ?? 'Gebäude';
}

function lifecycleLabel(value) {
  if (!value) return null;
  const labels = Object.freeze({
    PLANNED: 'Geplant',
    PLACED: 'Platziert',
    ACTIVE: 'Aktiv',
    INACTIVE: 'Inaktiv',
    COMPLETED: 'Fertig',
    PENDING: 'Ausstehend',
    IN_PROGRESS: 'Im Bau',
    AVAILABLE: 'Verfügbar',
    FULL: 'Belegt',
    ASSIGNED: 'Zugewiesen',
    FREE: 'Frei',
    OCCUPIED: 'Im Einsatz',
    EXISTS: 'Aktiv',
    MOVING: 'Unterwegs',
  });
  return labels[value] ?? String(value);
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function findHousing(authoritative, buildingId) {
  return array(authoritative?.residentHousingAssignment?.housingStates)
    .find(entry => entry?.buildingId === buildingId) ?? null;
}

function findConstruction(authoritative, buildingId) {
  return array(authoritative?.constructionProgress)
    .find(entry => entry?.buildingId === buildingId) ?? null;
}

function findWorkforceForBuilding(authoritative, buildingId) {
  const bindings = array(authoritative?.workforceBindings).filter(entry => entry?.buildingId === buildingId);
  const assignments = array(authoritative?.workforceAssignments);
  return bindings.map(binding => ({
    binding,
    assignment: assignments.find(entry => entry?.assignmentId === binding.assignmentId) ?? null,
  }));
}

function findTransportForBuilding(authoritative, buildingId) {
  return array(authoritative?.buildingStockTransportReservations).filter(row =>
    row.state === 'ACTIVE' && row.jobId && (row.sourceBuildingId === buildingId || row.targetBuildingId === buildingId));
}

function findHomeAssignment(authoritative, personId) {
  return array(authoritative?.residentHousingAssignment?.assignments)
    .find(entry => entry?.personId === personId || entry?.residentId === personId || entry?.unitId === personId) ?? null;
}

function findWorkforceForPerson(authoritative, personId) {
  return array(authoritative?.workforceAssignments)
    .find(entry => entry?.personId === personId) ?? null;
}

function findCarrier(authoritative, personId) {
  const units = authoritative?.domains?.units;
  if (!units || typeof units.get !== 'function') return null;
  return units.get(personId)?.carrier ?? null;
}

function findTransportForPerson(authoritative, personId) {
  const bindings = array(authoritative?.carrierBindings).filter(entry => entry?.unitId === personId);
  const executions = array(authoritative?.transportExecutions);
  return bindings.map(binding => ({
    binding,
    execution: executions.find(entry => entry?.jobId === binding.jobId && entry?.unitId === personId) ?? null,
  }));
}

function buildingProjection(selected, authoritative) {
  const scene = projectWoodcuttingView(authoritative);
  const hut = scene?.huts.get(selected.id);
  const hq = scene && selected.definitionId === 'HQ';
  const medium = selected.definitionId === 'HOUSE_MIDDLE';
  const incoming = medium && authoritative.domains.buildings.get(selected.id)?.incomingResident;
  const invitation = medium && canInviteResident(authoritative, selected.id);
  const construction = findConstruction(authoritative, selected.id);
  const housing = findHousing(authoritative, selected.id);
  const workforce = findWorkforceForBuilding(authoritative, selected.id);
  const transport = findTransportForBuilding(authoritative, selected.id);

  const constructionState = construction?.state ?? null;
  const primaryStatus = constructionState && constructionState !== 'COMPLETED'
    ? constructionState
    : selected.visibleState ?? housing?.status ?? workforce[0]?.assignment?.availability ?? null;

  const details = [];
  if (hut?.ready && hut.forester) details.push(hut.growth.label, hut.staffed ? 'Förster zugewiesen' : 'Arbeitsplatz frei');
  else if (hut?.huntingGoods) details.push(hut.staffed ? 'Jäger zugewiesen' : 'Arbeitsplatz frei');
  else if (hut?.ready) details.push(hut.staffed ? hut.worker + ' zugewiesen' : 'Arbeitsplatz frei', `${hut.goods} vor Ort ${hut.stored}`, `An das Rathaus geliefert ${hut.delivered}`);
  const received = scene?.arrivals.get(selected.id + '/wood') ?? 0;
  if (hq) details.push(`Holz geliefert ${received}`, `Fleisch geliefert ${scene.arrivals.get(selected.id + '/meat') ?? 0}`,
    `Fell geliefert ${scene.arrivals.get(selected.id + '/pelt') ?? 0}`, `Fisch geliefert ${scene.arrivals.get(selected.id + '/fish') ?? 0}`, `Stein geliefert ${scene.arrivals.get(selected.id + '/stone') ?? 0}`);
  if (construction) details.push(`Baufortschritt ${Math.round(Number(construction.progress ?? 0) * 100)}%`);
  if (housing) details.push(`Wohnen ${housing.occupancy}/${housing.capacity}`);
  if (workforce.length) details.push(`Arbeitskräfte ${workforce.length}`);
  if (transport.length) details.push(`Transportaufträge ${transport.length}`);

  return deepFreeze({
    kind: 'building',
    id: selected.id,
    title: hut ? hut.name : hq ? 'Rathaus' : definitionLabel(selected.definitionId),
    definitionId: selected.definitionId ?? null,
    primaryStatus,
    canInviteResident: invitation,
    transportControl: scene ? projectTransportControl(authoritative, selected.id) : null,
    production: hut?.production,
    stoneDeposit: hut?.stoneDeposit,
    fishingGround: hut?.fishingGround,
    huntingGoods: hut?.huntingGoods,
    wildlife: hut?.wildlife,
    primaryStatusLabel: incoming ? 'Auf dem Weg' : invitation ? 'Einzug möglich'
      : medium && housing?.occupancy ? 'Bewohnt' : hut?.action ?? lifecycleLabel(primaryStatus) ?? 'Ausgewählt',
    blockingReason: null,
    metric: hut?.ready && hut.forester ? `${hut.growth.growing} im Wachstum`
      : hut?.huntingGoods ? null
      : hut?.ready ? `${hut.stored} ${hut.goods} am Lager` : hq ? scene.housingLabel : housing ? `Wohnen ${housing.occupancy}/${housing.capacity}`
      : construction ? `Bau ${Math.round(Number(construction.progress ?? 0) * 100)}%`
        : null,
    details,
    sourcePresence: {
      selection: true,
      construction: construction != null,
      housing: housing != null,
      workforce: workforce.length,
      transport: transport.length,
    },
  });
}

function personProjection(selected, authoritative) {
  const scene = projectWoodcuttingView(authoritative);
  const actor = scene?.persons.get(selected.id);
  const profession = professionView(authoritative, selected.id);
  const hut = scene?.huts.get(actor?.workplaceId);
  const home = findHomeAssignment(authoritative, selected.id);
  const workforce = findWorkforceForPerson(authoritative, selected.id);
  const carrier = findCarrier(authoritative, selected.id);
  const transport = findTransportForPerson(authoritative, selected.id);
  const movement = authoritative?.carrierMovementEvidence?.unitId === selected.id
    ? authoritative.carrierMovementEvidence
    : null;

  const primaryStatus = movement?.state ?? workforce?.availability ?? carrier?.state ?? selected.visibleState ?? null;
  const details = [];
  if (home) details.push('Wohnplatz zugewiesen');
  if (workforce?.availability) details.push(`Arbeit ${lifecycleLabel(workforce.availability)}`);
  if (carrier?.state) details.push(`Träger ${lifecycleLabel(carrier.state)}`);
  if (transport.length) details.push(`Transport ${transport.length}`);

  return deepFreeze({
    kind: 'person',
    id: selected.id,
    profession,
    transportControl: hut ? projectTransportControl(authoritative, actor.workplaceId) : null,
    production: hut?.production,
    stoneDeposit: hut?.stoneDeposit,
    fishingGround: hut?.fishingGround,
    huntingGoods: hut?.huntingGoods,
    wildlife: hut?.wildlife,
    title: profession?.label ?? SPECIALIST_NAMES[actor?.role] ?? 'Bewohner',
    definitionId: null,
    primaryStatus,
    primaryStatusLabel: actor?.action ?? profession?.status ?? lifecycleLabel(primaryStatus) ?? 'Ausgewählt',
    blockingReason: null,
    metric: profession ? null : carrier?.state ? `Träger · ${lifecycleLabel(carrier.state)}`
      : workforce?.availability ? `Arbeit · ${lifecycleLabel(workforce.availability)}`
        : null,
    details,
    sourcePresence: {
      selection: true,
      home: home != null,
      workforce: workforce != null,
      carrier: carrier != null,
      transport: transport.length,
      movement: movement != null,
    },
  });
}

export function projectPlayerSelectionContextPanel({
  selectionContext,
  runtimeComposition,
  mode = PlayerSelectionContextPanelModes.PEEK,
} = {}) {
  const selected = selectionContext?.selected ?? null;
  const normalizedMode = normalizeMode(mode);
  if (!selected) {
    return deepFreeze({
      kind: 'player-selection-context-panel-projection',
      mode: normalizedMode,
      selected: null,
      presentationActions: ['CLOSE'],
    });
  }

  const authoritative = runtimeComposition?.authoritative;
  if (!authoritative?.domains) throw new TypeError('active runtime composition required');

  const projected = selected.kind === 'building'
    ? buildingProjection(selected, authoritative)
    : selected.kind === 'person'
      ? personProjection(selected, authoritative)
      : null;
  if (!projected) throw new TypeError(`unsupported Player context selection kind: ${selected.kind}`);

  return deepFreeze({
    kind: 'player-selection-context-panel-projection',
    mode: normalizedMode,
    selected: projected,
    presentationActions: ['COLLAPSE', 'EXPAND', 'CLOSE'],
  });
}

export function nextPlayerContextMode(current, direction) {
  const index = MODE_ORDER.indexOf(normalizeMode(current));
  const delta = direction === 'COLLAPSE' ? -1 : direction === 'EXPAND' ? 1 : 0;
  return MODE_ORDER[Math.max(0, Math.min(MODE_ORDER.length - 1, index + delta))];
}

function renderPanel(projection, panel) {
  if (!panel) return projection;
  const selected = projection.selected;
  panel.hidden = !selected;
  panel.setAttribute('aria-hidden', selected ? 'false' : 'true');
  panel.dataset.contextMode = projection.mode;
  renderProfessionPicker(panel, selected?.profession);
  if (!selected) return projection;

  const kind = panel.querySelector('[data-context-kind]');
  const title = panel.querySelector('[data-context-title]');
  const subtitle = panel.querySelector('[data-context-subtitle]');
  const status = panel.querySelector('[data-context-status]');
  const metric = panel.querySelector('[data-context-metric]');
  const block = panel.querySelector('[data-context-block]');
  const details = panel.querySelector('[data-context-details]');
  const technical = panel.querySelector('[data-context-technical]');
  const inviteButton = panel.querySelector('[data-context-action="INVITE_RESIDENT"]');
  if (inviteButton) inviteButton.hidden = !selected.canInviteResident;
  const control = panel.querySelector('[data-context-action="TOGGLE_PRODUCTION"]');
  if (control) {
    control.hidden = !selected.production;
    if (selected.production && control.dataset.paused !== String(selected.production.paused)) {
      control.dataset.paused = String(selected.production.paused);
      control.textContent = selected.production.paused ? 'Produktion fortsetzen' : 'Produktion pausieren';
    }
  }
  renderTransportControl(panel, selected.transportControl);
  renderStoneDeposit(panel, selected.stoneDeposit);
  renderFishingGround(panel, selected.fishingGround);
  const huntingGoods = panel.querySelector('[data-hunting-goods]');
  if (huntingGoods) {
    huntingGoods.hidden = !selected.huntingGoods;
    if (selected.huntingGoods) {
      for (const row of huntingGoods.tBodies[0].rows) {
        const { stored, inTransit, delivered } = selected.huntingGoods[row.dataset.huntGood];
        [stored, inTransit, delivered].forEach((value, index) => {
          const cell = row.cells[index + 1];
          if (cell.textContent !== String(value)) cell.textContent = String(value);
        });
      }
    }
  }
  const wildlife = panel.querySelector('[data-context-wildlife]');
  if (wildlife) {
    const info = selected.wildlife;
    wildlife.hidden = !info;
    if (info) {
      for (const key of ['fawns', 'young', 'adults', 'label']) {
        const node = wildlife.querySelector(`[data-deer="${key}"]`);
        if (node.textContent !== String(info[key])) node.textContent = info[key];
      }
      const bar = wildlife.querySelector('progress');
      bar.hidden = info.fraction === null;
      bar.value = info.fraction ?? 0;
    }
  }
  if (kind) kind.textContent = selected.profession?.name ?? (selected.kind === 'building' ? 'Gebäude' : 'Person');
  if (title) title.textContent = selected.title;
  if (subtitle) subtitle.textContent = selected.profession ? '' : selected.kind === 'building' ? (selected.definitionId ?? '') : 'Bewohner';
  if (status) status.textContent = selected.primaryStatusLabel;
  if (metric) {
    metric.textContent = selected.production?.delivery ?? selected.metric ?? '';
    metric.hidden = !metric.textContent;
  }
  if (block) {
    block.textContent = selected.blockingReason ?? '';
    block.hidden = !selected.blockingReason;
  }
  if (details) details.textContent = selected.details.join(' · ');
  if (technical) technical.textContent = selected.id;
  return projection;
}

export function createPlayerSelectionContextPanelIntegration({
  selectionController,
  placementController,
  runtime,
  panel,
  documentRef = document,
} = {}) {
  if (!selectionController?.subscribe || !selectionController?.setWorldSelectionGuard || !selectionController?.clear) {
    throw new TypeError('frozen IM-14D Selection boundary with IM-21B additive observer/guard required');
  }
  if (!placementController?.subscribe || typeof placementController.getState !== 'function') {
    throw new TypeError('frozen IM-16B Placement boundary with IM-21B additive observer required');
  }
  if (!runtime?.getActiveRuntimeComposition) throw new TypeError('current active runtime composition reader required');
  if (!(panel instanceof Element)) throw new TypeError('IM-21B Player Context Panel surface required');

  let mode = PlayerSelectionContextPanelModes.PEEK;
  let unreachableHome = null;
  let projection = projectPlayerSelectionContextPanel({
    selectionContext: selectionController.getContext(),
    runtimeComposition: runtime.getActiveRuntimeComposition(),
    mode,
  });

  const buildWorkspace = documentRef.querySelector('[data-player-workspace="build"]');
  const buildButton = documentRef.querySelector('[data-player-entry="build"]');

  function closeBuildWorkspace() {
    if (buildWorkspace && !buildWorkspace.hidden) {
      buildWorkspace.hidden = true;
      buildButton?.setAttribute('aria-expanded', 'false');
    }
  }

  function refresh({ resetMode = false } = {}) {
    if (resetMode && selectionController.getContext()?.selected) mode = PlayerSelectionContextPanelModes.PEEK;
    projection = projectPlayerSelectionContextPanel({
      selectionContext: selectionController.getContext(),
      runtimeComposition: runtime.getActiveRuntimeComposition(),
      mode,
    });
    if (projection.selected) closeBuildWorkspace();
    renderPanel(projection, panel);
    if (projection.selected?.canInviteResident && projection.selected.id === unreachableHome) {
      panel.querySelector('[data-context-status]').textContent = 'Weg versperrt';
    } else unreachableHome = null;
    return projection;
  }

  selectionController.setWorldSelectionGuard(() => placementController.getState()?.status !== 'ACTIVE');

  const unsubscribeSelection = selectionController.subscribe(event => {
    refresh({ resetMode: event.reason === 'WORLD_TAP' || event.reason === 'RESTORE' });
  });

  const unsubscribePlacement = placementController.subscribe(event => {
    if (event.state?.status === 'ACTIVE') {
      selectionController.clear();
    } else {
      refresh();
    }
  });

  const onPanelClick = event => {
    const action = event.target instanceof Element
      ? event.target.closest('[data-context-action]')?.dataset?.contextAction
      : null;
    if (!action) return;
    event.stopPropagation();
    if (action === 'SET_TRANSPORT_PRIORITY' && projection.selected?.transportControl) {
      const priority = event.target.closest('[data-transport-priority]').dataset.transportPriority;
      runtime.setTransportPriority(projection.selected.transportControl.buildingId, priority);
      refresh();
      return;
    }
    if (action === 'TOGGLE_PRODUCTION' && projection.selected?.production) {
      const { buildingId, paused } = projection.selected.production;
      runtime.setProductionPaused(buildingId, !paused);
      refresh();
      return;
    }
    if (action === 'INVITE_RESIDENT' && projection.selected?.canInviteResident) {
      const home = projection.selected.id;
      unreachableHome = runtime.inviteResident(home) ? null : home;
      refresh();
      return;
    }
    if ((action === 'SET_PROFESSION' || action === 'CANCEL_PROFESSION') && projection.selected?.profession) {
      const person = projection.selected.profession;
      const role = action === 'CANCEL_PROFESSION' ? person.role : event.target.closest('[data-profession]').dataset.profession;
      runtime.setProfession(person.id, role);
      panel.querySelector('[data-profession-picker]').open = false;
      refresh();
      return;
    }
    if (action === 'CLOSE') {
      selectionController.clear();
      return;
    }
    if (action === 'EXPAND' || action === 'COLLAPSE') {
      mode = nextPlayerContextMode(mode, action);
      refresh();
    }
  };
  panel.addEventListener('click', onPanelClick);

  const onBuildClick = () => {
    if (buildWorkspace && !buildWorkspace.hidden) selectionController.clear();
  };
  buildButton?.addEventListener('click', onBuildClick);

  refresh();

  return Object.freeze({
    kind: 'player-selection-context-panel-integration',
    getProjection: () => projection,
    getMode: () => mode,
    refresh,
    close: () => selectionController.clear(),
    capabilities: Object.freeze({
      selectionAuthority: false,
      gameplayAuthority: false,
      saveGameAuthority: false,
      inspectorAuthority: false,
      presentationStateOnly: true,
      placementSelectionArbitration: true,
    }),
    destroy() {
      unsubscribeSelection();
      unsubscribePlacement();
      panel.removeEventListener('click', onPanelClick);
      buildButton?.removeEventListener('click', onBuildClick);
      selectionController.setWorldSelectionGuard(() => true);
      panel.hidden = true;
      panel.setAttribute('aria-hidden', 'true');
    },
  });
}

export function installIM21BPlayerSelectionContextPanel() {
  if (window.IM21BPlayerSelectionContextPanel) return window.IM21BPlayerSelectionContextPanel;
  const panel = document.querySelector('[data-player-context-panel]');
  const selectionController = window.IM14DWorldSelectionContext;
  const placementController = window.IM16BPlayerPlacementInteraction;
  const runtime = window.CleanRuntime;
  if (!panel || !selectionController || !placementController || !runtime) return null;
  window.IM21BPlayerSelectionContextPanel = createPlayerSelectionContextPanelIntegration({
    selectionController,
    placementController,
    runtime,
    panel,
    documentRef: document,
  });
  return window.IM21BPlayerSelectionContextPanel;
}

if (typeof window !== 'undefined') {
  let attempts = 0;
  const installer = window.setInterval(() => {
    attempts += 1;
    if (installIM21BPlayerSelectionContextPanel() || attempts >= 100) window.clearInterval(installer);
  }, 25);
}
