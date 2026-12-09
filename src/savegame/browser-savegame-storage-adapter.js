export const DEFAULT_KEY = 'neue-siedler.savegame.im20e.v2';

export class BrowserSaveGameStorageAdapter {
  #storage;
  #key;
  #fallbackKey;

  constructor({ storage, key = DEFAULT_KEY, fallbackKey = null } = {}) {
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
      throw new TypeError('Storage-compatible browser storage required');
    }
    this.#storage = storage;
    this.#key = String(key || '').trim();
    this.#fallbackKey = fallbackKey;
    if (!this.#key) throw new TypeError('savegame storage key required');
  }

  read() {
    const primary = this.#storage.getItem(this.#key);
    const payload = primary ?? (this.#fallbackKey ? this.#storage.getItem(this.#fallbackKey) : null);
    return payload == null ? null : String(payload);
  }

  write(payload) {
    if (typeof payload !== 'string' || payload.length === 0) throw new TypeError('serialized savegame required');
    const previous = this.#storage.getItem(this.#key);
    try {
      this.#storage.setItem(this.#key, payload);
    } catch (error) {
      const current = this.#storage.getItem(this.#key);
      if (current !== previous) {
        if (previous == null) this.#storage.removeItem?.(this.#key);
        else this.#storage.setItem(this.#key, previous);
      }
      throw error;
    }
    return Object.freeze({ kind: 'im20e-browser-save-write', key: this.#key, bytes: payload.length });
  }

  get key() { return this.#key; }
}
