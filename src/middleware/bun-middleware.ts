// in middleware/bun-middleware.ts

import { type IRateLimiter, type RateLimiterResult } from '../core/interfaces/IRateLimiter';

// Define the shape of a native Bun fetch handler for clarity
type BunFetchHandler = (req: Request) => Response | Promise<Response>;

export interface RateLimiterMiddlewareOptions {
  rateLimiter: IRateLimiter;
  keyGenerator?: (req: Request) => string | undefined | Promise<string | undefined>;
  onLimitReached?: (req: Request, result: RateLimiterResult) => Response | void | Promise<Response | void>;
}

/**
 * Creates a middleware function for Bun's native server.
 * This function returns a "wrapper" that you can use to protect your main fetch handler.
 * @param options - Configuration for the rate limiter middleware.
 * @returns A function that takes your main fetch handler and returns a new, rate-limited handler.
 */
export function createRateLimiterMiddleware(options: RateLimiterMiddlewareOptions) {
  const {
    rateLimiter,
    keyGenerator = (req: Request) => req.headers.get('x-forwarded-for') || 'anonymous',
    onLimitReached
  } = options;

  return (next: BunFetchHandler): BunFetchHandler => {
    return async (req: Request): Promise<Response> => {
      const key = await keyGenerator(req);

      if (!key) {
        // Fail open if no key can be generated
        return next(req);
      }
      
      // This single, atomic call is the correct pattern for this middleware.
      // It checks the limit and consumes a token in one operation.
      const result = await rateLimiter.consume(key);

      if (result.allowed) {
        const response = await next(req);
        
        response.headers.set('X-RateLimit-Limit', result.limit.toString());
        response.headers.set('X-RateLimit-Remaining', result.remaining.toString());
        response.headers.set('X-RateLimit-Reset', result.resetAt.toISOString());

        return response;
      }

      // --- Request is DENIED ---
      const headers = new Headers();
      headers.set('X-RateLimit-Limit', result.limit.toString());
      headers.set('X-RateLimit-Remaining', result.remaining.toString());
      headers.set('X-RateLimit-Reset', result.resetAt.toISOString());
      if (result.retryAfter) {
        headers.set('Retry-After', result.retryAfter.toString());
      }

      if (onLimitReached) {
        const customResponse = await onLimitReached(req, result);
        if (customResponse instanceof Response) {
          customResponse.headers.forEach((value, key) => headers.set(key, value));
          return new Response(customResponse.body, { 
            status: customResponse.status, 
            headers 
          });
        }
      }

      // Return the default 429 response
      return new Response('Too Many Requests', {
        status: 429,
        headers,
      });
    };
  };
}