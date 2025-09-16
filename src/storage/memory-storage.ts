import type { IStorage } from "../core/interfaces/IStorage";

interface StoredValue {
  value: any;
  expiresAt?: number;
}

export class MemoryStorage implements IStorage {
  private store: Map<string, StoredValue> = new Map();
  private cleanupInterval: Timer;

  constructor(cleanupIntervalMs: number = 60000) {
    this.cleanupInterval = setInterval(() => this.cleanup(), cleanupIntervalMs);
  }

  async get(key: string): Promise<any> {
    const item = this.store.get(key);

    if (!item) return null;

    if (item.expiresAt && item.expiresAt < Date.now()) {
      this.store.delete(key);
      return null;
    }

    return item.value;
  }

  async set(key: string, value: any, ttlMs?: number): Promise<void> {
    const item: StoredValue = { value };

    if (ttlMs) {
      item.expiresAt = Date.now() + ttlMs;
    }

    this.store.set(key, item);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }

  async increment(
    key: string,
    value: number = 1,
    ttlMs?: number
  ): Promise<number> {
    const current = await this.get(key);
    const newValue = (current || 0) + value;
    await this.set(key, newValue, ttlMs);
    return newValue;
  }

  async decrement(
    key: string,
    value: number = 1,
    ttlMs?: number
  ): Promise<number> {
    const current = await this.get(key);
    const newValue = (current || 0) - value;
    await this.set(key, newValue, ttlMs);
    return newValue;
  }

  async exists(key: string): Promise<boolean> {
    const item = this.store.get(key);
    if (!item) return false;

    if (item.expiresAt && item.expiresAt < Date.now()) {
      this.store.delete(key);
      return false;
    }

    return true;
  }

  async expire(key: string, ttlMs: number): Promise<void> {
    const item = this.store.get(key);
    if (item) {
      item.expiresAt = Date.now() + ttlMs;
    }
  }

  async ttl(key: string): Promise<number> {
    const item = this.store.get(key);
    if (!item || !item.expiresAt) return -1;

    const ttl = item.expiresAt - Date.now();
    return ttl > 0 ? Math.ceil(ttl / 1000) : -2;
  }

  async mget(keys: string[]): Promise<any[]> {
    const results = [];
    for (const key of keys) {
      results.push(await this.get(key));
    }
    return results;
  }

  async mset(
    entries: Array<{ key: string; value: any; ttlMs?: number }>
  ): Promise<void> {
    for (const entry of entries) {
      await this.set(entry.key, entry.value, entry.ttlMs);
    }
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [key, item] of this.store.entries()) {
      if (item.expiresAt && item.expiresAt < now) {
        this.store.delete(key);
      }
    }
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.store.clear();
  }
}
