const WORKER_ACTIONS = Object.freeze({
  TO_TREE: 'Holzfäller geht zum Baum',
  FELLING: 'Holzfäller fällt den Baum',
  RETURNING: 'Holzfäller bringt Holz zur Hütte',
  IDLE: 'Holzfäller wartet auf einen erreichbaren Baum',
});

const QUARRY_ACTIONS = Object.freeze({
  TO_OUTCROP: 'Steinbrucharbeiter geht zur Steinquelle',
  MINING: 'Steinbrucharbeiter baut Stein ab',
  RETURNING: 'Steinbrucharbeiter trägt Stein zum Steinbruch',
  IDLE: 'Steinbruch wartet auf eine erreichbare Steinquelle',
});

const FISHER_ACTIONS = Object.freeze({
  TO_SHORE: 'Fischer geht ans Ufer', FISHING: 'Fischer angelt',
  RETURNING: 'Fischer bringt den Fang zur Hütte', IDLE: 'Fischer wartet am Ufer',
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
  const deposits = new Map(), arrivals = new Map(), shipments = new Map(), cargo = new Map();
  for (const reservation of owners.buildingStockTransportReservations) {
    const job = jobs[reservation.jobId];
    const metadata = demands[job?.demandId]?.metadata;
    if (!job || !metadata) continue;
    const execution = executions.get(job.id);
    const carrying = ['PICKED_UP', 'TO_DROPOFF', 'DELIVERED'].includes(execution?.state);
    if (carrying) cargo.set(execution.unitId, owners.resourceState.getDefinition(job.definitionId)?.technicalName);
    if (metadata.source !== 'IM-36_SETTLED_OUTPUT_HQ_DELIVERY' || !['harvest-tree:', 'extract-stone:', 'catch-fish:'].some(prefix => metadata.settlementId?.startsWith(prefix))) continue;
    const hutId = reservation.sourceBuildingId;
    if (reservation.state === 'RELEASED' && job.status === 'RELEASED' && claims[job.claimId]?.state === 'CONSUMED') {
      deposits.set(hutId, (deposits.get(hutId) ?? 0) + job.amount);
      const key = job.targetId + '/' + owners.resourceState.getDefinition(job.definitionId).technicalName;
      arrivals.set(key, (arrivals.get(key) ?? 0) + job.amount);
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
  const trees = Object.values(owners.world.snapshot().entities).filter(entity => entity.kind === 'tree' || entity.kind === 'outcrop' || entity.kind === 'pond');
  const transport = projectTransport(owners);
  const persons = new Map(units.map(unit => [unit.id, {
    role: owners.workforceProfiles.find(profile => profile.personId === unit.id)?.specialization,
    phase: unit.fishing?.phase ?? unit.quarrying?.phase ?? unit.woodcutting?.phase,
    action: FISHER_ACTIONS[unit.fishing?.phase] ?? QUARRY_ACTIONS[unit.quarrying?.phase] ?? WORKER_ACTIONS[unit.woodcutting?.phase],
    carrying: unit.fishing?.phase === 'RETURNING' ? 'fish' : unit.quarrying?.phase === 'RETURNING' ? 'stone' : unit.woodcutting?.phase === 'RETURNING' ? 'wood' : transport.cargo.get(unit.id),
  }]));
  const types = Object.values(owners.resourceState.definitionSnapshot().items);
  const huts = new Map();
  const buildings = Object.values(owners.domains.buildings.snapshot().items);
  for (const building of buildings.filter(row => ['QUARRY', 'WOODCUTTER', 'FISHER'].includes(row.identity?.definitionId))) {
    const id = building.id;
    const quarry = building.identity.definitionId === 'QUARRY';
    const fishery = building.identity.definitionId === 'FISHER';
    const name = fishery ? 'Fischerhütte' : quarry ? 'Steinbruch' : 'Holzfällerhütte';
    const goods = fishery ? 'Fisch' : quarry ? 'Stein' : 'Holz';
    const worker = fishery ? 'Fischer' : quarry ? 'Steinbrucharbeiter' : 'Holzfäller';
    const activity = fishery ? 'fishing' : quarry ? 'quarrying' : 'woodcutting';
    const resourceId = types.find(type => type.technicalName === (fishery ? 'fish' : quarry ? 'stone' : 'wood'))?.id;
    const progress = owners.constructionProgress.find(row => row.buildingId === id);
    const ready = progress?.state === 'COMPLETED';
    const quantity = owners.buildingStocks.find(stock => stock.resourceTypeId === resourceId && stock.buildingId === id)?.quantity ?? 0;
    const work = units.find(unit => unit[activity]?.buildingId === id)?.[activity];
    const shipment = transport.shipments.get(id);
    const stored = Math.max(0, quantity - (shipment?.carrying ? shipment.amount : 0));
    let action;
    if (!ready) {
      const builder = owners.workforceBindings.some(binding => binding.buildingId === id);
      action = quarry ? 'Baustelle wartet auf Holz und Stein' : 'Baustelle wartet auf Bauholz';
      if (builder) action = 'Bauarbeiter geht zur Baustelle';
      if (progress?.progress > 0) action = `Bauarbeiter baut · ${Math.round(progress.progress * 100)} %`;
    } else if (shipment) {
      action = shipment.carrying ? `Träger bringt ${goods} zum Rathaus` : `Träger holt ${goods} ab`;
    } else if (stored) {
      action = `${goods} liegt zur Abholung bereit`;
    } else {
      action = (fishery ? FISHER_ACTIONS : quarry ? QUARRY_ACTIONS : WORKER_ACTIONS)[work?.phase] ?? `Wartet auf freien ${worker}`;
    }
    huts.set(id, { id, ready, quarry, fishery, name, goods, worker, staffed: Boolean(work), action, stored, delivered: transport.deposits.get(id) ?? 0 });
  }
  const delivered = [...huts.values()].filter(hut => hut.fishery).reduce((sum, hut) => sum + hut.delivered, 0);
  return { trees, persons, huts, delivered, arrivals: transport.arrivals };
}

export function renderWoodcuttingProgress(view, root = document) {
  const output = root.querySelector('[data-woodcutting-progress]');
  if (!output) return;
  output.hidden = !view;
  if (!view) return;
  const hut = Array.from(view.huts.values()).filter(site => site.fishery).at(-1);
  const headline = view.delivered ? `${view.delivered} Fisch im Rathaus angekommen` : 'Erste Fischlieferung';
  const detail = hut?.action ?? 'Unter „Bauen“ eine Fischerhütte direkt neben blauem Wasser platzieren.';
  const title = output.querySelector('strong'), action = output.querySelector('span');
  if (title.textContent !== headline) title.textContent = headline;
  if (action.textContent !== detail) action.textContent = detail;
}
