/**
 * Small in-memory cache with per-entry expiry, LRU eviction and
 * in-flight request de-duplication.
 *
 * Air-quality data only changes hourly, so caching it for a few minutes
 * removes most upstream calls and keeps the app fast and cheap to run.
 */
export class TtlCache {
  #store = new Map();
  #inflight = new Map();
  #ttlMs;
  #maxEntries;
  #now;

  /**
   * @param {{ ttlMs: number, maxEntries?: number, now?: () => number }} options
   */
  constructor({ ttlMs, maxEntries = 500, now = Date.now }) {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new TypeError('ttlMs must be a positive number');
    }
    this.#ttlMs = ttlMs;
    this.#maxEntries = maxEntries;
    this.#now = now;
  }

  get size() {
    return this.#store.size;
  }

  get(key) {
    const entry = this.#store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.#now()) {
      this.#store.delete(key);
      return undefined;
    }
    // Refresh recency so frequently used keys survive eviction.
    this.#store.delete(key);
    this.#store.set(key, entry);
    return entry.value;
  }

  set(key, value) {
    this.#store.delete(key);
    this.#store.set(key, { value, expiresAt: this.#now() + this.#ttlMs });
    while (this.#store.size > this.#maxEntries) {
      const oldestKey = this.#store.keys().next().value;
      this.#store.delete(oldestKey);
    }
    return value;
  }

  /**
   * Return the cached value or compute it once, even if many callers
   * ask for the same key at the same time.
   * @template T
   * @param {string} key
   * @param {() => Promise<T>} producer
   * @returns {Promise<T>}
   */
  async wrap(key, producer) {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    if (this.#inflight.has(key)) return this.#inflight.get(key);

    const pending = (async () => {
      try {
        return this.set(key, await producer());
      } finally {
        this.#inflight.delete(key);
      }
    })();
    this.#inflight.set(key, pending);
    return pending;
  }
}
