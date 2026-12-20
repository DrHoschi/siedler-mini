function requireRuntime(runtime) {
  if (!runtime?.populationProjection || !runtime?.goldEconomy || typeof runtime?.getActiveRuntimeComposition !== 'function') {
    throw new TypeError('IM-21A authoritative population, gold and active runtime composition sources required');
  }
  return runtime;
}

function resourceAmountByTechnicalName(runtime, technicalName) {
  const composition = runtime.getActiveRuntimeComposition();
  const resourceState = composition?.authoritative?.resourceState;
  if (!resourceState || typeof resourceState.snapshot !== 'function') {
    throw new TypeError('authoritative ResourceState snapshot required');
  }
  const owners = composition.authoritative;
  const definitions = Object.values(resourceState.definitionSnapshot().items);
  const ids = new Set(definitions.filter(value => value.technicalName === technicalName).map(value => value.id));
  const founderHousing = owners.housingCapabilities?.some(housing => housing.populationPolicy === 'NO_AUTO_POPULATION');
  if (!founderHousing) {
    // Older diagnostic saves expose loose world resources rather than the founder HQ inventory.
    return Object.values(resourceState.snapshot().resources.items).reduce((total, resource) =>
      total + (ids.has(resource.definitionId) && resource.state !== 'CONSUMED' ? resource.amount : 0), 0);
  }
  const hqs = Object.values(owners.domains.buildings.snapshot().items)
    .filter(building => building.identity?.definitionId === 'HQ');
  const hqIds = new Set(hqs.map(building => building.id));
  return owners.buildingStocks.reduce((total, stock) =>
    total + (ids.has(stock.resourceTypeId) && hqIds.has(stock.buildingId) ? stock.quantity : 0), 0);
}

function freezeViewModel({ woodAmount, stoneAmount, fishAmount, meatAmount, peltAmount, populationCount, goldBalance }) {
  return Object.freeze({
    kind: 'runtime-hud-view-model',
    woodAmount,
    meatAmount,
    peltAmount,
    fishAmount,
    stoneAmount,
    populationCount,
    goldBalance,
  });
}

export function projectRuntimeHud(runtime = window.CleanRuntime) {
  const source = requireRuntime(runtime);
  const population = source.populationProjection;
  const goldState = source.goldEconomy.snapshot();

  if (population?.kind !== 'authoritative-population-projection' || !Number.isInteger(population.count) || population.count < 0) {
    throw new TypeError('IM-19D authoritative population projection required');
  }
  if (goldState?.kind !== 'gold-economy-state' || !Number.isSafeInteger(goldState.balance) || goldState.balance < 0) {
    throw new TypeError('gold economy state source required');
  }

  return freezeViewModel({
    woodAmount: resourceAmountByTechnicalName(source, 'wood'),
    meatAmount: resourceAmountByTechnicalName(source, 'meat'),
    peltAmount: resourceAmountByTechnicalName(source, 'pelt'),
    fishAmount: resourceAmountByTechnicalName(source, 'fish'),
    stoneAmount: resourceAmountByTechnicalName(source, 'stone'),
    populationCount: population.count,
    goldBalance: goldState.balance,
  });
}

export function renderRuntimeHud(viewModel, root = document) {
  if (viewModel?.kind !== 'runtime-hud-view-model') throw new TypeError('runtime HUD view model required');
  const fields = {
    wood: [root.querySelector('#hud-wood'), viewModel.woodAmount],
    stone: [root.querySelector('#hud-stone'), viewModel.stoneAmount],
    meat: [root.querySelector('#hud-meat'), viewModel.meatAmount],
    pelt: [root.querySelector('#hud-pelt'), viewModel.peltAmount],
    fish: [root.querySelector('#hud-fish'), viewModel.fishAmount],
    gold: [root.querySelector('#hud-gold'), viewModel.goldBalance],
    population: [root.querySelector('#hud-population'), viewModel.populationCount],
  };
  for (const [name, [element, value]] of Object.entries(fields)) {
    if (!element) throw new TypeError(`runtime HUD ${name} output element required`);
    if (element.textContent !== String(value)) element.textContent = String(value);
    if (element.dataset.value !== String(value)) element.dataset.value = String(value);
  }
  return viewModel;
}

export function refreshRuntimeHud(runtime = window.CleanRuntime, root = document) {
  return renderRuntimeHud(projectRuntimeHud(runtime), root);
}

const initialViewModel = refreshRuntimeHud();

window.IM21ARuntimeHud = Object.freeze({
  project: projectRuntimeHud,
  render: renderRuntimeHud,
  refresh: refreshRuntimeHud,
  getCurrentViewModel: () => projectRuntimeHud(),
  initialViewModel,
  authority: Object.freeze({
    resourceOwner: false,
    populationOwner: false,
    goldOwner: false,
    gameplayMutation: false,
  }),
});
