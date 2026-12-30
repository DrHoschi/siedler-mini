import { projectStoneDeposit } from './stone-deposit-view.js';
import { projectFishingGround } from './fish-stock-view.js';
import { fishStockOf } from '../domain/fish-stock.js';
import { projectHuntingGround } from './wildlife-view.js';
import { isLivingDeer } from '../domain/wildlife.js';
import { RESIDENTIAL_SITES } from '../domain/residential-sites.js';
import { WORKPLACES } from '../domain/construction-sites.js';
import { isProductionPaused } from '../domain/production-control.js';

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

const HUNTER_ACTIONS = Object.freeze({
  TO_GAME: 'Jäger geht zum Reh', HUNTING: 'Jäger jagt ein ausgewachsenes Reh',
  RETURNING: 'Jäger bringt Fleisch und Fell zur Hütte', IDLE: 'Jäger wartet auf Wild im Arbeitsbereich',
});

const SITE_LABELS = {
  FORESTER: ['Försterhütte', '', {
    TO_SITE: 'Förster geht zur Pflanzstelle', PLANTING: 'Förster pflanzt einen Baum',
    RETURNING: 'Förster geht zur Hütte', IDLE: 'Keine freie Pflanzstelle erreichbar',
  }],
  WOODCUTTER: ['Holzfällerhütte', 'Holz', WORKER_ACTIONS],
  QUARRY: ['Steinbruch', 'Stein', QUARRY_ACTIONS],
  FISHER: ['Fischerhütte', 'Fisch', FISHER_ACTIONS],
  HUNTER: ['Jägerhütte', 'Fleisch', HUNTER_ACTIONS],
};

export function transportBuildingName(type) {
  return type === 'HQ' ? 'Rathaus' : RESIDENTIAL_SITES[type]?.name ?? SITE_LABELS[type]?.[0] ?? 'Gebäude';
}

export const SPECIALIST_NAMES = Object.freeze({
  CARRIER: 'Träger', BUILDER: 'Bauarbeiter', LUMBERJACK: 'Holzfäller',
  QUARRY_WORKER: 'Steinbrucharbeiter', FISHER: 'Fischer', HUNTER: 'Jäger', FORESTER: 'Förster',
});

function projectTransport(owners) {
  const jobs = owners.domains.jobs.snapshot().items;
  const demands = owners.resourceDemands.rawSnapshot().items;
  const claims = owners.resourceClaims.snapshot().items;
  const executions = new Map(owners.transportExecutions.map(row => [row.jobId, row]));
  const flows = new Map(), arrivals = new Map(), cargo = new Map();
  for (const reservation of owners.buildingStockTransportReservations) {
    const job = jobs[reservation.jobId];
    const metadata = demands[job?.demandId]?.metadata;
    if (!job || !metadata) continue;
    const execution = executions.get(job.id);
    const carrying = ['PICKED_UP', 'TO_DROPOFF', 'DELIVERED'].includes(execution?.state);
    const resource = owners.resourceState.getDefinition(job.definitionId)?.technicalName;
    if (carrying) cargo.set(execution.unitId, resource);
    if (metadata.source !== 'IM-36_SETTLED_OUTPUT_HQ_DELIVERY' || !['harvest-tree:', 'extract-stone:', 'catch-fish:', 'hunt-deer:'].some(prefix => metadata.settlementId?.startsWith(prefix))) continue;
    // A lodge can have two different loads in transit, even on the same step.
    const source = reservation.sourceBuildingId + '/' + resource;
    if (!flows.has(source)) flows.set(source, { delivered: 0, inTransit: 0, collecting: false });
    const flow = flows.get(source);
    if (reservation.state === 'RELEASED' && job.status === 'RELEASED' && claims[job.claimId]?.state === 'CONSUMED') {
      flow.delivered += job.amount;
      const key = job.targetId + '/' + resource;
      arrivals.set(key, (arrivals.get(key) ?? 0) + job.amount);
    } else if (reservation.state === 'ACTIVE' && execution) {
      if (carrying) flow.inTransit += job.amount;
      else flow.collecting = true;
    }
  }
  return { flows, arrivals, cargo };
}

