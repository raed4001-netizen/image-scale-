/**
 * Generic Least-Recently-Used (LRU) page cache with deterministic eviction hooks
 * so multi-floor PDF projects switch pages instantaneously without leaking canvas memory.
 */
export class LruPageCache<T> {
  private maxEntries: number;
  private readonly map = new Map<number, T>();
  private readonly onEvict?: (pageIndex: number, value: T) => void;

  constructor(maxEntries = 8, onEvict?: (pageIndex: number, value: T) => void) {
    this.maxEntries = Math.max(1, maxEntries);
    this.onEvict = onEvict;
  }

  setMaxEntries(nextMax: number): void {
    this.maxEntries = Math.max(1, nextMax);
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldestVal !== undefined) {
        this.onEvict?.(oldestKey, oldestVal);
      }
    }
  }

  get size(): number {
    return this.map.size;
  }

  has(pageIndex: number): boolean {
    return this.map.has(pageIndex);
  }

  get(pageIndex: number): T | undefined {
    const val = this.map.get(pageIndex);
    if (val === undefined) return undefined;
    // Refresh recency
    this.map.delete(pageIndex);
    this.map.set(pageIndex, val);
    return val;
  }

  set(pageIndex: number, value: T): void {
    if (this.map.has(pageIndex)) {
      this.map.delete(pageIndex);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestVal = this.map.get(oldestKey);
        this.map.delete(oldestKey);
        if (oldestVal !== undefined) {
          this.onEvict?.(oldestKey, oldestVal);
        }
      }
    }
    this.map.set(pageIndex, value);
  }

  delete(pageIndex: number): boolean {
    const existing = this.map.get(pageIndex);
    if (existing === undefined) return false;
    this.map.delete(pageIndex);
    this.onEvict?.(pageIndex, existing);
    return true;
  }

  clear(): void {
    if (this.onEvict) {
      for (const [k, v] of this.map.entries()) {
        this.onEvict(k, v);
      }
    }
    this.map.clear();
  }

  keys(): number[] {
    return Array.from(this.map.keys());
  }
}
