import { drawSettlementSprite } from './settlement-sprites.js';
import { stoneStockOf } from '../domain/stone-deposit.js';

function deepFreeze(value) {
  if (value == null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function finite(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new TypeError(`${name} must be finite`);
  return number;
}

function positive(value, name) {
  const number = finite(value, name);
  if (!(number > 0)) throw new TypeError(`${name} must be > 0`);
  return number;
}

function point(position, scale, offset) {
  return {
    x: offset.x + finite(position?.x, 'position.x') * scale,
    y: offset.y + finite(position?.y, 'position.y') * scale
  };
}

function sortById(entries) {
  return [...(entries ?? [])].sort((a, b) => String(a?.id ?? '').localeCompare(String(b?.id ?? '')));
}

const ROLE_SPRITES = Object.freeze({ CARRIER: 'carrier', BUILDER: 'builder', LUMBERJACK: 'lumberjack', FORESTER: 'forester', QUARRY_WORKER: 'miner', FISHER: 'fisher', HUNTER: 'hunter' });

// Keep fish still after a catch and clear of workers on the bank.
const FISH_SLOTS = [[-0.18, -0.31], [0.19, 0.31], [0.18, 0.06], [-0.19, -0.06]];

const DEFAULT_PALETTE = Object.freeze({
  worldGround: '#334a35',
  gridCell: '#708070',
  building: '#d09a52',
  person: '#f0e7d2'
});

function color(value, fallback, name) {
  const normalized = String(value ?? fallback).trim();
  if (!normalized) throw new TypeError(`${name} required`);
  return normalized;
}

export function buildWorldRenderCommands(projection, {
  cellPixels = 32,
  offset = { x: 16, y: 16 },
  buildingSize = 18,
  personRadius = 5,
  palette = DEFAULT_PALETTE,
  woodcutting = null,
  wildlifeFocusId = null,
  fishFocusId = null,
  stoneFocusId = null
} = {}) {
  if (!projection || typeof projection !== 'object') throw new TypeError('projection required');
  if (!projection.map || projection.map.kind !== 'map') throw new TypeError('projection.map required');

  const scale = positive(cellPixels, 'cellPixels');
  const originOffset = {
    x: finite(offset?.x ?? 0, 'offset.x'),
    y: finite(offset?.y ?? 0, 'offset.y')
  };
  const bSize = positive(buildingSize, 'buildingSize');
  const pRadius = positive(personRadius, 'personRadius');
  const colors = {
    worldGround: color(palette?.worldGround, DEFAULT_PALETTE.worldGround, 'palette.worldGround'),
    gridCell: color(palette?.gridCell, DEFAULT_PALETTE.gridCell, 'palette.gridCell'),
    building: color(palette?.building, DEFAULT_PALETTE.building, 'palette.building'),
    person: color(palette?.person, DEFAULT_PALETTE.person, 'palette.person')
  };
  const commands = [];

  const widthPx = projection.map.width * scale;
  const heightPx = projection.map.height * scale;
  commands.push({ type: 'clear' });
  commands.push({
    type: 'fillRect',
    role: 'world-ground',
    fillStyle: colors.worldGround,
    x: originOffset.x,
    y: originOffset.y,
    width: widthPx,
    height: heightPx
  });

  for (const cell of sortById(projection.map.cells)) {
    const cellPoint = point(cell.world, scale, originOffset);
    commands.push({
      type: 'strokeRect',
      role: 'grid-cell',
      sourceId: cell.id,
      strokeStyle: colors.gridCell,
      x: cellPoint.x,
      y: cellPoint.y,
      width: scale,
      height: scale
    });
  }

  for (const tree of woodcutting?.trees ?? []) {
    if (tree.kind === 'pond') {
      const center = point(tree.position, scale, originOffset);
      if (tree.id === fishFocusId) {
        commands.push({ type: 'fillRect', role: 'pond-highlight', sourceId: tree.id,
          x: center.x - scale / 2, y: center.y - scale / 2, width: scale, height: scale,
          fillStyle: '#bef2cb' });
      }
      commands.push({ type: 'fillRect', role: 'pond', sourceId: tree.id,
        x: center.x - scale * 0.47, y: center.y - scale * 0.47, width: scale * 0.94, height: scale * 0.94,
        fillStyle: '#388da5', sprite: 'pond' });
      for (let i = 0; i < tree.fishStock && i < FISH_SLOTS.length; i++) {
        const [dx, dy] = FISH_SLOTS[i];
        commands.push({ type: 'fillCircle', role: 'pond-fish', sourceId: tree.id, sprite: 'pondFish',
          x: center.x + dx * scale, y: center.y + dy * scale, radius: scale * 0.16, fillStyle: '#b8e4ed' });
      }
      continue;
    }
    if (tree.kind === 'deer') {
      const sprite = tree.state === 'FAWN' ? 'fawn' : tree.state === 'YOUNG' ? 'youngDeer' : 'deer';
      const radius = scale * (sprite === 'fawn' ? 0.225 : sprite === 'youngDeer' ? 0.29 : 0.36);
      const center = point(tree.position, scale, originOffset);
      // A subtle halo links the selected lodge's countdown to this animal.
      if (tree.id === wildlifeFocusId) {
        const y = center.y + (0.36 * scale - radius);
        commands.push({ type: 'fillCircle', role: 'wildlife-highlight',
          x: center.x, y, radius: scale * 0.37, fillStyle: 'rgba(207,239,144,.90)' });
        commands.push({ type: 'fillCircle', role: 'wildlife-highlight',
          x: center.x, y, radius: scale * 0.33, fillStyle: '#41593a' });
      }
      // Keep the hooves on the same spot as the deer grows.
      commands.push({ type: 'fillCircle', role: 'wildlife', sourceId: tree.id, sprite,
        x: center.x, y: center.y + (0.36 * scale - radius), radius, fillStyle: '#ab7950' });
      continue;
    }
    if (tree.kind === 'tree' && (tree.state === 'SAPLING' || tree.state === 'YOUNG')) {
      const sapling = tree.state === 'SAPLING';
      const radius = scale * (sapling ? 0.20 : 0.27);
      const center = point(tree.position, scale, originOffset);
      // The base of the trunk stays put as the crown grows.
      commands.push({
        type: 'fillCircle', role: 'tree', sourceId: tree.id, sprite: sapling ? 'sapling' : 'youngTree',
        x: center.x, y: center.y + 0.41 * scale - radius, radius,
        fillStyle: sapling ? '#c1e86f' : '#89b643',
      });
      continue;
    }
    if (tree.kind === 'outcrop') {
      const center = point(tree.position, scale, originOffset);
      const stock = stoneStockOf(tree);
      // The bottom edge stays fixed through all five cuts, including the final rubble.
      const radius = scale * (stock ? 0.11 + 0.06 * stock : 0.14);
      if (tree.id === stoneFocusId) {
        commands.push({ type: 'fillRect', role: 'outcrop-highlight', sourceId: tree.id,
          x: center.x - scale / 2, y: center.y - scale / 2, width: scale, height: scale,
          fillStyle: '#ffdc93' });
        commands.push({ type: 'fillRect', role: 'outcrop-ground',
          x: center.x - scale * 0.46, y: center.y - scale * 0.46, width: scale * 0.92, height: scale * 0.92,
          fillStyle: '#49583c' });
      }
      commands.push({ type: 'fillCircle', role: 'outcrop', sourceId: tree.id, sprite: stock ? 'rock' : 'rubble',
        x: center.x, y: center.y + 0.41 * scale - radius, radius, fillStyle: stock ? '#938e84' : '#655e4d' });
      continue;
    }
    const standing = tree.state === 'STANDING' || tree.state === 'AVAILABLE';
    commands.push({
      type: 'fillCircle', role: 'tree', sourceId: tree.id, sprite: standing ? 'tree' : 'stump',
      ...point(tree.position, scale, originOffset), radius: scale * (standing ? 0.41 : 0.19),
      fillStyle: standing ? '#4e873e' : '#a07b4c',
    });
  }

  const stockMarks = [], pauseMarks = [];
  for (const building of sortById(projection.buildings)) {
    const buildingPoint = point(building.position, scale, originOffset);
    const hut = woodcutting?.huts.get(building.id);
    const house = woodcutting?.houses?.get(building.id);
    const sprite = woodcutting && (building.definitionId === 'HQ' ? 'hq' : house?.ready ? house.sprite : hut?.ready ? (hut.forester ? 'foresterhut' : hut.hunting ? 'hunterhut' : hut.fishery ? 'fishhut' : hut.quarry ? 'quarry' : 'hut') : null);
    const size = woodcutting ? scale * 0.92 : bSize;
    if (hut?.production?.paused) {
      const x = buildingPoint.x - size * 0.28, y = buildingPoint.y + size * 0.27;
      pauseMarks.push({ type: 'fillCircle', role: 'production-paused', sourceId: building.id,
        x, y, radius: scale * 0.19, fillStyle: '#ffdc93' });
      for (const dx of [-0.08, 0.02]) {
        pauseMarks.push({ type: 'fillRect', role: 'pause-bar', x: x + scale * dx, y: y - 0.09 * scale,
          width: scale * 0.06, height: scale * 0.18, fillStyle: '#362d1b' });
      }
    }
    commands.push({
      type: 'fillRect',
      role: 'building',
      sourceId: building.id,
      visibleState: building.visibleState ?? null,
      ...(sprite ? { sprite } : {}),
      ...((hut && !hut.ready) || (house && !house.ready) ? { constructionSite: true } : {}),
      fillStyle: colors.building,
      x: buildingPoint.x - size / 2,
      y: buildingPoint.y - size / 2,
      width: size,
      height: size
    });
    if (hut?.localStock) {
      for (const [resource, { stored }] of Object.entries(hut.localStock.goods)) {
        if (!stored) continue;
        const dx = hut.hunting ? (resource === 'meat' ? -0.3 : 0.3) : -0.22;
        stockMarks.push({
          type: 'fillCircle', role: 'stockpile', sprite: resource === 'wood' ? 'logs' : resource,
          sourceId: building.id, amount: stored, full: stored >= hut.localStock.capacity,
          x: buildingPoint.x + scale * dx, y: buildingPoint.y - scale * 0.36,
          radius: scale * 0.18, fillStyle: '#bb8d53',
        });
      }
    }
  }

  if (woodcutting?.incoming) {
    const visitor = point(woodcutting.incoming.position, scale, originOffset);
    commands.push({ type: 'fillCircle', role: 'incoming-resident', sprite: 'settler', x: visitor.x, y: visitor.y,
      radius: 0.24 * scale, fillStyle: colors.person });
  }
  for (const person of sortById(projection.persons)) {
    const personPoint = point(person.position, scale, originOffset);
    const actor = woodcutting?.persons.get(person.id);
    // Keep the center of construction sites and finished buildings tappable during deliveries.
    const role = actor?.role;
    if (actor && projection.buildings.some(building => {
      if (building.position.x !== person.position.x || building.position.y !== person.position.y) return false;
      return woodcutting.huts.has(building.id) || woodcutting.houses.has(building.id);
    })) {
      personPoint.x += (role === 'BUILDER' ? -0.34 : 0.34) * scale;
      personPoint.y += (role === 'CARRIER' ? -0.30 : 0.30) * scale;
    } else if (role === 'QUARRY_WORKER' && (actor.phase === 'MINING' || actor.phase === 'RETURNING')
      && woodcutting.trees.some(rock => rock.kind === 'outcrop' && rock.position.x === person.position.x && rock.position.y === person.position.y)) {
      // Work beside the rock so its changing silhouette stays visible.
      personPoint.x -= 0.32 * scale;
      personPoint.y -= 0.23 * scale;
    }
    commands.push({
      type: 'fillCircle',
      role: 'person',
      sourceId: person.id,
      visibleState: person.visibleState ?? null,
      ...(actor ? { sprite: actor.phase === 'FELLING' && !woodcutting.huts.get(actor.workplaceId)?.production?.paused
        && !woodcutting.huts.get(actor.workplaceId)?.localStock?.full
        ? 'felling' : ROLE_SPRITES[actor.role] ?? 'settler', carrying: actor.carrying } : {}),
      ...(actor?.carryingPelt ? { carryingPelt: true } : {}),
      fillStyle: colors.person,
      x: personPoint.x,
      y: personPoint.y,
      radius: actor ? 0.24 * scale : pRadius
    });
  }

  commands.push(...stockMarks, ...pauseMarks);
  return deepFreeze(commands.map(command => deepFreeze(command)));
}

// A count and an icon share one marker. The quantity is the physical count,
// even for old settlements whose stores may still exceed the new limit.
function drawStockMarker(context, { x, y, radius, sprite, amount, full }) {
  const width = radius * 3.2;
  context.save();
  context.fillStyle = full ? '#ffd47c' : '#171d22';
  if (context.roundRect) {
    context.beginPath();
    context.roundRect(x - width / 2, y - radius, width, radius * 2, radius * 0.64);
    context.fill();
  } else context.fillRect(x - width / 2, y - radius, width, radius * 2);
  drawSettlementSprite(context, sprite, x - radius * 0.62, y, radius * 1.86);
  context.fillStyle = full ? '#33230d' : '#fff4d9';
  context.font = 'bold ' + Math.round(radius * 1.55) + 'px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(amount), x + radius * 0.72, y + radius * 0.08, radius * 1.28);
  context.restore();
}

function requireContext(ctx) {
  const required = ['clearRect', 'fillRect', 'strokeRect', 'beginPath', 'arc', 'fill'];
  if (!ctx || required.some(name => typeof ctx[name] !== 'function')) {
    throw new TypeError('CanvasRenderingContext2D-compatible context required');
  }
  return ctx;
}

export function executeWorldRenderCommands(ctx, commands, { width, height } = {}) {
  const context = requireContext(ctx);
  if (!Array.isArray(commands)) throw new TypeError('commands must be an array');
  const canvasWidth = finite(width ?? context.canvas?.width ?? 0, 'width');
  const canvasHeight = finite(height ?? context.canvas?.height ?? 0, 'height');

  for (const command of commands) {
    switch (command?.type) {
      case 'clear':
        context.clearRect(0, 0, canvasWidth, canvasHeight);
        break;
      case 'fillRect':
        if (command.sprite && drawSettlementSprite(context, command.sprite, command.x + command.width / 2, command.y + command.height / 2, command.width)) break;
        if (command.constructionSite) {
          context.fillStyle = '#795e40';
          context.fillRect(command.x, command.y, command.width, command.height);
          context.strokeStyle = '#e6bf77';
          context.strokeRect(command.x, command.y, command.width, command.height);
          drawSettlementSprite(context, 'logs', command.x + command.width / 2, command.y + command.height / 2, command.width * 0.66);
          break;
        }
        if (command.fillStyle) context.fillStyle = command.fillStyle;
        context.fillRect(command.x, command.y, command.width, command.height);
        break;
      case 'strokeRect':
        if (command.strokeStyle) context.strokeStyle = command.strokeStyle;
        context.strokeRect(command.x, command.y, command.width, command.height);
        break;
      case 'fillCircle':
        if (command.role === 'stockpile' && context.fillText) {
          drawStockMarker(context, command);
          break;
        }
        if (command.sprite && drawSettlementSprite(context, command.sprite, command.x, command.y, command.radius * 2)) {
          const { carrying, x, y, radius } = command;
          if (carrying === 'meat' || carrying === 'pelt') {
            drawSettlementSprite(context, carrying, x + radius * 0.90, y + radius * 0.20, radius * 1.35);
            if (command.carryingPelt) drawSettlementSprite(context, 'pelt', x - radius * 0.90, y + radius * 0.20, radius * 1.35);
          } else if (carrying) {
            drawSettlementSprite(context, carrying === 'wood' ? 'logs' : carrying, x + radius / 2, y + radius / 3, radius);
          }
          break;
        }
        if (command.fillStyle) context.fillStyle = command.fillStyle;
        context.beginPath();
        context.arc(command.x, command.y, command.radius, 0, Math.PI * 2);
        context.fill();
        break;
      default:
        throw new TypeError(`unsupported render command: ${command?.type}`);
    }
  }

  return commands.length;
}

export function renderProjectedWorldToCanvas(ctx, projection, options = {}) {
  const commands = buildWorldRenderCommands(projection, options);
  executeWorldRenderCommands(ctx, commands, options);
  return commands;
}