// Authoritative stock remains reserved at the source until delivery. For the
// physical view, subtract only loads already picked up by a carrier.
function projectGoods(owners, types, flows, buildingId, resource) {
  const resourceId = types.find(type => type.technicalName === resource)?.id;
  const quantity = owners.buildingStocks.find(stock =>
    stock.buildingId === buildingId && stock.resourceTypeId === resourceId)?.quantity ?? 0;
  const { delivered = 0, inTransit = 0, collecting = false } = flows.get(buildingId + '/' + resource) ?? {};
  return { stored: Math.max(0, quantity - inTransit), inTransit, delivered, collecting };
}

// A fresh projection always describes the current composition, including a restored save.
export function projectWoodcuttingView(owners) {
  const units = Object.values(owners.domains.units.snapshot().items);
  if (!units.some(unit => unit.residentOrigin === 'NEW_GAME_FOUNDER')) return null;
  const entities = owners.world.snapshot().entities;
  const trees = Object.values(entities).filter(entity => entity.kind === 'tree' || entity.kind === 'outcrop' || entity.kind === 'pond' || isLivingDeer(entity))
    .map(entity => entity.kind === 'pond' && entity.fishStock === undefined ? { ...entity, fishStock: fishStockOf(entity) } : entity);
  const transport = projectTransport(owners);
  const persons = new Map(units.map(unit => {
    const role = owners.workforceProfiles.find(profile => profile.personId === unit.id)?.specialization;
    const site = Object.values(WORKPLACES).find(site => site.worker === role);
    const work = site && unit[site.activity];
    const phase = work?.phase;
    const carrying = phase === 'RETURNING' ? site.resource : transport.cargo.get(unit.id);
    const delivery = role === 'CARRIER' && (carrying === 'meat' || carrying === 'pelt');
    const action = delivery ? `Träger bringt ${carrying === 'meat' ? 'Fleisch' : 'Fell'} zum Rathaus`
      : site && SITE_LABELS[site.building][2][phase];
    return [unit.id, { role, phase, action, workplaceId: work?.buildingId, carrying, carryingPelt: role === 'HUNTER' && phase === 'RETURNING' }];
  }));
  const types = Object.values(owners.resourceState.definitionSnapshot().items);
  const houses = new Map();
  const huts = new Map();
  const buildings = Object.values(owners.domains.buildings.snapshot().items);
  for (const building of buildings) {
    const site = WORKPLACES[building.identity?.definitionId];
    const residence = RESIDENTIAL_SITES[building.identity?.definitionId];
    if (residence) {
      const progress = owners.constructionProgress.find(row => row.buildingId === building.id);
      const deliveredMaterial = resource => {
        const type = types.find(type => type.technicalName === resource);
        return owners.buildingStocks.find(stock => stock.buildingId === building.id && stock.resourceTypeId === type?.id)?.quantity ?? 0;
      };
      houses.set(building.id, { ...residence, materialLabel: `Holz ${deliveredMaterial('wood')}/${residence.cost.wood} · Stein ${deliveredMaterial('stone')}/${residence.cost.stone}`, ready: progress?.state === 'COMPLETED', progress: progress?.progress ?? 0 });
    }
    if (!site) continue;
    const id = building.id;
    const [name, goods, actions] = SITE_LABELS[site.building];
    const worker = SPECIALIST_NAMES[site.worker];
    const activity = site.activity;
    const progress = owners.constructionProgress.find(row => row.buildingId === id);
    const ready = progress?.state === 'COMPLETED';
    const specialist = units.find(unit => unit[activity]?.buildingId === id);
    const work = specialist?.[activity];
    const primary = projectGoods(owners, types, transport.flows, id, site.resource);
    const { stored, delivered } = primary;
    const hunting = site.building === 'HUNTER';
    const pelt = hunting && ready ? projectGoods(owners, types, transport.flows, id, site.secondaryResource) : null;
    const huntingGoods = pelt ? { meat: primary, pelt } : null;
    const carrying = primary.inTransit || pelt?.inTransit;
    const collecting = primary.collecting || pelt?.collecting;
    let action;
    if (!ready) {
      const builder = owners.workforceBindings.some(binding => binding.buildingId === id);
      action = site.cost.stone ? 'Baustelle wartet auf Holz und Stein' : 'Baustelle wartet auf Bauholz';
      if (builder) action = 'Bauarbeiter geht zur Baustelle';
      if (progress?.progress > 0) action = `Bauarbeiter baut · ${Math.round(progress.progress * 100)} %`;
    } else if (work?.blocked) {
      action = 'Weg zur Försterhütte versperrt';
    } else if (carrying) {
      action = primary.inTransit && pelt?.inTransit ? 'Fleisch und Fell unterwegs'
        : `Träger bringt ${primary.inTransit ? goods : 'Fell'} zum Rathaus`;
    } else if (collecting) {
      action = primary.collecting && pelt?.collecting ? 'Träger holen Fleisch und Fell ab'
        : `Träger holt ${primary.collecting ? goods : 'Fell'} ab`;
    } else if (stored || pelt?.stored) {
      action = stored && pelt?.stored ? 'Fleisch und Fell liegen bereit' : `${stored ? goods : 'Fell'} liegt zur Abholung bereit`;
    } else {
      action = actions[work?.phase] ?? `Wartet auf freien ${worker}`;
    }
    const forester = site.building === 'FORESTER';
    let growth;
    if (forester) {
      const planted = trees.filter(tree => tree.plantedAtHut === id);
      const saplings = planted.filter(tree => tree.state === 'SAPLING').length;
      const young = planted.filter(tree => tree.state === 'YOUNG').length;
      const mature = planted.filter(tree => tree.state === 'STANDING').length;
      growth = { growing: saplings + young, label: `Setzlinge ${saplings} · Jungbäume ${young} · Reif ${mature}` };
    }
    const wildlife = ready && hunting ? projectHuntingGround(owners, building, entities) : null;
    if (wildlife && !wildlife.adults && (wildlife.fawns || wildlife.young) && work?.phase === 'IDLE' && !carrying && !collecting && !stored && !pelt?.stored) {
      action = 'Jäger wartet auf ausgewachsenes Wild';
    }
    const stoneDeposit = ready && site.building === 'QUARRY' ? projectStoneDeposit(owners, building, work, trees) : null;
    if (stoneDeposit && work?.phase === 'IDLE' && !stoneDeposit.total && !carrying && !collecting && !stored) {
      action = 'Steinbruch wartet auf ein neues Vorkommen';
    }
    const fishingGround = ready && site.building === 'FISHER' ? projectFishingGround(owners, building, work, entities, units) : null;
    const production = ready ? { buildingId: id, paused: isProductionPaused(building) } : null;
    if (production?.paused) {
      if (carrying || collecting || work?.phase === 'RETURNING') production.delivery = action;
      action = 'Produktion pausiert';
      if (specialist) persons.get(specialist.id).action = action;
    } else if (fishingGround?.status) {
      action = fishingGround.status;
      if (specialist) persons.get(specialist.id).action = action;
    }
    huts.set(id, { id, ready, production, forester, growth, wildlife, fishingGround, stoneDeposit, quarry: site.building === 'QUARRY', fishery: site.building === 'FISHER', hunting,
      name, goods, worker, staffed: Boolean(work), action, stored, delivered, huntingGoods, peltStored: pelt?.stored ?? 0 });
  }
  const lodges = [...huts.values()].filter(hut => hut.hunting);
  const delivered = lodges.reduce((sum, hut) => sum + hut.delivered, 0);
  const peltsDelivered = lodges.reduce((sum, hut) => sum + (hut.huntingGoods?.pelt.delivered ?? 0), 0);
  const population = owners.populationProjection;
  const capacity = population.sources.housingStates.reduce((total, row) => total + row.capacity, 0);
  const housingLabel = `${population.occupiedHousingSlots} von ${capacity} Wohnplätzen belegt`;
  const incoming = buildings.find(building => building.incomingResident)?.incomingResident;
  const newcomer = units.find(unit => unit.residentOrigin === 'FIRST_ARRIVAL');
  const movedIn = Boolean(newcomer);
  const latest = units.find(unit => unit.residentOrigin === 'SECOND_ARRIVAL');
  const eighth = Boolean(latest);
  const latestRole = persons.get(latest?.id)?.role;
  const secondCarrier = Boolean(newcomer?.carrier);
  const carryingFish = secondCarrier && transport.cargo.get(newcomer.id) === 'fish';
  return { trees, persons, huts, houses, incoming, movedIn, eighth, latestRole, secondCarrier, carryingFish, housingLabel, delivered, peltsDelivered, arrivals: transport.arrivals };
}

