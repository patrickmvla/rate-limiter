import type {
  IRateLimiter,
  RateLimiterOptions,
  RateLimiterResult,
} from "../interfaces/IRateLimiter";
import type { IStorage } from "../interfaces/IStorage";

interface FixedWindowData {
  count: number;
  windowStart: number;
}

export class FixedWindow implements IRateLimiter {
  private storage: IStorage;
  private windowMs: number;
  private maxRequests: number;
  private keyPrefix: string;

  constructor(options: RateLimiterOptions, storage: IStorage) {
    this.storage = storage;
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.keyPrefix = options.keyPrefix || "fixed_window:";
  }

  /**
   * (Private) Fetches the data for the current time window.
   * This is a read/simulation step and does NOT save to storage.
   */
  private async _getCurrentWindow(
    key: string
  ): Promise<{ windowData: FixedWindowData; windowEnd: number; now: number }> {
    const now = Date.now();
    const windowKey = `${this.keyPrefix}${key}`;
    let windowData: FixedWindowData | null = await this.storage.get(windowKey);

    const currentWindowStart = Math.floor(now / this.windowMs) * this.windowMs;

    // If there is no data or the data is from a previous window, create a new one in memory.
    if (!windowData || windowData.windowStart < currentWindowStart) {
      windowData = {
        count: 0,
        windowStart: currentWindowStart,
      };
    }

    const windowEnd = windowData.windowStart + this.windowMs;

    return { windowData, windowEnd, now };
  }

  /**
   * Checks if a request is allowed without consuming tokens. Read-only.
   */
  async check(key: string): Promise<RateLimiterResult> {
    const { windowData, windowEnd, now } = await this._getCurrentWindow(key);
    const tokensToCheck = 1; // Check is for a single token

    if (windowData.count + tokensToCheck <= this.maxRequests) {
      return {
        allowed: true,
        remaining: this.maxRequests - (windowData.count + tokensToCheck),
        resetAt: new Date(windowEnd),
        limit: this.maxRequests,
      };
    } else {
      return {
        allowed: false,
        remaining: Math.max(0, this.maxRequests - windowData.count),
        resetAt: new Date(windowEnd),
        retryAfter: Math.ceil((windowEnd - now) / 1000),
        limit: this.maxRequests,
      };
    }
  }

  /**
   * Consumes tokens for a given key. Write operation.
   */
  async consume(key: string, tokens: number = 1): Promise<RateLimiterResult> {
    const { windowData, windowEnd, now } = await this._getCurrentWindow(key);
    const windowKey = `${this.keyPrefix}${key}`;

    const newCount = windowData.count + tokens;

    if (newCount <= this.maxRequests) {
      // If the request is allowed, update the count and save to storage.
      windowData.count = newCount;

      // Set the TTL to expire exactly when the window ends.
      const ttl = Math.max(0, windowEnd - now);
      await this.storage.set(windowKey, windowData, ttl);

      return {
        allowed: true,
        remaining: this.maxRequests - newCount,
        resetAt: new Date(windowEnd),
        limit: this.maxRequests,
      };
    }

    // If the request is denied, do not save to storage.
    return {
      allowed: false,
      remaining: Math.max(0, this.maxRequests - windowData.count),
      resetAt: new Date(windowEnd),
      retryAfter: Math.ceil((windowEnd - now) / 1000),
      limit: this.maxRequests,
    };
  }

  async reset(key: string): Promise<void> {
    await this.storage.delete(`${this.keyPrefix}${key}`);
  }
}
