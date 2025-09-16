Here are the documentation files:

**docs/API.md**
```markdown
# Bun Rate Limiter API Documentation

## Table of Contents
- [Core Classes](#core-classes)
- [Strategies](#strategies)
- [Storage Adapters](#storage-adapters)
- [Middleware](#middleware)
- [Utilities](#utilities)
- [Error Types](#error-types)

## Core Classes

### RateLimiter

The main class that coordinates rate limiting functionality.

```typescript
import { RateLimiter, createRateLimiter } from 'bun-rate-limiter';

const limiter = new RateLimiter({
  windowMs: 60000,        // Time window in milliseconds
  maxRequests: 100,       // Maximum requests per window
  strategy: 'token-bucket', // Rate limiting strategy
  storage: new MemoryStorage(), // Storage backend
  keyPrefix: 'rl:',       // Prefix for storage keys
  logger: new Logger(),   // Logger instance
  enableMetrics: true,    // Enable metrics collection
  whitelist: ['192.168.1.1'], // Whitelisted keys
  blacklist: ['10.0.0.1'],    // Blacklisted keys
  onLimitReached: async (key, result) => {
    console.log(`Rate limit reached for ${key}`);
  },
  onError: async (error) => {
    console.error('Rate limiter error:', error);
  }
});
```

#### Methods

##### consume(key: string, tokens?: number): Promise<RateLimiterResult>
Consumes tokens from the rate limiter for a given key.

```typescript
const result = await limiter.consume('user:123', 1);
if (result.allowed) {
  // Request allowed
} else {
  // Rate limit exceeded
  console.log(`Retry after ${result.retryAfter} seconds`);
}
```

##### reset(key: string): Promise<void>
Resets the rate limit for a specific key.

```typescript
await limiter.reset('user:123');
```

##### resetAll(): Promise<void>
Resets all rate limits.

```typescript
await limiter.resetAll();
```

##### addToWhitelist(key: string): Promise<void>
Adds a key to the whitelist.

```typescript
await limiter.addToWhitelist('192.168.1.100');
```

##### removeFromWhitelist(key: string): Promise<void>
Removes a key from the whitelist.

```typescript
await limiter.removeFromWhitelist('192.168.1.100');
```

##### getMetrics(): Record<string, any> | null
Returns collected metrics if enabled.

```typescript
const metrics = limiter.getMetrics();
console.log(metrics);
// {
//   latency: { avg: 1.2, p95: 2.1, p99: 3.5 },
//   allowed: 9500,
//   denied: 500,
//   errors: 2
// }
```

## Strategies

### TokenBucket

Allows bursts of traffic up to a maximum capacity, then refills at a constant rate.

```typescript
import { TokenBucket } from 'bun-rate-limiter';

const strategy = new TokenBucket({
  windowMs: 60000,
  maxRequests: 100
}, storage);
```

**Best for**: APIs that can handle burst traffic

### FixedWindow

Resets the counter at fixed time intervals.

```typescript
import { FixedWindow } from 'bun-rate-limiter';

const strategy = new FixedWindow({
  windowMs: 60000,
  maxRequests: 100
}, storage);
```

**Best for**: Simple rate limiting with predictable reset times

### SlidingWindow

Uses a sliding time window for more accurate rate limiting.

```typescript
import { SlidingWindow } from 'bun-rate-limiter';

const strategy = new SlidingWindow({
  windowMs: 60000,
  maxRequests: 100
}, storage);
```

**Best for**: Accurate rate limiting without sudden traffic spikes

### LeakyBucket

Processes requests at a constant rate, excess requests "leak" out.

```typescript
import { LeakyBucket } from 'bun-rate-limiter';

const strategy = new LeakyBucket({
  windowMs: 60000,
  maxRequests: 100
}, storage);
```

**Best for**: Smoothing out traffic to backend services

### SlidingLog

Keeps a log of all requests within the time window.

```typescript
import { SlidingLog } from 'bun-rate-limiter';

const strategy = new SlidingLog({
  windowMs: 60000,
  maxRequests: 100
}, storage);
```

**Best for**: Most accurate rate limiting (higher memory usage)

## Storage Adapters

### MemoryStorage

In-memory storage with automatic cleanup.

```typescript
import { MemoryStorage } from 'bun-rate-limiter';

const storage = new MemoryStorage(60000); // Cleanup interval in ms
```

### RedisStorage

Redis-based storage for distributed rate limiting.

```typescript
import { RedisStorage } from 'bun-rate-limiter';
import Redis from 'ioredis';

const redis = new Redis({
  host: 'localhost',
  port: 6379
});

