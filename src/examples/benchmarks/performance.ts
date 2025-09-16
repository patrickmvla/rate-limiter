import { createRateLimiter } from "../..";
// ✅ Corrected: Import AdaptiveRateLimiter
import {
  TokenBucket,
  FixedWindow,
  SlidingWindow,
  LeakyBucket,
  SlidingLog,
  AdaptiveRateLimiter,
} from "../../core/strategies";
import { MemoryStorage, RedisStorage, SQLiteStorage } from "../../storage";
import Redis from "ioredis";
// ✅ Corrected: Use the native bun:sqlite database
import { Database } from "bun:sqlite";
import { formatDuration } from "../../utils/helpers";

// Benchmark configuration
const ITERATIONS = 10000;
const CONCURRENT_KEYS = 100;
const WINDOW_MS = 60000;
const MAX_REQUESTS = 100;

interface BenchmarkResult {
  strategy: string;
  storage: string;
  iterations: number;
  duration: number;
  opsPerSecond: number;
  avgLatency: number;
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  errors: number;
}

class Benchmark {
  private results: BenchmarkResult[] = [];

  async runAll() {
    console.log("🚀 Starting Rate Limiter Performance Benchmarks\n");
    console.log(`Configuration:`);
    console.log(`- Iterations: ${ITERATIONS.toLocaleString()}`);
    console.log(`- Concurrent Keys: ${CONCURRENT_KEYS}`);
    console.log(`- Window: ${formatDuration(WINDOW_MS)}`);
    console.log(`- Max Requests: ${MAX_REQUESTS}\n`);

    await this.benchmarkStrategies();
    await this.benchmarkStorage();
    await this.benchmarkConcurrency();
    await this.benchmarkEdgeCases();

    this.printResults();
  }

  private async benchmarkStrategies() {
    console.log("📊 Benchmarking Strategies with Memory Storage...\n");

    const strategies = [
      { name: "TokenBucket", class: TokenBucket },
      { name: "FixedWindow", class: FixedWindow },
      { name: "SlidingWindow", class: SlidingWindow },
      { name: "LeakyBucket", class: LeakyBucket },
      { name: "SlidingLog", class: SlidingLog },
      { name: "AdaptiveRateLimiter", class: AdaptiveRateLimiter }, // ✅ Corrected: Added new strategy
    ];

    for (const strategy of strategies) {
      const storage = new MemoryStorage();
      const limiter = new strategy.class(
        { windowMs: WINDOW_MS, maxRequests: MAX_REQUESTS },
        storage
      );

      const result = await this.benchmark(
        strategy.name,
        "Memory",
        (key: string) => limiter.consume(key) // Pass the function directly
      );

      this.results.push(result);
      if (typeof storage.destroy === "function") storage.destroy();
    }
  }

  private async benchmarkStorage() {
    console.log("\n📊 Benchmarking Storage Backends with TokenBucket...\n");

    // ✅ Improved: Refactored to create one limiter instance per benchmark for accurate measurement.

    // Memory Storage
    const memoryStorage = new MemoryStorage();
    const memoryLimiter = new TokenBucket(
      { windowMs: WINDOW_MS, maxRequests: MAX_REQUESTS },
      memoryStorage
    );
    const memoryResult = await this.benchmark("TokenBucket", "Memory", (key) =>
      memoryLimiter.consume(key)
    );
    this.results.push(memoryResult);
    if (typeof memoryStorage.destroy === "function") memoryStorage.destroy();

    // Redis Storage
    try {
      const redis = new Redis({ lazyConnect: true });
      await redis.connect();
      const redisStorage = new RedisStorage(redis);
      const redisLimiter = new TokenBucket(
        { windowMs: WINDOW_MS, maxRequests: MAX_REQUESTS },
        redisStorage
      );
      const redisResult = await this.benchmark("TokenBucket", "Redis", (key) =>
        redisLimiter.consume(key)
      );
      this.results.push(redisResult);
      await redis.quit();
    } catch (error) {
      console.log("⚠️  Redis not available, skipping Redis benchmarks");
    }

    // SQLite Storage
    const db = new Database(":memory:");
    const sqliteStorage = new SQLiteStorage(db);
    const sqliteLimiter = new TokenBucket(
      { windowMs: WINDOW_MS, maxRequests: MAX_REQUESTS },
      sqliteStorage
    );
    const sqliteResult = await this.benchmark(
      "TokenBucket",
      "SQLite (bun:sqlite)",
      (key) => sqliteLimiter.consume(key)
    );
    this.results.push(sqliteResult);
    if (typeof sqliteStorage.destroy === "function") sqliteStorage.destroy();
  }

