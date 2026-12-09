const WORKER_ACTIONS = Object.freeze({
  TO_TREE: 'Holzfäller geht zum Baum',
  FELLING: 'Holzfäller fällt den Baum',
  RETURNING: 'Holzfäller bringt Holz zur Hütte',
  IDLE: 'Holzfäller wartet auf einen erreichbaren Baum',
});

export const SPECIALIST_NAMES = Object.freeze({
  CARRIER: 'Träger', BUILDER: 'Bauarbeiter', LUMBERJACK: 'Holzfäller',
  QUARRY_WORKER: 'Steinbrucharbeiter', FISHER: 'Fischer', HUNTER: 'Jäger',
});

function projectTransport(owners) {
  const jobs = owners.domains.jobs.snapshot().items;
  const demands = owners.resourceDemands.rawSnapshot().items;
  const claims = owners.resourceClaims.snapshot().items;
  const executions = new Map(owners.transportExecutions.map(row => [row.jobId, row]));
  const deposits = new Map(), arrivals = new Map(), shipments = new Map(), cargo = new Set();
  for (const reservation of owners.buildingStockTransportReservations) {
    const job = jobs[reservation.jobId];
    const metadata = demands[job?.demandId]?.metadata;
    if (!job || !metadata) continue;
    const execution = executions.get(job.id);
    const carrying = ['PICKED_UP', 'TO_DROPOFF', 'DELIVERED'].includes(execution?.state);
    if (carrying) cargo.add(execution.unitId);
    if (metadata.source !== 'IM-36_SETTLED_OUTPUT_HQ_DELIVERY' || !metadata.settlementId?.startsWith('harvest-tree:')) continue;
    const hutId = reservation.sourceBuildingId;
    if (reservation.state === 'RELEASED' && job.status === 'RELEASED' && claims[job.claimId]?.state === 'CONSUMED') {
      deposits.set(hutId, (deposits.get(hutId) ?? 0) + job.amount);
      arrivals.set(job.targetId, (arrivals.get(job.targetId) ?? 0) + job.amount);
    } else if (reservation.state === 'ACTIVE' && execution) {
      shipments.set(hutId, { carrying, amount: job.amount });
    }
  }
  return { deposits, arrivals, shipments, cargo };
}

// A fresh projection always describes the current composition, including a restored save.
export function projectWoodcuttingView(owners) {
  const units = Object.values(owners.domains.units.snapshot().items);
  if (!units.some(unit => unit.residentOrigin === 'NEW_GAME_FOUNDER')) return null;
  const trees = Object.values(owners.world.snapshot().entities).filter(entity => entity.kind === 'tree');
  const transport = projectTransport(owners);
  const persons = new Map(units.map(unit => [unit.id, {
    role: owners.workforceProfiles.find(profile => profile.personId === unit.id)?.specialization,
    phase: unit.woodcutting?.phase,
    action: WORKER_ACTIONS[unit.woodcutting?.phase],
    carrying: unit.woodcutting?.phase === 'RETURNING' || transport.cargo.has(unit.id),
  }]));
  const woodId = Object.values(owners.resourceState.definitionSnapshot().items).find(row => row.technicalName === 'wood')?.id;
  const huts = new Map();
  const buildings = Object.values(owners.domains.buildings.snapshot().items);
  for (const building of buildings.filter(row => row.identity?.definitionId === 'WOODCUTTER')) {
    const id = building.id;
    const progress = owners.constructionProgress.find(row => row.buildingId === id);
    const ready = progress?.state === 'COMPLETED';
    const wood = owners.buildingStocks.find(stock => stock.resourceTypeId === woodId && stock.buildingId === id)?.quantity ?? 0;
    const work = units.find(unit => unit.woodcutting?.buildingId === id)?.woodcutting;
    const shipment = transport.shipments.get(id);
    const stored = Math.max(0, wood - (shipment?.carrying ? shipment.amount : 0));
    let action;
    if (!ready) {
      const builder = owners.workforceBindings.some(binding => binding.buildingId === id);
      action = 'Baustelle wartet auf Bauholz';
      if (builder) action = 'Bauarbeiter geht zur Baustelle';
      if (progress?.progress > 0) action = `Bauarbeiter baut die Hütte · ${Math.round(progress.progress * 100)} %`;
    } else if (shipment) {
      action = shipment.carrying ? 'Träger bringt Holz zum Rathaus' : 'Träger holt Holz an der Hütte ab';
    } else if (stored) {
      action = 'Holz liegt zur Abholung bereit';
    } else {
      action = WORKER_ACTIONS[work?.phase] ?? 'Hütte wartet auf einen freien Holzfäller';
    }
    huts.set(id, { id, ready, staffed: Boolean(work), action, stored, delivered: transport.deposits.get(id) ?? 0 });
  }
  const delivered = [...transport.deposits.values()].reduce((sum, amount) => sum + amount, 0);
  return { trees, persons, huts, delivered, arrivals: transport.arrivals };
}

export function renderWoodcuttingProgress(view, root = document) {
  const output = root.querySelector('[data-woodcutting-progress]');
  if (!output) return;
  output.hidden = !view;
  if (!view) return;
  const hut = Array.from(view.huts.values()).at(-1);
  const headline = view.delivered ? `${view.delivered} Holz im Rathaus angekommen` : 'Erste Holzlieferung';
  const detail = hut?.action ?? 'Unter „Bauen“ eine Holzfällerhütte am Wald platzieren.';
  const title = output.querySelector('strong'), action = output.querySelector('span');
  if (title.textContent !== headline) title.textContent = headline;
  if (action.textContent !== detail) action.textContent = detail;
}
