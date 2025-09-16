// core/rate-limiter.ts

import type {
  IRateLimiter,
  RateLimiterOptions,
  RateLimiterResult,
} from "./interfaces/IRateLimiter";
import type { IStorage } from "./interfaces/IStorage";
import { TokenBucket } from "./strategies/token-bucket";
import { FixedWindow } from "./strategies/fixed-window";
import { SlidingWindow } from "./strategies/sliding-window";
import { LeakyBucket } from "./strategies/leaky-bucket";
import { SlidingLog } from "./strategies/sliding-log";
import { AdaptiveRateLimiter } from "./strategies/adaptive-rate-limiter";
import { MemoryStorage } from "../storage/memory-storage";
import {
  validateRateLimiterOptions,
  validateKey,
  validateTokens,
} from "../utils/validators";
import { Logger, LogLevel, type LoggerOptions } from "../utils/logger";
import { metrics } from "../utils/metrics";
import { RateLimitExceededError, StorageError } from "../utils/errors";

export type RateLimiterStrategy =
  | "token-bucket"
  | "fixed-window"
  | "sliding-window"
  | "leaky-bucket"
  | "sliding-log"
  | "adaptive-rate-limiter";

// Use a discriminated union for type-safe, strategy-specific options.
type BaseRateLimiterConfig = RateLimiterOptions & {
  strategy?: Exclude<RateLimiterStrategy, "adaptive-rate-limiter">;
};

type AdaptiveRateLimiterConfig = RateLimiterOptions & {
  strategy: "adaptive-rate-limiter";
  decreaseThreshold?: number;
  maxMultiplier?: number;
  minMultiplier?: number;
};

export type RateLimiterConfig = (BaseRateLimiterConfig | AdaptiveRateLimiterConfig) & {
  storage?: IStorage;
  logger?: Logger | LoggerOptions;
  enableMetrics?: boolean;
  onLimitReached?: (
    key: string,
    result: RateLimiterResult
  ) => void | Promise<void>;
  onError?: (error: Error) => void | Promise<void>;
  whitelist?:
    | string[]
    | Set<string>
    | ((key: string) => boolean | Promise<boolean>);
  blacklist?:
    | string[]
    | Set<string>
    | ((key: string) => boolean | Promise<boolean>);
};

export class RateLimiter implements IRateLimiter {
  private strategy: IRateLimiter;
  private storage: IStorage;
  private logger: Logger;
  private config: RateLimiterConfig;
  private whitelist:
    | Set<string>
    | ((key: string) => boolean | Promise<boolean>)
    | null;
  private blacklist:
    | Set<string>
    | ((key: string) => boolean | Promise<boolean>)
    | null;

  constructor(config: RateLimiterConfig) {
    validateRateLimiterOptions(config);

    this.config = config;
    this.storage = config.storage || new MemoryStorage();

    if (config.logger instanceof Logger) {
      this.logger = config.logger;
    } else if (config.logger) {
      this.logger = new Logger(config.logger);
    } else {
      this.logger = new Logger({ level: LogLevel.WARN });
    }

    this.strategy = this.createStrategy(
      config.strategy || "token-bucket",
      config,
      this.storage
    );

    this.whitelist = this.normalizeList(config.whitelist);
    this.blacklist = this.normalizeList(config.blacklist);

    this.logger.info(
      `RateLimiter initialized with ${
        config.strategy || "token-bucket"
      } strategy`
    );
  }

  /**
   * Checks if a request is allowed without consuming tokens.
   * Applies whitelist/blacklist rules before delegating to the strategy.
   */
  async check(key: string): Promise<RateLimiterResult> {
    validateKey(key);

    if (await this.isWhitelisted(key)) {
      this.logger.debug(`Key ${key} is whitelisted`);
      return {
        allowed: true,
        remaining: this.config.maxRequests,
        resetAt: new Date(Date.now() + this.config.windowMs),
        limit: this.config.maxRequests,
      };
    }

    if (await this.isBlacklisted(key)) {
      this.logger.debug(`Key ${key} is blacklisted`);
      // A check should return the denied status, not throw an error.
      return {
        allowed: false,
        remaining: 0,
        resetAt: new Date(Date.now() + this.config.windowMs),
        limit: this.config.maxRequests,
        retryAfter: Math.ceil(this.config.windowMs / 1000),
      };
    }

    // Delegate the read-only check to the underlying strategy.
    return this.strategy.check(key);
  }

  async consume(key: string, tokens: number = 1): Promise<RateLimiterResult> {
    const startTime = Date.now();

    try {
      validateKey(key);
      validateTokens(tokens);

      if (await this.isWhitelisted(key)) {
        this.logger.debug(`Key ${key} is whitelisted`);
        return {
          allowed: true,
          remaining: this.config.maxRequests,
          resetAt: new Date(Date.now() + this.config.windowMs),
          limit: this.config.maxRequests,
        };
      }

      if (await this.isBlacklisted(key)) {
        this.logger.debug(`Key ${key} is blacklisted`);
        const retryAfter = Math.ceil(this.config.windowMs / 1000);
        const result: RateLimiterResult = {
          allowed: false,
          remaining: 0,
          resetAt: new Date(Date.now() + this.config.windowMs),
          retryAfter,
          limit: this.config.maxRequests,
        };

        if (this.config.onLimitReached) {
          await this.config.onLimitReached(key, result);
        }

        throw new RateLimitExceededError({
          message: "Access denied: key is blacklisted",
          retryAfter: retryAfter,
          resetAt: result.resetAt,
          limit: this.config.maxRequests,
          remaining: 0,
        });
      }

      const result = await this.strategy.consume(key, tokens);

      if (this.config.enableMetrics) {
        const latency = Date.now() - startTime;
        metrics.recordLatency("rate_limiter.consume", latency);
        metrics.incrementCounter(
          result.allowed ? "rate_limiter.allowed" : "rate_limiter.denied"
        );
      }

      if (!result.allowed && this.config.onLimitReached) {
        await this.config.onLimitReached(key, result);
      }

      this.logger.debug(
        `Rate limit check for ${key}: ${
          result.allowed ? "allowed" : "denied"
        }, remaining: ${result.remaining}`
      );

      return result;
    } catch (error) {
      if (this.config.enableMetrics) {
        metrics.incrementCounter("rate_limiter.errors");
      }

      if (error instanceof StorageError) {
        this.logger.error("Storage error in consume", error);
        if (this.config.onError) {
          await this.config.onError(error);
        }
        throw error;
      }

      if (this.config.onError && error instanceof Error) {
        await this.config.onError(error);
      }

      throw error;
    }
  }
  
