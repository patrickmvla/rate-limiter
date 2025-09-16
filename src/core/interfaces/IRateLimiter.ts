// in core/interfaces/IRateLimiter.ts

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
  // These options are now properly supported by the interface
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
}

export interface RateLimiterResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  retryAfter?: number;
  limit: number;
}

export interface IRateLimiter {
  /**
   * Checks if a request is allowed without consuming any tokens.
   * This is a read-only operation.
   * @param key The identifier for the rate limit bucket.
   */
  check(key: string): Promise<RateLimiterResult>;

  /**
   * Consumes a specified number of tokens for a given key.
   * This is a write operation that changes the state.
   * @param key The identifier for the rate limit bucket.
   * @param tokens The number of tokens to consume (default: 1).
   */
  consume(key: string, tokens?: number): Promise<RateLimiterResult>;

  /**
   * Resets the rate limit for a given key.
   * @param key The identifier for the rate limit bucket.
   */
  reset(key: string): Promise<void>;
}