import type {
  IRateLimiter,
  RateLimiterOptions,
  RateLimiterResult,
} from "../interfaces/IRateLimiter";
import type { IStorage } from "../interfaces/IStorage";

interface LeakyBucketData {
  volume: number;
  lastLeak: number;
}

export class LeakyBucket implements IRateLimiter {
  private storage: IStorage;
  private capacity: number; // The bucket's maximum volume
  private leakRate: number; // Requests processed per second
  private windowMs: number;
  private keyPrefix: string;

  constructor(options: RateLimiterOptions, storage: IStorage) {
    this.storage = storage;
    this.capacity = options.maxRequests;
    this.windowMs = options.windowMs;
    // Calculate how many requests leak out per second
    this.leakRate = this.capacity / (this.windowMs / 1000);
    this.keyPrefix = options.keyPrefix || "leaky_bucket:";
  }

  /**
   * (Private) Fetches the bucket and calculates its current volume after leaks.
   * This is a read/simulation step and does NOT save to storage.
   */
  private async _getLeakedState(key: string): Promise<LeakyBucketData> {
    const now = Date.now();
    const bucketKey = `${this.keyPrefix}${key}`;
    let bucket: LeakyBucketData | null = await this.storage.get(bucketKey);

    if (!bucket) {
      return {
        volume: 0,
        lastLeak: now,
      };
    }

    const timePassedSeconds = (now - bucket.lastLeak) / 1000;
    const leaked = timePassedSeconds * this.leakRate;
    
    // Return a new object representing the calculated state
    return {
      volume: Math.max(0, bucket.volume - leaked),
      lastLeak: now,
    };
  }

  /**
   * Checks if a request is allowed without consuming tokens. Read-only.
   */
  async check(key: string): Promise<RateLimiterResult> {
    const now = Date.now();
    const bucket = await this._getLeakedState(key);
    const tokensToCheck = 1; // Check is for a single token
    
    if (bucket.volume + tokensToCheck <= this.capacity) {
      const timeToEmptyMs = ((bucket.volume + tokensToCheck) / this.leakRate) * 1000;
      return {
        allowed: true,
        remaining: Math.floor(this.capacity - (bucket.volume + tokensToCheck)),
        resetAt: new Date(now + timeToEmptyMs),
        limit: this.capacity,
      };
    } else {
      const overflow = (bucket.volume + tokensToCheck) - this.capacity;
      const timeToSpaceMs = (overflow / this.leakRate) * 1000;
      return {
        allowed: false,
        remaining: Math.floor(this.capacity - bucket.volume),
        resetAt: new Date(now + timeToSpaceMs),
        retryAfter: Math.ceil(timeToSpaceMs / 1000),
        limit: this.capacity,
      };
    }
  }

  /**
   * Consumes tokens for a given key (adds to bucket volume). Write operation.
   */
  async consume(key: string, tokens: number = 1): Promise<RateLimiterResult> {
    const now = Date.now();
    const bucketKey = `${this.keyPrefix}${key}`;
    const bucket = await this._getLeakedState(key);

    const newVolume = bucket.volume + tokens;
    
    if (newVolume <= this.capacity) {
      // The request fits in the bucket
      bucket.volume = newVolume;
      await this.storage.set(bucketKey, bucket, this.windowMs);
      
      const timeToEmptyMs = (bucket.volume / this.leakRate) * 1000;
      
      return {
        allowed: true,
        remaining: Math.floor(this.capacity - bucket.volume),
        resetAt: new Date(now + timeToEmptyMs),
        limit: this.capacity,
      };
    }

    // The request overflows the bucket. State has changed (lastLeak), so we save.
    await this.storage.set(bucketKey, bucket, this.windowMs);

    const overflow = newVolume - this.capacity;
    const timeToSpaceMs = (overflow / this.leakRate) * 1000;
    
    return {
      allowed: false,
      remaining: Math.floor(this.capacity - bucket.volume),
      resetAt: new Date(now + timeToSpaceMs),
      retryAfter: Math.ceil(timeToSpaceMs / 1000),
      limit: this.capacity,
    };
  }

  async reset(key: string): Promise<void> {
    await this.storage.delete(`${this.keyPrefix}${key}`);
  }
}