// Minimal DOM for Node integration tests of the real player entry.
class Element {
  dataset = {};
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
}

const context = new Proxy({}, {
  get: (_, property) => property === 'measureText' ? () => ({width: 10}) : () => {},
});
class Canvas extends Element {
  clientWidth = 800;
  clientHeight = 600;
  getContext() { return context; }
  getBoundingClientRect() { return {width: 800, height: 600, left: 0, top: 0}; }
}

export const hud = Object.fromEntries(['wood', 'stone', 'fish', 'meat', 'pelt', 'gold', 'population'].map(key => ['#hud-' + key, new Element()]));
export const output = new Element();
const selectors = {
  ...hud,
  '#game-canvas': new Canvas(),
  '#runtime-status': new Element(),
  '#test-status': new Element(),
  '[data-im19g-population-housing-gold-state]': output,
};
const storage = new Map();
globalThis.Element = Element;
globalThis.HTMLCanvasElement = Canvas;
globalThis.window = {
  devicePixelRatio: 1,
  addEventListener() {},
  setInterval: () => 0,
  clearInterval() {},
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  },
};
globalThis.document = {
  readyState: 'loading',
  addEventListener() {},
  querySelector: selector => selectors[selector] ?? null,
  querySelectorAll: () => [],
};
