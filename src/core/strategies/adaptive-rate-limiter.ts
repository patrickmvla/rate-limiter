import type {
  IRateLimiter,
  RateLimiterOptions,
  RateLimiterResult,
} from "../interfaces/IRateLimiter";
import type { IStorage } from "../interfaces/IStorage";

interface AdaptiveData {
  tokens: number;
  lastRefill: number;
  consecutiveHits: number;
  currentMultiplier: number;
}

export class AdaptiveRateLimiter implements IRateLimiter {
  private storage: IStorage;
  private baseCapacity: number;
  private windowMs: number;
  private keyPrefix: string;
  private decreaseThreshold: number;
  private maxMultiplier: number;
  private minMultiplier: number;
  private recoveryFactor: number = 1.01;
  private penaltyFactor: number = 0.95;

  constructor(
    options: RateLimiterOptions & {
      decreaseThreshold?: number;
      maxMultiplier?: number;
      minMultiplier?: number;
    },
    storage: IStorage
  ) {
    this.storage = storage;
    this.baseCapacity = options.maxRequests;
    this.windowMs = options.windowMs;
    this.keyPrefix = options.keyPrefix || "adaptive:";
    this.decreaseThreshold = options.decreaseThreshold || 5;
    this.maxMultiplier = options.maxMultiplier || 2;
    this.minMultiplier = options.minMultiplier || 0.5;
  }

  /**
   * (Private) Fetches data and calculates the current state with refilled tokens.
   * This is a read/simulation step and does NOT save to storage.
   */
  private async _getRefilledState(key: string): Promise<AdaptiveData> {
    const now = Date.now();
    const bucketKey = `${this.keyPrefix}${key}`;
    let data: AdaptiveData | null = await this.storage.get(bucketKey);

    if (!data) {
      return {
        tokens: this.baseCapacity,
        lastRefill: now,
        consecutiveHits: 0,
        currentMultiplier: 1,
      };
    }

    const currentCapacity = this.baseCapacity * data.currentMultiplier;
    const refillRate = currentCapacity / (this.windowMs / 1000);
    const timePassedSeconds = (now - data.lastRefill) / 1000;
    const tokensToAdd = timePassedSeconds * refillRate;
    
    // Return a new object representing the calculated state
    return {
      ...data,
      tokens: Math.min(currentCapacity, data.tokens + tokensToAdd),
      lastRefill: now,
    };
  }

  /**
   * Checks if a request is allowed without consuming tokens. Read-only.
   */
  async check(key: string): Promise<RateLimiterResult> {
    const now = Date.now();
    const data = await this._getRefilledState(key);
    const tokensToCheck = 1; // Check is for a single token

    const currentCapacity = this.baseCapacity * data.currentMultiplier;
    const refillRate = currentCapacity / (this.windowMs / 1000);

    if (data.tokens >= tokensToCheck) {
      return {
        allowed: true,
        remaining: Math.floor(data.tokens - tokensToCheck),
        resetAt: new Date(now + this.windowMs),
        limit: Math.floor(currentCapacity),
      };
    } else {
      const tokensNeeded = tokensToCheck - data.tokens;
      const timeToWaitMs = (tokensNeeded / refillRate) * 1000;
      return {
        allowed: false,
        remaining: Math.floor(data.tokens),
        resetAt: new Date(now + timeToWaitMs),
        retryAfter: Math.ceil(timeToWaitMs / 1000),
        limit: Math.floor(currentCapacity),
      };
    }
  }

  /**
   * Consumes tokens for a given key. Write operation.
   */
  async consume(key: string, tokens: number = 1): Promise<RateLimiterResult> {
    const now = Date.now();
    const bucketKey = `${this.keyPrefix}${key}`;
    const data = await this._getRefilledState(key);

    const currentCapacity = this.baseCapacity * data.currentMultiplier;
    const refillRate = currentCapacity / (this.windowMs / 1000);
    
    if (data.tokens >= tokens) {
      // --- REQUEST IS ALLOWED ---
      data.tokens -= tokens;
      data.consecutiveHits = 0;
      if (data.currentMultiplier < this.maxMultiplier) {
        data.currentMultiplier = Math.min(
          this.maxMultiplier,
          data.currentMultiplier * this.recoveryFactor
        );
      }
      
      await this.storage.set(bucketKey, data, this.windowMs);

      return {
        allowed: true,
        remaining: Math.floor(data.tokens),
        resetAt: new Date(now + this.windowMs),
        limit: Math.floor(currentCapacity),
      };
    } else {
      // --- REQUEST IS DENIED ---
      data.consecutiveHits++;
      if (data.consecutiveHits >= this.decreaseThreshold) {
        data.currentMultiplier = Math.max(
          this.minMultiplier,
          data.currentMultiplier * this.penaltyFactor
        );
        data.consecutiveHits = 0;
      }
      
      await this.storage.set(bucketKey, data, this.windowMs);

      const tokensNeeded = tokens - data.tokens;
      const timeToWaitMs = (tokensNeeded / refillRate) * 1000;

      return {
        allowed: false,
        remaining: Math.floor(data.tokens),
        resetAt: new Date(now + timeToWaitMs),
        retryAfter: Math.ceil(timeToWaitMs / 1000),
        limit: Math.floor(currentCapacity),
      };
    }
  }

  async reset(key: string): Promise<void> {
    await this.storage.delete(`${this.keyPrefix}${key}`);
  }
}