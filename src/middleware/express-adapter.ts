import type { Request, Response, NextFunction } from 'express';
import type { IRateLimiter, RateLimiterResult } from '../core/interfaces/IRateLimiter';
import { Logger } from '../utils/logger';
import { createRateLimiter } from '../core/rate-limiter';

export interface ExpressMiddlewareOptions {
  rateLimiter: IRateLimiter;
  /** The duration of the rate limit window in milliseconds, used for the RateLimit-Policy header. */
  windowMs: number;
  keyGenerator?: (req: Request) => string | undefined | Promise<string | undefined>;
  skip?: (req: Request) => boolean | Promise<boolean>;
  onLimitReached?: (req: Request, res: Response, result: RateLimiterResult) => void | Promise<void>;
  requestPropertyName?: string;
  headers?: boolean;
  draft_polli_ratelimit_headers?: boolean;
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
  requestWasSuccessful?: (req: Request, res: Response) => boolean;
  logger?: Logger;
  /** Determines behavior when an error occurs. `true` (default) allows the request, `false` blocks it. */
  failOpen?: boolean;
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfter?: number;
}

export function createExpressMiddleware(options: ExpressMiddlewareOptions) {
  if (!options.rateLimiter || !options.windowMs) {
    throw new Error('`rateLimiter` and `windowMs` must be provided.');
  }
  
  const {
    rateLimiter,
    windowMs,
    keyGenerator = (req: Request) => req.ip,
    skip,
    onLimitReached,
    requestPropertyName = 'rateLimit',
    headers = true,
    draft_polli_ratelimit_headers = false,
    skipSuccessfulRequests = false,
    skipFailedRequests = false,
    requestWasSuccessful = (req, res) => res.statusCode < 400,
    logger,
    failOpen = true,
  } = options;

  const consumeLater = skipSuccessfulRequests || skipFailedRequests;

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (skip && (await skip(req))) {
        return next();
      }

      const key = await keyGenerator(req);

      if (!key) {
        logger?.warn('A key could not be generated for the request. Skipping rate limiter.');
        return next();
      }

      // ✅ Corrected: Use the new check() and consume() methods appropriately.
      const result = consumeLater
        ? await rateLimiter.check(key) // Step 1: Just check the state (read-only).
        : await rateLimiter.consume(key); // Consume immediately if not skipping.

      const rateLimitInfo: RateLimitInfo = {
        limit: result.limit,
        remaining: result.remaining,
        resetAt: result.resetAt,
        retryAfter: result.retryAfter,
      };

      (req as any)[requestPropertyName] = rateLimitInfo;

      if (headers) {
        setRateLimitHeaders(res, rateLimitInfo, windowMs, draft_polli_ratelimit_headers);
      }

      if (!result.allowed) {
        if (result.retryAfter) {
          res.setHeader('Retry-After', result.retryAfter.toString());
        }

        if (onLimitReached) {
          await onLimitReached(req, res, result);
        } else {
          res.status(429).json({
            message: 'Too Many Requests',
            retryAfter: result.retryAfter,
          });
        }
        return;
      }
      
      if (consumeLater) {
        // Step 2: If we checked earlier, now we consume after the response is finished.
        res.on('finish', () => {
          const wasSuccessful = requestWasSuccessful(req, res);
          if ((skipSuccessfulRequests && wasSuccessful) || (skipFailedRequests && !wasSuccessful)) {
            logger?.debug(`Skipping consumption for key "${key}" due to response status.`);
          } else {
            // Consume the token as a fire-and-forget operation.
            rateLimiter.consume(key, 1).catch(err => {
              logger?.error(`Failed to consume token for key "${key}" after request finished`, err);
            });
          }
        });
      }

      next();
    } catch (error) {
      logger?.error('An error occurred in the rate limiter middleware', error as Error);
      
      if (failOpen) {
        return next();
      }
      return next(error);
    }
  };
}

function setRateLimitHeaders(res: Response, info: RateLimitInfo, windowMs: number, useDraftHeaders: boolean) {
    if (useDraftHeaders) {
      res.setHeader('RateLimit-Limit', info.limit);
      res.setHeader('RateLimit-Remaining', info.remaining);
      res.setHeader('RateLimit-Reset', Math.ceil((info.resetAt.getTime() - Date.now()) / 1000));
      res.setHeader('RateLimit-Policy', `${info.limit};w=${Math.ceil(windowMs / 1000)}`);
    } else {
      res.setHeader('X-RateLimit-Limit', info.limit);
      res.setHeader('X-RateLimit-Remaining', info.remaining);
      res.setHeader('X-RateLimit-Reset', Math.ceil(info.resetAt.getTime() / 1000));
    }
}

export function legacyMiddleware(
  windowMs: number,
  maxRequests: number,
  message: string = 'Too many requests, please try again later.'
) {
  const rateLimiter = createRateLimiter({
    windowMs,
    maxRequests,
    strategy: 'token-bucket',
  });

  return createExpressMiddleware({
    rateLimiter,
    windowMs,
    onLimitReached: (req, res) => {
      res.status(429).send(message);
    }
  });
}

declare global {
  namespace Express {
    interface Request {
      rateLimit?: RateLimitInfo;
    }
  }
}