const storage = new RedisStorage(redis, 'rate_limiter:');
```

### SQLiteStorage

SQLite-based persistent storage.

```typescript
import { SQLiteStorage } from 'bun-rate-limiter';
import Database from 'better-sqlite3';

const db = new Database('rate_limiter.db');
const storage = new SQLiteStorage(db, 'rate_limits');
```

## Middleware

### Bun Middleware

```typescript
import { createRateLimiterMiddleware } from 'bun-rate-limiter';

const middleware = createRateLimiterMiddleware({
  rateLimiter: limiter,
  keyGenerator: (ctx) => ctx.request.headers.get('x-api-key') || ctx.ip,
  onLimitReached: (ctx) => {
    return new Response('Rate limit exceeded', { status: 429 });
  }
});

Bun.serve({
  fetch(req) {
    return middleware(req, () => {
      return new Response('Hello World');
    });
  }
});
```

### Express Middleware

```typescript
import { createExpressMiddleware } from 'bun-rate-limiter';

app.use(createExpressMiddleware({
  rateLimiter: limiter,
  keyGenerator: (req) => req.ip,
  skip: (req) => req.ip === '127.0.0.1',
  onLimitReached: (req, res) => {
    res.status(429).json({ error: 'Too many requests' });
  }
}));
```

## Utilities

### Key Generation

```typescript
import { generateKey, hashKey } from 'bun-rate-limiter';

// Generate composite keys
const key = generateKey('user', userId, 'endpoint', '/api/users');

// Hash long keys
const hashedKey = hashKey(longApiKey);
```

### IP Parsing

```typescript
import { parseIpAddress } from 'bun-rate-limiter';

const ip = parseIpAddress(request);
```

### Metrics

```typescript
import { metrics } from 'bun-rate-limiter';

// Record latency
metrics.recordLatency('api.request', responseTime);

// Increment counter
metrics.incrementCounter('api.errors');

// Get metrics
const apiMetrics = metrics.getMetrics('api.request');
```

## Error Types

### RateLimitExceededError

Thrown when rate limit is exceeded.

```typescript
try {
  await limiter.consume('key');
} catch (error) {
  if (error instanceof RateLimitExceededError) {
    console.log(`Retry after: ${error.retryAfter} seconds`);
    console.log(`Reset at: ${error.resetAt}`);
  }
}
```

### StorageError

Thrown when storage operations fail.

```typescript
try {
  await limiter.consume('key');
} catch (error) {
  if (error instanceof StorageError) {
    console.log(`Storage operation failed: ${error.operation}`);
    console.log(`Original error: ${error.originalError}`);
  }
}
```

### ConfigurationError

Thrown when configuration is invalid.

```typescript
try {
  const limiter = new RateLimiter({
    windowMs: -1000, // Invalid
    maxRequests: 100
  });
} catch (error) {
  if (error instanceof ConfigurationError) {
    console.log(`Invalid field: ${error.field}`);
    console.log(`Invalid value: ${error.value}`);
  }
}
```

## Presets

Pre-configured rate limiter settings for common use cases.

```typescript
import { createRateLimiterWithPreset } from 'bun-rate-limiter';

// Available presets:
// - strict: 10 req/min
// - medium: 100 req/min
// - relaxed: 1000 req/min
// - apiStandard: 60 req/min
// - burst: 50 requests burst, 10/sec refill
// - auth: 5 attempts per 15 min

const limiter = createRateLimiterWithPreset('apiStandard', {
  storage: new RedisStorage(redis)
});
```
```

**docs/ARCHITECTURE.md**
```markdown
# Architecture Overview

## Design Principles

The Bun Rate Limiter is designed with the following principles:

1. **Modularity**: Each component has a single responsibility
2. **Extensibility**: Easy to add new strategies and storage backends
3. **Performance**: Optimized for high-throughput scenarios
4. **Type Safety**: Full TypeScript support with strict typing
5. **Testability**: Dependency injection and interface-based design

## Component Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Application                           │
├─────────────────────────────────────────────────────────────┤
│                        Middleware                            │
│  ┌─────────────────┐              ┌──────────────────┐     │
│  │  Bun Middleware │              │ Express Adapter   │     │
│  └─────────────────┘              └──────────────────┘     │
├─────────────────────────────────────────────────────────────┤
│                      Core Components                         │
│  ┌─────────────────┐                                        │
│  │   RateLimiter   │                                        │
│  │  (Coordinator)  │                                        │
│  └────────┬────────┘                                        │
│           │                                                  │
│  ┌────────▼────────┐    ┌──────────────┐   ┌────────────┐ │
│  │    Strategy     │    │   Storage    │   │   Utils    │ │
│  │   Interface     │    │  Interface   │   │            │ │
│  └────────┬────────┘    └──────┬───────┘   └────────────┘ │
│           │                     │                            │
│  ┌────────▼────────────────────▼────────┐                  │
│  │          Implementations              │                  │
│  │  • TokenBucket    • MemoryStorage    │                  │
│  │  • FixedWindow    • RedisStorage     │                  │
│  │  • SlidingWindow  • SQLiteStorage    │                  │
│  │  • LeakyBucket                       │                  │
│  │  • SlidingLog                        │                  │
│  └──────────────────────────────────────┘                  │
└─────────────────────────────────────────────────────────────┘
```

