import type { IStorage } from "../core/interfaces/IStorage";

import { Database, Statement } from "bun:sqlite";

export class SQLiteStorage implements IStorage {
  private db: Database;
  private tableName: string;
  private cleanupInterval: Timer;

  private getStmt: Statement;
  private setStmt: Statement;
  private deleteStmt: Statement;
  private clearStmt: Statement;
  private existsStmt: Statement;
  private expireStmt: Statement;
  private ttlStmt: Statement;
  private cleanupStmt: Statement;
  private msetTransaction: (
    entries: Array<{ key: string; value: any; ttlMs?: number }>
  ) => void;

  constructor(db: Database, tableName: string = "rate_limiter") {
    this.db = db;
    this.tableName = tableName;
    this.initializeTable();

    this.getStmt = this.db.query(`
      SELECT value FROM ${this.tableName} 
      WHERE key = ?1 AND (expires_at IS NULL OR expires_at > ?2)
    `);

    this.setStmt = this.db.query(`
      INSERT OR REPLACE INTO ${this.tableName} (key, value, expires_at)
      VALUES (?1, ?2, ?3)
    `);

    this.deleteStmt = this.db.query(
      `DELETE FROM ${this.tableName} WHERE key = ?1`
    );

    this.clearStmt = this.db.query(`DELETE FROM ${this.tableName}`);

    this.existsStmt = this.db.query(`
      SELECT 1 FROM ${this.tableName} 
      WHERE key = ?1 AND (expires_at IS NULL OR expires_at > ?2)
    `);

    this.expireStmt = this.db.query(`
      UPDATE ${this.tableName} SET expires_at = ?1 WHERE key = ?2
    `);

    this.ttlStmt = this.db.query(
      `SELECT expires_at FROM ${this.tableName} WHERE key = ?1`
    );

    this.cleanupStmt = this.db.query(`
      DELETE FROM ${this.tableName} 
      WHERE expires_at IS NOT NULL AND expires_at <= ?1
    `);

    this.msetTransaction = this.db.transaction((entries) => {
      for (const entry of entries) {
        const serialized =
          typeof entry.value === "string"
            ? entry.value
            : JSON.stringify(entry.value);
        const expiresAt = entry.ttlMs ? Date.now() + entry.ttlMs : null;
        this.setStmt.run(entry.key, serialized, expiresAt);
      }
    });

    this.cleanupInterval = setInterval(() => this.cleanup(), 60000);
  }

  private initializeTable(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${this.tableName} (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        expires_at INTEGER
      );
      
      CREATE INDEX IF NOT EXISTS idx_expires_at 
      ON ${this.tableName}(expires_at) 
      WHERE expires_at IS NOT NULL;
    `);
  }

  async get(key: string): Promise<any> {
    const row = this.getStmt.get(key, Date.now()) as { value: string } | null;

    if (!row) return null;

    try {
      return JSON.parse(row.value);
    } catch {
      return row.value;
    }
  }

  async set(key: string, value: any, ttlMs?: number): Promise<void> {
    const serialized =
      typeof value === "string" ? value : JSON.stringify(value);
    const expiresAt = ttlMs ? Date.now() + ttlMs : null;

    this.setStmt.run(key, serialized, expiresAt);
  }

  async delete(key: string): Promise<void> {
    this.deleteStmt.run(key);
  }

  async clear(): Promise<void> {
    this.clearStmt.run();
  }

  async increment(
    key: string,
    value: number = 1,
    ttlMs?: number
  ): Promise<number> {
    const current = (await this.get(key)) || 0;

    const newValue = (typeof current === "number" ? current : 0) + value;
    await this.set(key, newValue, ttlMs);
    return newValue;
  }

  async decrement(
    key: string,
    value: number = 1,
    ttlMs?: number
  ): Promise<number> {
    const current = (await this.get(key)) || 0;

    const newValue = (typeof current === "number" ? current : 0) - value;
    await this.set(key, newValue, ttlMs);
    return newValue;
  }

  async exists(key: string): Promise<boolean> {
    const row = this.existsStmt.get(key, Date.now());
    return !!row;
  }

  async expire(key: string, ttlMs: number): Promise<void> {
    const expiresAt = Date.now() + ttlMs;
    this.expireStmt.run(expiresAt, key);
  }

  async ttl(key: string): Promise<number> {
    const row = this.ttlStmt.get(key) as { expires_at: number | null } | null;

    if (!row) return -2;
    if (row.expires_at === null) return -1;

    const ttl = row.expires_at - Date.now();
    return ttl > 0 ? Math.ceil(ttl / 1000) : -2;
  }

  async mget(keys: string[]): Promise<any[]> {
    if (keys.length === 0) return [];

    const placeholders = keys.map(() => "?").join(",");

    const stmt = this.db.query(`
      SELECT key, value FROM ${this.tableName} 
      WHERE key IN (${placeholders}) 
      AND (expires_at IS NULL OR expires_at > ?${keys.length + 1})
    `);

    const rows = stmt.all(...keys, Date.now()) as {
      key: string;
      value: string;
    }[];

    const resultMap = new Map(
      rows.map((row) => {
        try {
          return [row.key, JSON.parse(row.value)];
        } catch {
          return [row.key, row.value];
        }
      })
    );

    return keys.map((key) => resultMap.get(key) ?? null);
  }

  async mset(
    entries: Array<{ key: string; value: any; ttlMs?: number }>
  ): Promise<void> {
    if (entries.length === 0) return;

    this.msetTransaction(entries);
  }

  private cleanup(): void {
    this.cleanupStmt.run(Date.now());
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);

    this.db.close();
  }
}