  private async benchmarkConcurrency() {
    // This method was already well-structured and needs no changes.
    console.log("\n📊 Benchmarking Concurrent Access...\n");
    const storage = new MemoryStorage();
    const limiter = createRateLimiter({
      strategy: "token-bucket",
      windowMs: WINDOW_MS,
      maxRequests: MAX_REQUESTS,
      storage,
    });
    const concurrencyLevels = [1, 10, 50, 100];
    for (const concurrency of concurrencyLevels) {
      const result = await this.benchmarkConcurrent(
        "TokenBucket",
        `Memory (${concurrency} concurrent)`,
        limiter,
        concurrency
      );
      this.results.push(result);
    }
    if (typeof storage.destroy === "function") storage.destroy();
  }

  private async benchmarkEdgeCases() {
    // This method was also well-structured and needs no changes.
    console.log("\n📊 Benchmarking Edge Cases...\n");
    const storage1 = new MemoryStorage();
    const limiter1 = new TokenBucket(
      { windowMs: WINDOW_MS, maxRequests: MAX_REQUESTS },
      storage1
    );
    const sameKeyResult = await this.benchmark(
      "TokenBucket",
      "Memory (same key)",
      () => limiter1.consume("same-key"),
      ITERATIONS
    );
    this.results.push(sameKeyResult);
    if (typeof storage1.destroy === "function") storage1.destroy();

    const storage2 = new MemoryStorage();
    const limiter2 = new TokenBucket(
      { windowMs: WINDOW_MS, maxRequests: MAX_REQUESTS },
      storage2
    );
    let keyCounter = 0;
    const uniqueKeysResult = await this.benchmark(
      "TokenBucket",
      "Memory (unique keys)",
      () => limiter2.consume(`key-${keyCounter++}`),
      ITERATIONS
    );
    this.results.push(uniqueKeysResult);
    if (typeof storage2.destroy === "function") storage2.destroy();
  }

  private async benchmark(
    strategy: string,
    storage: string,
    fn: (key: string) => Promise<any>, // Changed to 'any' for flexibility
    iterations: number = ITERATIONS
  ): Promise<BenchmarkResult> {
    const latencies: number[] = [];
    let errors = 0;
    let keyIndex = 0;

    console.log(`Testing ${strategy} with ${storage}...`);
    const startTime = performance.now();
    for (let i = 0; i < iterations; i++) {
      const key = `key-${keyIndex % CONCURRENT_KEYS}`;
      keyIndex++;
      const opStart = performance.now();
      try {
        await fn(key);
      } catch (error) {
        errors++;
      }
      const opEnd = performance.now();
      latencies.push(opEnd - opStart);
    }
    const endTime = performance.now();
    const duration = endTime - startTime;

    latencies.sort((a, b) => a - b);
    const sum = latencies.reduce((a, b) => a + b, 0);
    const avg = sum / latencies.length || 0;

    return {
      strategy,
      storage,
      iterations,
      duration,
      opsPerSecond: Math.round((iterations / duration) * 1000) || 0,
      avgLatency: avg,
      p50: this.percentile(latencies, 0.5),
      p90: this.percentile(latencies, 0.9),
      p95: this.percentile(latencies, 0.95),
      p99: this.percentile(latencies, 0.99),
      errors,
    };
  }

