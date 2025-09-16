export interface IStorage {
  get(key: string): Promise<any>;
  set(key: string, value: any, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
  increment(key: string, value: number, ttlMs?: number): Promise<number>;
  decrement(key: string, value: number, ttlMs?: number): Promise<number>;
  exists(key: string): Promise<boolean>;
  expire(key: string, ttlMs: number): Promise<void>;
  ttl(key: string): Promise<number>;
  mget(keys: string[]): Promise<any[]>;
  mset(
    entries: Array<{ key: string; value: any; ttlMs?: number }>
  ): Promise<void>;
}