export function renderWoodcuttingProgress(view, root = document) {
  const output = root.querySelector('[data-woodcutting-progress]');
  if (!output) return;
  output.hidden = !view;
  if (!view) return;
  const hut = Array.from(view.huts.values()).filter(site => site.hunting).at(-1);
  const house = Array.from(view.houses.values()).at(-1);
  const forest = Array.from(view.huts.values()).filter(site => site.forester).at(-1);
  const quarry = Array.from(view.huts.values()).filter(site => site.quarry).at(-1);
  const fishery = Array.from(view.huts.values()).filter(site => site.fishery).at(-1);
  let headline, detail;
  if (view.incoming) {
    headline = view.movedIn ? 'Der achte Siedler ist unterwegs' : 'Ein Siedler zieht zu';
    detail = view.housingLabel;
  } else if (house && !house.ready) {
    headline = house.name + ' im Bau';
    detail = house.progress > 0 ? `Bauarbeiter baut · ${Math.round(house.progress * 100)} %` : house.materialLabel;
  } else if (hut?.wildlife?.fraction != null && (!forest || (forest.ready && forest.staffed && (hut.wildlife.fawns || hut.wildlife.young)))) {
    headline = hut.wildlife.label;
    detail = hut.action;
  } else if (forest) {
    headline = forest.ready ? forest.staffed ? forest.action : 'Försterhütte frei' : 'Försterhütte im Bau';
    detail = !forest.ready ? forest.action : forest.staffed ? forest.growth.label
      : view.movedIn ? 'Unter „Siedlung“ den Beruf Förster wählen' : 'Für den ersten Zuzug ein kleines Wohnhaus bauen';
  } else if (house) {
    detail = view.housingLabel;
    if (view.eighth) {
      headline = SPECIALIST_NAMES[view.latestRole] ? 'Siedler 8 · ' + SPECIALIST_NAMES[view.latestRole] : 'Der achte Siedler ist eingezogen';
      if (view.latestRole === 'GENERAL_RESIDENT') detail = 'Unter „Siedlung“ einen Beruf wählen';
    }
    else if (view.movedIn && [...view.houses.values()].some(home => home.ready && home.sprite === 'mediumHouse')) {
      headline = 'Mittleres Wohnhaus antippen und Siedler einladen';
    } else if (view.secondCarrier) {
      headline = 'Zweiter Träger im Einsatz';
      if (view.carryingFish) detail = 'Bringt einen Fisch ins Rathaus';
    } else headline = view.movedIn ? 'Der siebte Siedler ist eingezogen' : house.name + ' fertig';
  } else if (quarry && !fishery && !hut) {
    headline = quarry.stoneDeposit?.label ?? 'Steinbruch im Bau';
    detail = quarry.stoneDeposit?.total === 0 ? 'Arbeitsbereich mit ◎ verschieben' : quarry.action;
  } else if (fishery && !hut) {
    headline = fishery.fishingGround?.label ?? 'Fischerhütte im Bau';
    detail = fishery.action;
  } else {
    headline = view.delivered || view.peltsDelivered ? `Geliefert · ${view.delivered} Fleisch · ${view.peltsDelivered} Fell`
      : hut ? 'Erste Lieferung von Fleisch und Fell' : 'Kleines Wohnhaus bauen';
    detail = hut?.action ?? 'Unter „Bauen“ das kleine Wohnhaus wählen.';
  }
  const title = output.querySelector('strong'), action = output.querySelector('span');
  if (title.textContent !== headline) title.textContent = headline;
  if (action.textContent !== detail) action.textContent = detail;
}
