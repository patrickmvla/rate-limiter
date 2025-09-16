import type { IRateLimiter, RateLimiterOptions, RateLimiterResult } from '../interfaces/IRateLimiter';
import type { IStorage } from '../interfaces/IStorage';

export class SlidingLog implements IRateLimiter {
  private storage: IStorage;
  private windowMs: number;
  private maxRequests: number;
  private keyPrefix: string;

  constructor(options: RateLimiterOptions, storage: IStorage) {
    this.storage = storage;
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.keyPrefix = options.keyPrefix || 'sliding_log:';
  }

  /**
   * (Private) Fetches the log and filters out expired timestamps.
   * This is a read/simulation step and does NOT save to storage.
   */
  private async _getValidTimestamps(key: string): Promise<{ timestamps: number[], now: number }> {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    const logKey = `${this.keyPrefix}${key}`;
    
    const timestamps: number[] = await this.storage.get(logKey) || [];
    
    // Discard timestamps that are outside the current window
    const validTimestamps = timestamps.filter(ts => ts > windowStart);
    
    return { timestamps: validTimestamps, now };
  }

  /**
   * Checks if a request is allowed without consuming tokens. Read-only.
   */
  async check(key: string): Promise<RateLimiterResult> {
    const { timestamps, now } = await this._getValidTimestamps(key);
    const tokensToCheck = 1; // Check is for a single token
    
    const currentCount = timestamps.length;
    
    if (currentCount + tokensToCheck <= this.maxRequests) {
      return {
        allowed: true,
        remaining: this.maxRequests - (currentCount + tokensToCheck),
        resetAt: new Date(now + this.windowMs),
        limit: this.maxRequests,
      };
    } else {
      const oldestRelevantTimestamp = timestamps[currentCount - this.maxRequests + tokensToCheck - 1];
      const timeToWaitMs = oldestRelevantTimestamp + this.windowMs - now;
      return {
        allowed: false,
        remaining: this.maxRequests - currentCount,
        resetAt: new Date(now + timeToWaitMs),
        retryAfter: Math.ceil(timeToWaitMs / 1000),
        limit: this.maxRequests,
      };
    }
  }

  /**
   * Consumes tokens for a given key (adds timestamps to the log). Write operation.
   */
  async consume(key: string, tokens: number = 1): Promise<RateLimiterResult> {
    const { timestamps, now } = await this._getValidTimestamps(key);
    const logKey = `${this.keyPrefix}${key}`;
    
    const currentCount = timestamps.length;
    
    if (currentCount + tokens <= this.maxRequests) {
      // If allowed, add new timestamp(s) and save the updated log.
      for (let i = 0; i < tokens; i++) {
        timestamps.push(now);
      }
      
      await this.storage.set(logKey, timestamps, this.windowMs);
      
      return {
        allowed: true,
        remaining: this.maxRequests - timestamps.length,
        resetAt: new Date(now + this.windowMs),
        limit: this.maxRequests,
      };
    }
    
    // If denied, do not save. Calculate the precise retry time.
    const oldestRelevantTimestamp = timestamps[currentCount - this.maxRequests + tokens - 1];
    const timeToWaitMs = oldestRelevantTimestamp + this.windowMs - now;
    
    return {
      allowed: false,
      remaining: this.maxRequests - currentCount,
      resetAt: new Date(now + timeToWaitMs),
      retryAfter: Math.ceil(timeToWaitMs / 1000),
      limit: this.maxRequests,
    };
  }

  async reset(key: string): Promise<void> {
    await this.storage.delete(`${this.keyPrefix}${key}`);
  }
}