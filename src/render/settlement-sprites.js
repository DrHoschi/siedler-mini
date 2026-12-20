// A mobile-sized sheet of frames from the project's building, character and tree atlases.
const SPRITE_INDEX = Object.freeze({ hq: 0, hut: 1, tree: 2, stump: 3, lumberjack: 4, felling: 5, carrier: 6, builder: 7, settler: 8, logs: 9, quarry: 10, rock: 11, miner: 12, stone: 13, fishhut: 14, fisher: 15, fish: 16, pond: 17, deer: 18, hunterhut: 19, hunter: 20, meat: 21 });
const DETAIL_FRAMES = Object.freeze({ fawn: 'deer', youngDeer: 'deer', foresterhut: 'hut', forester: 'settler' });
const ICON_FILES = Object.freeze({
  smallHouse: 'buildings/b.house_small.png',
  mediumHouse: 'buildings/b.house_middle.png',
  pelt: 'resources/pelt.png',
});
let sheet;
const iconImages = new Map();

// Small, high-contrast shapes stay legible on a 40 px mobile map cell.
// Paths use the same local 32-unit square for each sprite at every zoom.
const paths = new Map();
function spritePath(outline) {
  if (!paths.has(outline)) paths.set(outline, new Path2D(outline));
  return paths.get(outline);
}
function shape(ctx, color, outline) {
  ctx.fillStyle = color;
  ctx.fill(spritePath(outline));
}

function drawSpriteDetail(ctx, name, x, y, size) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 32, size / 32);
  if (name === 'rubble') {
    shape(ctx, '#514f3c', 'M0 26L9 22L17 24L24 21L32 27L27 31H6Z');
    shape(ctx, '#898874', 'M1 26L5 20L10 21L13 27ZM15 25L19 18L25 20L27 25ZM23 29L28 25L31 28Z');
    shape(ctx, '#b7b39b', 'M2 25L5 20L10 21L6 24ZM16 23L19 18L25 20ZM12 29L15 25L20 28Z');
  } else if (name === 'pondFish') {
    // The forked tail and bright flank remain distinct at about 13 px across.
    shape(ctx, '#17445c', 'M0 12L8 16Q12 11 17 10L20 6L23 9Q29 9 32 13Q28 21 20 21L15 25L14 22L9 21L2 27L3 20Z');
    shape(ctx, '#87c2d5', 'M2 15L9 18Q14 12 21 11Q28 10 30 13Q24 21 10 19L4 24L5 19Z');
    shape(ctx, '#d6f1ed', 'M9 18Q20 11 30 13Q24 21 9 18');
    shape(ctx, '#133b4d', 'M24 12H27V15H24Z');
  } else if (name === 'sapling') {
    shape(ctx, '#543a24', 'M3 28L9 23L21 23L29 28L23 31H9Z');
    shape(ctx, '#ba8044', 'M5 27L10 23H21L25 26L14 28Z');
    shape(ctx, '#d6be61', 'M14 26V13L19 9L17 16V26Z');
    shape(ctx, '#669838', 'M16 19Q4 19 1 5Q15 4 16 19M16 14Q16 1 31 1Q29 15 16 14');
    shape(ctx, '#cef477', 'M1 5Q15 4 16 19L10 12ZM16 14Q16 1 31 1L22 7Z');
  } else if (name === 'fawn' || name === 'youngDeer') {
    // Highlights follow the existing deer frame. The spots fade with age.
    shape(ctx, '#fff0bd', 'M9 17Q11 18 12 22Q9 21 9 17ZM21 13L23 13Q23 15 19 16Z');
    shape(ctx, '#291b15', 'M19 11Q21 10 21 12L20 13L19 12Z');
    if (name === 'fawn') {
      shape(ctx, '#e58d47', 'M12 18L18 16L19 20L13 23Z');
      shape(ctx, '#fff6db', 'M12 19L13 18H15V20L14 21H12ZM16 17L17 16H19V18L18 19H16ZM15 21L17 20V22L15 23Z');
    } else {
      shape(ctx, '#ffebbe', 'M13 18H15V20H13ZM16 17H18V19H16ZM15 20H17V22H15Z');
    }
  } else if (name === 'foresterhut') {
    // Two firs beside the existing thatched hut.
    for (const [left, height] of [[22, 18], [16, 12]]) {
      ctx.save();
      ctx.translate(left, 29 - height);
      ctx.scale(height / 32, height / 32);
      shape(ctx, '#46301d', 'M8 20H12V32H8Z');
      shape(ctx, '#1c442c', 'M10 0L17 12H15L20 20H17L22 26L10 29L-2 26L3 20H0L6 12H3Z');
      shape(ctx, '#5c9138', 'M10 0L17 12L9 14L18 19L9 21L15 25L0 26L6 19H2L8 12H3Z');
      shape(ctx, '#b4d359', 'M10 0L9 10L3 12ZM9 11L7 18L1 20ZM7 19L6 24L-1 26Z');
      ctx.restore();
    }
  } else {
    // Green coat and feathered cap distinguish the forester from other settlers.
    shape(ctx, '#395e2d', 'M11 13L16 17L21 13L23 23H9Z');
    shape(ctx, '#80a947', 'M11 13L16 17L14 23H9Z');
    shape(ctx, '#314e28', 'M3 9L7 6L10 2L19 1L24 5L28 8L22 10L13 8Z');
    shape(ctx, '#769c44', 'M6 7L10 2L19 1L22 5L15 4Z');
    shape(ctx, '#dbbd54', 'M21 7L26 0H30L26 5Z');
  }
  ctx.restore();
}

