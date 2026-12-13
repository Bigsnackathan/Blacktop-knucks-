// Persistent storage with a safe in-memory fallback (private windows, tests).
export class SaveManager {
  constructor(storage) {
    this.mem = new Map();
    try { this.store = storage ?? globalThis.localStorage ?? null; } catch { this.store = null; }
  }
  load(key, fallback) {
    try {
      const raw = this.store ? this.store.getItem('blacktop.' + key) : this.mem.get(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  }
  save(key, value) {
    const raw = JSON.stringify(value);
    this.mem.set(key, raw);
    try { this.store?.setItem('blacktop.' + key, raw); } catch { /* storage full or blocked */ }
  }
}
