// A mobile-sized sheet of frames from the project's building, character and tree atlases.
const SPRITE_INDEX = Object.freeze({ hq: 0, hut: 1, tree: 2, stump: 3, lumberjack: 4, felling: 5, carrier: 6, builder: 7, settler: 8, logs: 9, quarry: 10, rock: 11, miner: 12, stone: 13, fishhut: 14, fisher: 15, fish: 16, pond: 17, deer: 18, hunterhut: 19, hunter: 20, meat: 21 });
let sheet;
let smallHouse;

export function drawSettlementSprite(ctx, name, x, y, size) {
  if (typeof Image === 'undefined' || typeof ctx.drawImage !== 'function') return false;
  if (name === 'smallHouse') {
    if (!smallHouse) {
      smallHouse = new Image();
      smallHouse.src = new URL('../../assets/icons/buildings/b.house_small.png', import.meta.url).href;
    }
    if (!smallHouse.complete || !smallHouse.naturalWidth) return false;
    ctx.drawImage(smallHouse, x - size / 2, y - size / 2, size, size);
    return true;
  }
  if (!sheet) {
    sheet = new Image();
    sheet.src = new URL('../../assets/hunting-scene.webp', import.meta.url).href;
  }
  if (!sheet.complete || !sheet.naturalWidth) return false;
  const index = SPRITE_INDEX[name];
  ctx.drawImage(sheet, index % 4 * 96, Math.floor(index / 4) * 96, 96, 96, x - size / 2, y - size / 2, size, size);
  return true;
}