export function drawSettlementSprite(ctx, name, x, y, size) {
  if (typeof Image === 'undefined' || typeof ctx.drawImage !== 'function') return false;
  if (name === 'sapling' || name === 'pondFish' || name === 'rubble') {
    drawSpriteDetail(ctx, name, x, y, size);
    return true;
  }
  if (ICON_FILES[name]) {
    if (!iconImages.has(name)) {
      const img = new Image();
      img.src = new URL('../../assets/icons/' + ICON_FILES[name], import.meta.url).href;
      iconImages.set(name, img);
    }
    const icon = iconImages.get(name);
    if (!icon.complete || !icon.naturalWidth) return false;
    ctx.drawImage(icon, x - size / 2, y - size / 2, size, size);
    return true;
  }
  if (!sheet) {
    sheet = new Image();
    sheet.src = new URL('../../assets/hunting-scene.webp', import.meta.url).href;
  }
  if (!sheet.complete || !sheet.naturalWidth) return false;
  const frame = DETAIL_FRAMES[name] ?? (name === 'youngTree' ? 'tree' : name);
  const index = SPRITE_INDEX[frame];
  if (frame === 'rock') {
    // Skip the stray line above the rock and anchor its visible base to the ground.
    const height = size * 78 / 96;
    ctx.drawImage(sheet, index % 4 * 96, Math.floor(index / 4) * 96 + 9, 96, 78,
      x - size / 2, y + size / 2 - height, size, height);
    return true;
  }
  if (frame === 'miner') {
    // Clip the opaque backing of the miner's atlas frame so it cannot hide the stone.
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2);
    ctx.scale(size / 96, size / 96);
    ctx.clip(spritePath('M39 9H59V13H64V17H68V32H64V37H68V41H72V49H77V65H72V70H68V77H64V81H68V89H52V77H48V89H31V82H36V77H31V70H27V65H23V49H27V41H31V37H36V32H31V17H35V13H39Z'));
    ctx.drawImage(sheet, index % 4 * 96, Math.floor(index / 4) * 96, 96, 96, 0, 0, 96, 96);
    ctx.restore();
    return true;
  }
  ctx.drawImage(sheet, index % 4 * 96, Math.floor(index / 4) * 96, 96, 96, x - size / 2, y - size / 2, size, size);
  if (DETAIL_FRAMES[name]) drawSpriteDetail(ctx, name, x, y, size);
  return true;
}
