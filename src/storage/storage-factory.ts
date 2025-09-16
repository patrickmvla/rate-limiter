import type { IStorage } from "../core/interfaces/IStorage";
import { MemoryStorage } from "./memory-storage";
import { RedisStorage } from "./redis-storage";
import { SQLiteStorage } from "./sqlite-storage";
import Redis from "ioredis";
import { Database } from "bun:sqlite";

export type StorageType = "memory" | "redis" | "sqlite";

export interface StorageConfig {
  type: StorageType;
  redis?: {
    host?: string;
    port?: number;
    password?: string;
    db?: number;
    keyPrefix?: string;
  };
  sqlite?: {
    filename?: string;
    tableName?: string;
  };
}

export class StorageFactory {
  public static create(config: StorageConfig): IStorage {
    switch (config.type) {
      case "memory":
        return new MemoryStorage();

      case "redis": {
        if (!config.redis) {
          throw new Error(
            "Redis configuration is required for redis storage type"
          );
        }

        const redisClient = new Redis({
          host: config.redis.host || "localhost",
          port: config.redis.port || 6379,
          password: config.redis.password,
          db: config.redis.db || 0,
        });

        return new RedisStorage(redisClient, config.redis.keyPrefix);
      }

      case "sqlite": {
        const filename = config.sqlite?.filename || ":memory:";
        const tableName = config.sqlite?.tableName || "rate_limiter";

        const db = new Database(filename, {
          strict: true,
        });

        db.exec("PRAGMA journal_mode = WAL;");

        return new SQLiteStorage(db, tableName);
      }

      default:
        throw new Error(`Unsupported storage type: ${(config as any).type}`);
    }
  }
}
