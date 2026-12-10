// A mobile-sized sheet of frames from the project's building, character and tree atlases.
const SPRITE_INDEX = Object.freeze({ hq: 0, hut: 1, tree: 2, stump: 3, lumberjack: 4, felling: 5, carrier: 6, builder: 7, settler: 8, logs: 9, quarry: 10, rock: 11, miner: 12, stone: 13, fishhut: 14, fisher: 15, fish: 16, pond: 17, deer: 18, hunterhut: 19, hunter: 20, meat: 21 });
let sheet;
const houseImages = new Map();

export function drawSettlementSprite(ctx, name, x, y, size) {
  if (typeof Image === 'undefined' || typeof ctx.drawImage !== 'function') return false;
  if (name === 'smallHouse' || name === 'mediumHouse') {
    if (!houseImages.has(name)) {
      const img = new Image();
      const filename = name === 'smallHouse' ? 'b.house_small.png' : 'b.house_middle.png';
      img.src = new URL('../../assets/icons/buildings/' + filename, import.meta.url).href;
      houseImages.set(name, img);
    }
    const house = houseImages.get(name);
    if (!house.complete || !house.naturalWidth) return false;
    ctx.drawImage(house, x - size / 2, y - size / 2, size, size);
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
