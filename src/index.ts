import {
  RateLimiter,
  createRateLimiter,
  type RateLimiterConfig,
  type RateLimiterStrategy,
} from "./core/rate-limiter";
import { TokenBucket } from "./core/strategies/token-bucket";
import { FixedWindow } from "./core/strategies/fixed-window";
import { SlidingWindow } from "./core/strategies/sliding-window";
import { LeakyBucket } from "./core/strategies/leaky-bucket";
import { SlidingLog } from "./core/strategies/sliding-log";
import { AdaptiveRateLimiter } from "./core/strategies/adaptive-rate-limiter";
import { MemoryStorage } from "./storage/memory-storage";
import { RedisStorage } from "./storage/redis-storage";
import { SQLiteStorage } from "./storage/sqlite-storage";
import { StorageFactory } from "./storage/storage-factory";
import { createRateLimiterMiddleware } from "./middleware/bun-middleware";
import { createExpressMiddleware } from "./middleware/express-adapter";
import {
  RateLimiterError,
  RateLimitExceededError,
  StorageError,
  ConfigurationError,
  KeyGenerationError,
} from "./utils/errors";
import { Logger, LogLevel } from "./utils/logger";
import {
  generateKey,
  hashKey,
  parseIpAddress,
  formatDuration,
  exponentialBackoff,
  createCircuitBreaker,
} from "./utils/helpers";
import {
  validateRateLimiterOptions,
  validateKey,
  validateTokens,
} from "./utils/validators";
import { Metrics, metrics } from "./utils/metrics";

export {
  RateLimiter,
  createRateLimiter,
  type RateLimiterConfig,
  type RateLimiterStrategy,
} from "./core/rate-limiter";
export {
  type IRateLimiter,
  type RateLimiterOptions,
  type RateLimiterResult,
} from "./core/interfaces/IRateLimiter";
export { type IStorage } from "./core/interfaces/IStorage";

export { TokenBucket } from "./core/strategies/token-bucket";
export { FixedWindow } from "./core/strategies/fixed-window";
export { SlidingWindow } from "./core/strategies/sliding-window";
export { LeakyBucket } from "./core/strategies/leaky-bucket";
export { SlidingLog } from "./core/strategies/sliding-log";
export { AdaptiveRateLimiter } from "./core/strategies/adaptive-rate-limiter";

export { MemoryStorage } from "./storage/memory-storage";
export { RedisStorage } from "./storage/redis-storage";
export { SQLiteStorage } from "./storage/sqlite-storage";
export {
  StorageFactory,
  type StorageConfig,
  type StorageType,
} from "./storage/storage-factory";

export {
  createRateLimiterMiddleware,
  type RateLimiterMiddlewareOptions,
} from "./middleware/bun-middleware";
export {
  createExpressMiddleware,
  type ExpressMiddlewareOptions,
} from "./middleware/express-adapter";

export {
  RateLimiterError,
  RateLimitExceededError,
  StorageError,
  ConfigurationError,
  KeyGenerationError,
} from "./utils/errors";
export {
  Logger,
  LogLevel,
  type ILogger,
  type LoggerOptions,
} from "./utils/logger";
export {
  generateKey,
  hashKey,
  parseIpAddress,
  formatDuration,
  exponentialBackoff,
  createCircuitBreaker,
} from "./utils/helpers";
export {
  validateRateLimiterOptions,
  validateKey,
  validateTokens,
} from "./utils/validators";
export { Metrics, metrics, type MetricData } from "./utils/metrics";

export const presets = {
  strict: {
    windowMs: 60 * 1000,
    maxRequests: 10,
    strategy: "sliding-window" as const,
  },
  medium: {
    windowMs: 60 * 1000,
    maxRequests: 100,
    strategy: "token-bucket" as const,
  },
  relaxed: {
    windowMs: 60 * 1000,
    maxRequests: 1000,
    strategy: "fixed-window" as const,
  },
  apiStandard: {
    windowMs: 60 * 1000,
    maxRequests: 60,
    strategy: "sliding-window" as const,
  },
  burst: {
    windowMs: 5000,
    maxRequests: 50,
    strategy: "token-bucket" as const,
  },
  auth: {
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
    strategy: "fixed-window" as const,
  },
} as const;

export function createRateLimiterWithPreset(
  preset: keyof typeof presets,
  overrides?: Partial<RateLimiterConfig>
): RateLimiter {
  return createRateLimiter({
    ...presets[preset],
    ...overrides,
  });
}

export type Preset = keyof typeof presets;

export const VERSION = "1.0.0";

export default {
  RateLimiter,
  createRateLimiter,
  createRateLimiterWithPreset,
  presets,
  strategies: {
    TokenBucket,
    FixedWindow,
    SlidingWindow,
    LeakyBucket,
    SlidingLog,
    AdaptiveRateLimiter,
  },
  storage: {
    MemoryStorage,
    RedisStorage,
    SQLiteStorage,
    StorageFactory,
  },
  middleware: {
    createRateLimiterMiddleware,
    createExpressMiddleware,
  },
  utils: {
    errors: {
      RateLimiterError,
      RateLimitExceededError,
      StorageError,
      ConfigurationError,
      KeyGenerationError,
    },
    logger: {
      Logger,
      LogLevel,
    },
    helpers: {
      generateKey,
      hashKey,
      parseIpAddress,
      formatDuration,
      exponentialBackoff,
      createCircuitBreaker,
    },
    validators: {
      validateRateLimiterOptions,
      validateKey,
      validateTokens,
    },
    metrics: {
      Metrics,
      metrics,
    },
  },
  VERSION,
};