## Core Interfaces

### IRateLimiter

The strategy interface that all rate limiting algorithms implement.

```typescript
interface IRateLimiter {
  consume(key: string, tokens?: number): Promise<RateLimiterResult>;
  reset(key: string): Promise<void>;
}
```

### IStorage

The storage interface for persistence backends.

```typescript
interface IStorage {
  get(key: string): Promise<any>;
  set(key: string, value: any, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
  increment(key: string, value: number, ttlMs?: number): Promise<number>;
  // ... more methods
}
```

## Data Flow

1. **Request Arrives**: Middleware intercepts the request
2. **Key Generation**: A unique key is generated based on IP, API key, etc.
3. **Whitelist/Blacklist Check**: Fast path for allowed/denied keys
4. **Strategy Execution**: The selected algorithm processes the request
5. **Storage Operations**: State is persisted to the storage backend
6. **Response Headers**: Rate limit information is added to the response
7. **Result**: Request is either allowed or rejected with retry information

## Storage Design

### Memory Storage
- Uses Map for O(1) lookups
- Automatic TTL cleanup with intervals
- Best for single-instance deployments

### Redis Storage
- Atomic operations with Lua scripts
- Distributed rate limiting support
- Pub/sub for cluster synchronization

### SQLite Storage
- Persistent storage with indexes
- Transaction support for consistency
- Good for moderate traffic with persistence needs

## Strategy Patterns

### Token Bucket
```
Tokens are added at a constant rate
Requests consume tokens
Allows burst traffic up to bucket capacity
```

### Fixed Window
```
Counter resets at fixed intervals
Simple but can have thundering herd issues
Good for basic rate limiting
```

### Sliding Window
```
Weighted calculation across two windows
More accurate than fixed window
Prevents traffic spikes at window boundaries
```

### Leaky Bucket
```
Requests processed at constant rate
Excess requests are queued/dropped
Smooths out traffic patterns
```

## Performance Considerations

1. **Key Hashing**: Long keys are hashed to reduce memory usage
2. **Lazy Cleanup**: Expired entries cleaned up periodically
3. **Connection Pooling**: Reuse storage connections
4. **Minimal Allocations**: Reuse objects where possible
5. **Async Operations**: Non-blocking I/O throughout

## Security Features

1. **IP Spoofing Protection**: Multiple header checks
2. **Whitelist/Blacklist**: Fast path for known good/bad actors
3. **Configurable Key Generation**: Prevent bypass attempts
4. **Rate Limit Headers**: Inform clients about limits
5. **Graceful Degradation**: Fail open on errors

## Extensibility Points

### Adding a New Strategy

1. Implement the `IRateLimiter` interface
2. Add to strategy exports in `index.ts`
3. Update factory in `RateLimiter.ts`

```typescript
export class MyStrategy implements IRateLimiter {
  async consume(key: string, tokens: number): Promise<RateLimiterResult> {
    // Implementation
  }
  
  async reset(key: string): Promise<void> {
    // Implementation
  }
}
```

### Adding a New Storage Backend

1. Implement the `IStorage` interface
2. Add to storage exports
3. Update documentation

```typescript
export class MyStorage implements IStorage {
  async get(key: string): Promise<any> {
    // Implementation
  }
  
  async set(key: string, value: any, ttlMs?: number): Promise<void> {
    // Implementation
  }
  
  // ... other methods
}
```

## Testing Strategy

1. **Unit Tests**: Test each component in isolation
2. **Integration Tests**: Test component interactions
3. **E2E Tests**: Test full request flow
4. **Performance Tests**: Benchmark different strategies
5. **Stress Tests**: Test under high load

## Deployment Patterns

### Single Instance
```
App → RateLimiter → MemoryStorage
```

### Distributed
```
App1 → RateLimiter → RedisStorage ← RateLimiter ← App2
                           ↓
                      Redis Cluster
```

### Edge Computing
```
Edge → RateLimiter → SQLiteStorage (replicated)
```

## Monitoring an