  async reset(key: string): Promise<void> {
    try {
      validateKey(key);
      await this.strategy.reset(key);
      this.logger.info(`Rate limit reset for key: ${key}`);

      if (this.config.enableMetrics) {
        metrics.incrementCounter("rate_limiter.resets");
      }
    } catch (error) {
      this.logger.error("Error resetting rate limit", error as Error);

      if (this.config.onError && error instanceof Error) {
        await this.config.onError(error);
      }

      throw error;
    }
  }

  async resetAll(): Promise<void> {
    try {
      if (typeof this.storage.clear !== "function") {
        throw new Error(
          "The configured storage does not support clearing all keys."
        );
      }
      await this.storage.clear();
      this.logger.info("All rate limits reset");

      if (this.config.enableMetrics) {
        metrics.incrementCounter("rate_limiter.reset_all");
      }
    } catch (error) {
      this.logger.error("Error resetting all rate limits", error as Error);

      if (this.config.onError && error instanceof Error) {
        await this.config.onError(error);
      }

      throw error;
    }
  }

  async addToWhitelist(key: string): Promise<void> {
    if (this.whitelist instanceof Set) {
      this.whitelist.add(key);
      this.logger.info(`Added ${key} to whitelist`);
    } else {
      throw new Error(
        "Cannot add to whitelist: whitelist is not a mutable Set"
      );
    }
  }

  async removeFromWhitelist(key: string): Promise<void> {
    if (this.whitelist instanceof Set) {
      this.whitelist.delete(key);
      this.logger.info(`Removed ${key} from whitelist`);
    } else {
      throw new Error(
        "Cannot remove from whitelist: whitelist is not a mutable Set"
      );
    }
  }

  async addToBlacklist(key: string): Promise<void> {
    if (this.blacklist instanceof Set) {
      this.blacklist.add(key);
      this.logger.info(`Added ${key} to blacklist`);
    } else {
      throw new Error(
        "Cannot add to blacklist: blacklist is not a mutable Set"
      );
    }
  }

  async removeFromBlacklist(key: string): Promise<void> {
    if (this.blacklist instanceof Set) {
      this.blacklist.delete(key);
      this.logger.info(`Removed ${key} from blacklist`);
    } else {
      throw new Error(
        "Cannot remove from blacklist: blacklist is not a mutable Set"
      );
    }
  }

  getMetrics(): Record<string, any> | null {
    if (!this.config.enableMetrics) {
      return null;
    }

    return {
      latency: metrics.getMetrics("rate_limiter.consume"),
      allowed: metrics.getCounter("rate_limiter.allowed"),
      denied: metrics.getCounter("rate_limiter.denied"),
      errors: metrics.getCounter("rate_limiter.errors"),
      resets: metrics.getCounter("rate_limiter.resets"),
      resetAll: metrics.getCounter("rate_limiter.reset_all"),
    };
  }

  private createStrategy(
    strategy: RateLimiterStrategy,
    options: RateLimiterConfig,
    storage: IStorage
  ): IRateLimiter {
    switch (strategy) {
      case "token-bucket":
        return new TokenBucket(options, storage);
      case "fixed-window":
        return new FixedWindow(options, storage);
      case "sliding-window":
        return new SlidingWindow(options, storage);
      case "leaky-bucket":
        return new LeakyBucket(options, storage);
      case "sliding-log":
        return new SlidingLog(options, storage);
      case "adaptive-rate-limiter":
        return new AdaptiveRateLimiter(options, storage);
      default:
        throw new Error(`Unknown strategy: ${strategy}`);
    }
  }

  private normalizeList(
    list?:
      | string[]
      | Set<string>
      | ((key: string) => boolean | Promise<boolean>)
  ): Set<string> | ((key: string) => boolean | Promise<boolean>) | null {
    if (!list) return null;
    if (typeof list === "function" || list instanceof Set) return list;
    return new Set(list);
  }

  private async isWhitelisted(key: string): Promise<boolean> {
    if (!this.whitelist) return false;

    if (typeof this.whitelist === "function") {
      return await this.whitelist(key);
    }

    return this.whitelist.has(key);
  }

  private async isBlacklisted(key: string): Promise<boolean> {
    if (!this.blacklist) return false;

    if (typeof this.blacklist === "function") {
      return await this.blacklist(key);
    }

    return this.blacklist.has(key);
  }

  destroy(): void {
    if (
      this.storage &&
      "destroy" in this.storage &&
      typeof this.storage.destroy === "function"
    ) {
      this.storage.destroy();
    }

    this.logger.info("RateLimiter destroyed");
  }
}

export function createRateLimiter(config: RateLimiterConfig): RateLimiter {
  return new RateLimiter(config);
}