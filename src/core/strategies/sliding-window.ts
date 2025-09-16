import type {
  IRateLimiter,
  RateLimiterOptions,
  RateLimiterResult,
} from "../interfaces/IRateLimiter";
import type { IStorage } from "../interfaces/IStorage";

interface SlidingWindowData {
  previousCount: number;
  previousWindowStart: number;
  currentCount: number;
  currentWindowStart: number;
}

export class SlidingWindow implements IRateLimiter {
  private storage: IStorage;
  private windowMs: number;
  private maxRequests: number;
  private keyPrefix: string;

  constructor(options: RateLimiterOptions, storage: IStorage) {
    this.storage = storage;
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.keyPrefix = options.keyPrefix || "sliding_window:";
  }

  /**
   * (Private) Fetches data, slides the window if needed, and calculates the weighted count.
   * This is a read/simulation step and does NOT save to storage.
   */
  private async _getSlidingWindowState(key: string): Promise<{ data: SlidingWindowData; totalCount: number; windowEnd: number; now: number }> {
    const now = Date.now();
    const windowKey = `${this.keyPrefix}${key}`;
    let data: SlidingWindowData | null = await this.storage.get(windowKey);

    const currentWindowStart = Math.floor(now / this.windowMs) * this.windowMs;
    const previousWindowStart = currentWindowStart - this.windowMs;

    // Initialize or update windows if necessary
    if (!data) {
      data = {
        previousCount: 0,
        previousWindowStart,
        currentCount: 0,
        currentWindowStart,
      };
    } else if (data.currentWindowStart < currentWindowStart) {
      const windowsPassed = (currentWindowStart - data.currentWindowStart) / this.windowMs;
      data.previousCount = windowsPassed > 1 ? 0 : data.currentCount;
      data.previousWindowStart = previousWindowStart;
      data.currentCount = 0;
      data.currentWindowStart = currentWindowStart;
    }

    const timeIntoWindow = now - currentWindowStart;
    const previousWindowWeight = 1 - timeIntoWindow / this.windowMs;
    const weightedPreviousCount = data.previousCount * previousWindowWeight;
    const totalCount = weightedPreviousCount + data.currentCount;
    const windowEnd = currentWindowStart + this.windowMs;

    return { data, totalCount, windowEnd, now };
  }
  
  /**
   * Checks if a request is allowed without consuming tokens. Read-only.
   */
  async check(key: string): Promise<RateLimiterResult> {
    const { totalCount, windowEnd, now } = await this._getSlidingWindowState(key);
    const tokensToCheck = 1; // Check is for a single token

    if (totalCount + tokensToCheck <= this.maxRequests) {
      return {
        allowed: true,
        remaining: Math.floor(this.maxRequests - (totalCount + tokensToCheck)),
        resetAt: new Date(windowEnd),
        limit: this.maxRequests,
      };
    } else {
      return {
        allowed: false,
        remaining: Math.floor(this.maxRequests - totalCount),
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
    const { data, totalCount, windowEnd, now } = await this._getSlidingWindowState(key);
    const windowKey = `${this.keyPrefix}${key}`;

    if (totalCount + tokens <= this.maxRequests) {
      // Request is allowed, increment the current window's count and save.
      data.currentCount += tokens;
      // Keep data for two window periods to ensure previousCount is available.
      await this.storage.set(windowKey, data, this.windowMs * 2);

      return {
        allowed: true,
        remaining: Math.floor(this.maxRequests - (totalCount + tokens)),
        resetAt: new Date(windowEnd),
        limit: this.maxRequests,
      };
    }

    // Request is denied, do not save.
    return {
      allowed: false,
      remaining: Math.max(0, Math.floor(this.maxRequests - totalCount)),
      resetAt: new Date(windowEnd),
      retryAfter: Math.ceil((windowEnd - now) / 1000),
      limit: this.maxRequests,
    };
  }

  async reset(key: string): Promise<void> {
    await this.storage.delete(`${this.keyPrefix}${key}`);
  }
}