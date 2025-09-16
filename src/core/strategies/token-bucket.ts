import type {
  IRateLimiter,
  RateLimiterOptions,
  RateLimiterResult,
} from "../interfaces/IRateLimiter";
import type { IStorage } from "../interfaces/IStorage";

interface TokenBucketData {
  tokens: number;
  lastRefill: number;
}

export class TokenBucket implements IRateLimiter {
  private storage: IStorage;
  private capacity: number;
  private refillRate: number;
  private windowMs: number;
  private keyPrefix: string;

  constructor(options: RateLimiterOptions, storage: IStorage) {
    this.storage = storage;
    this.capacity = options.maxRequests;
    this.windowMs = options.windowMs;
    // Calculate how many tokens are generated per second
    this.refillRate = this.capacity / (this.windowMs / 1000);
    this.keyPrefix = options.keyPrefix || "token_bucket:";
  }

  /**
   * (Private) Fetches the bucket and calculates its current state with refilled tokens.
   * This is a read/simulation step and does NOT save to storage.
   */
  private async _getRefilledState(key: string): Promise<TokenBucketData> {
    const now = Date.now();
    const bucketKey = `${this.keyPrefix}${key}`;
    let bucket: TokenBucketData | null = await this.storage.get(bucketKey);

    if (!bucket) {
      return {
        tokens: this.capacity,
        lastRefill: now,
      };
    }

    const timePassedSeconds = (now - bucket.lastRefill) / 1000;
    const tokensToAdd = timePassedSeconds * this.refillRate;
    
    // Return a new object representing the calculated state
    return {
      tokens: Math.min(this.capacity, bucket.tokens + tokensToAdd),
      lastRefill: now,
    };
  }
  
  /**
   * Checks if a request is allowed without consuming tokens. Read-only.
   */
  async check(key: string): Promise<RateLimiterResult> {
    const now = Date.now();
    const bucket = await this._getRefilledState(key);
    const tokensToCheck = 1; // Check is for a single token

    if (bucket.tokens >= tokensToCheck) {
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens - tokensToCheck),
        resetAt: new Date(now + this.windowMs), // General reset time
        limit: this.capacity,
      };
    } else {
      const tokensNeeded = tokensToCheck - bucket.tokens;
      const timeToWaitMs = (tokensNeeded / this.refillRate) * 1000;
      return {
        allowed: false,
        remaining: Math.floor(bucket.tokens),
        resetAt: new Date(now + timeToWaitMs),
        retryAfter: Math.ceil(timeToWaitMs / 1000),
        limit: this.capacity,
      };
    }
  }

  /**
   * Consumes tokens for a given key. Write operation.
   */
  async consume(key: string, tokens: number = 1): Promise<RateLimiterResult> {
    const now = Date.now();
    const bucketKey = `${this.keyPrefix}${key}`;
    const bucket = await this._getRefilledState(key);

    if (bucket.tokens >= tokens) {
      // If there are enough tokens, consume them and update the storage.
      bucket.tokens -= tokens;
      await this.storage.set(bucketKey, bucket, this.windowMs);

      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        resetAt: new Date(now + this.windowMs), // General reset time
        limit: this.capacity,
      };
    }

    // If there are not enough tokens, we still save the refilled state.
    await this.storage.set(bucketKey, bucket, this.windowMs);

    const tokensNeeded = tokens - bucket.tokens;
    const timeToWaitMs = (tokensNeeded / this.refillRate) * 1000;

    return {
      allowed: false,
      remaining: Math.floor(bucket.tokens),
      resetAt: new Date(now + timeToWaitMs),
      retryAfter: Math.ceil(timeToWaitMs / 1000),
      limit: this.capacity,
    };
  }

  async reset(key: string): Promise<void> {
    await this.storage.delete(`${this.keyPrefix}${key}`);
  }
}