  private async benchmarkConcurrent(
    strategy: string,
    storage: string,
    limiter: any,
    concurrency: number
  ): Promise<BenchmarkResult> {
    const latencies: number[] = [];
    let errors = 0;

    console.log(`Testing ${strategy} with ${storage}...`);
    const startTime = performance.now();
    const batchSize = Math.ceil(ITERATIONS / concurrency);
    const promises: Promise<void>[] = [];
    for (let i = 0; i < concurrency; i++) {
      const batchPromise = (async () => {
        for (let j = 0; j < batchSize; j++) {
          const key = `key-${(i * batchSize + j) % CONCURRENT_KEYS}`;
          const opStart = performance.now();
          try {
            await limiter.consume(key);
          } catch (error) {
            errors++;
          }
          const opEnd = performance.now();
          latencies.push(opEnd - opStart);
        }
      })();
      promises.push(batchPromise);
    }
    await Promise.all(promises);
    const endTime = performance.now();
    const duration = endTime - startTime;

    latencies.sort((a, b) => a - b);
    const sum = latencies.reduce((a, b) => a + b, 0);
    const avg = sum / latencies.length || 0;

    return {
      strategy,
      storage,
      iterations: latencies.length,
      duration,
      opsPerSecond: Math.round((latencies.length / duration) * 1000) || 0,
      avgLatency: avg,
      p50: this.percentile(latencies, 0.5),
      p90: this.percentile(latencies, 0.9),
      p95: this.percentile(latencies, 0.95),
      p99: this.percentile(latencies, 0.99),
      errors,
    };
  }

  private percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const index = Math.ceil(sorted.length * p) - 1;
    return sorted[Math.max(0, index)];
  }

  private printResults() {
    console.log("\n📈 Benchmark Results\n");
    console.log("═".repeat(120));
    console.log(
      "Strategy".padEnd(20) +
        "Storage".padEnd(30) +
        "Ops/sec".padEnd(15) +
        "Avg (ms)".padEnd(12) +
        "P90 (ms)".padEnd(12) +
        "P99 (ms)".padEnd(12) +
        "Errors"
    );
    console.log("─".repeat(120));

    for (const result of this.results) {
      console.log(
        result.strategy.padEnd(20) +
          result.storage.padEnd(30) +
          result.opsPerSecond.toLocaleString().padEnd(15) +
          result.avgLatency.toFixed(3).padEnd(12) +
          result.p90.toFixed(3).padEnd(12) +
          result.p99.toFixed(3).padEnd(12) +
          result.errors.toString()
      );
    }
    console.log("═".repeat(120));

    if (this.results.length === 0) return;

    const bestOps = this.results.reduce((best, current) =>
      current.opsPerSecond > best.opsPerSecond ? current : best
    );
    const bestLatency = this.results.reduce((best, current) =>
      current.avgLatency < best.avgLatency ? current : best
    );

    console.log("\n🏆 Best Performers:");
    console.log(
      `- Highest Throughput: ${bestOps.strategy} with ${
        bestOps.storage
      } (${bestOps.opsPerSecond.toLocaleString()} ops/sec)`
    );
    console.log(
      `- Lowest Latency: ${bestLatency.strategy} with ${
        bestLatency.storage
      } (${bestLatency.avgLatency.toFixed(3)}ms avg)`
    );

    if (global.gc) {
      global.gc();
      const usage = process.memoryUsage();
      console.log("\n💾 Memory Usage:");
      console.log(
        `- Heap Used: ${(usage.heapUsed / 1024 / 1024).toFixed(2)} MB`
      );
      console.log(`- RSS: ${(usage.rss / 1024 / 1024).toFixed(2)} MB`);
    }
  }
}

// Run benchmarks
const benchmark = new Benchmark();
await benchmark.runAll();

console.log("\n✅ Benchmarks completed!");
