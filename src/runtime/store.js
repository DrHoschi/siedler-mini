function clone(value) {
  return value == null ? value : structuredClone(value);
}

function deepFreeze(value) {
  if (value == null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

// Frozen records and arrays can be shared by every reader of one revision.
// Objects with mutable internal slots (such as Date and Map) still need a copy.
function plainData(value, visited = new WeakSet()) {
  if (value === null || typeof value !== 'object') return true;
  if (visited.has(value)) return true;
  visited.add(value);
  return (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype)
    && Object.values(value).every(child => plainData(child, visited));
}

export class Store {
  #name;
  #state;
  #shareable;

  constructor(name, initialState = {}) {
    if (!name) throw new TypeError('store name required');
    this.#name = name;
    this.#commit(initialState);
  }

  get name() { return this.#name; }

  snapshot() {
    return this.#shareable ? this.#state : deepFreeze(clone(this.#state));
  }

  replace(nextState) {
    this.#commit(nextState ?? {});
  }

  #commit(value) {
    const state = clone(value);
    this.#shareable = plainData(state);
    this.#state = this.#shareable ? deepFreeze(state) : state;
  }

  update(mutator) {
    if (typeof mutator !== 'function') throw new TypeError('mutator must be function');
    const draft = clone(this.#state);
    mutator(draft);
    this.replace(draft);
    return this.snapshot();
  }
}

export class StoreRegistry {
  #stores = new Map();

  register(store) {
    if (!(store instanceof Store)) throw new TypeError('Store instance required');
    if (this.#stores.has(store.name)) throw new Error(`duplicate store: ${store.name}`);
    this.#stores.set(store.name, store);
    return store;
  }

  get(name) { return this.#stores.get(name) ?? null; }
  names() { return Object.freeze([...this.#stores.keys()]); }
  snapshot() {
    const out = {};
    for (const [name, store] of this.#stores) out[name] = store.snapshot();
    return deepFreeze(out);
  }
}
