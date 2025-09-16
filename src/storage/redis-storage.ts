import type { IStorage } from "../core/interfaces/IStorage";
import type { Redis } from "ioredis";

export class RedisStorage implements IStorage {
  private client: Redis;
  private keyPrefix: string;

  constructor(client: Redis, keyPrefix: string = "rate_limiter:") {
    this.client = client;
    this.keyPrefix = keyPrefix;
  }

  private getKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  async get(key: string): Promise<any> {
    const value = await this.client.get(this.getKey(key));
    if (!value) return null;

    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  async set(key: string, value: any, ttlMs?: number): Promise<void> {
    const serialized =
      typeof value === "string" ? value : JSON.stringify(value);
    const fullKey = this.getKey(key);

    if (ttlMs) {
      await this.client.psetex(fullKey, ttlMs, serialized);
    } else {
      await this.client.set(fullKey, serialized);
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.del(this.getKey(key));
  }

  async clear(): Promise<void> {
    const keys = await this.client.keys(`${this.keyPrefix}*`);
    if (keys.length > 0) {
      await this.client.del(...keys);
    }
  }

  async increment(
    key: string,
    value: number = 1,
    ttlMs?: number
  ): Promise<number> {
    const fullKey = this.getKey(key);
    const result = await this.client.incrby(fullKey, value);

    if (ttlMs && result === value) {
      await this.client.pexpire(fullKey, ttlMs);
    }

    return result;
  }

  async decrement(
    key: string,
    value: number = 1,
    ttlMs?: number
  ): Promise<number> {
    const fullKey = this.getKey(key);
    const result = await this.client.decrby(fullKey, value);

    if (ttlMs && result === -value) {
      await this.client.pexpire(fullKey, ttlMs);
    }

    return result;
  }

  async exists(key: string): Promise<boolean> {
    const result = await this.client.exists(this.getKey(key));
    return result === 1;
  }

  async expire(key: string, ttlMs: number): Promise<void> {
    await this.client.pexpire(this.getKey(key), ttlMs);
  }

  async ttl(key: string): Promise<number> {
    const ttl = await this.client.pttl(this.getKey(key));
    if (ttl === -2) return -2; // Key doesn't exist
    if (ttl === -1) return -1; // Key exists but has no TTL
    return Math.ceil(ttl / 1000);
  }

  async mget(keys: string[]): Promise<any[]> {
    if (keys.length === 0) return [];

    const fullKeys = keys.map((k) => this.getKey(k));
    const values = await this.client.mget(...fullKeys);

    return values.map((value) => {
      if (!value) return null;
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    });
  }

  async mset(
    entries: Array<{ key: string; value: any; ttlMs?: number }>
  ): Promise<void> {
    const pipeline = this.client.pipeline();

    for (const entry of entries) {
      const fullKey = this.getKey(entry.key);
      const serialized =
        typeof entry.value === "string"
          ? entry.value
          : JSON.stringify(entry.value);

      if (entry.ttlMs) {
        pipeline.psetex(fullKey, entry.ttlMs, serialized);
      } else {
        pipeline.set(fullKey, serialized);
      }
    }

    await pipeline.exec();
  }

  async disconnect(): Promise<void> {
    await this.client.quit();
  }
}
