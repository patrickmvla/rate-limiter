export interface MetricData {
  count: number;
  sum: number;
  min: number;
  max: number;
  avg: number;
  p50: number;
  p90: number;
  p95: number;
  p99: number;
}

export class Metrics {
  private data: Map<string, number[]> = new Map();
  private counters: Map<string, number> = new Map();
  private maxDataPoints: number;

  constructor(maxDataPoints: number = 1000) {
    this.maxDataPoints = maxDataPoints;
  }

  recordLatency(key: string, value: number): void {
    const values = this.data.get(key) || [];
    values.push(value);

    // Keep only recent data points
    if (values.length > this.maxDataPoints) {
      values.shift();
    }

    this.data.set(key, values);
  }

  incrementCounter(key: string, value: number = 1): void {
    const current = this.counters.get(key) || 0;
    this.counters.set(key, current + value);
  }

  getCounter(key: string): number {
    return this.counters.get(key) || 0;
  }

  getMetrics(key: string): MetricData | null {
    const values = this.data.get(key);
    if (!values || values.length === 0) return null;

    const sorted = [...values].sort((a, b) => a - b);
    const sum = values.reduce((a, b) => a + b, 0);

    return {
      count: values.length,
      sum,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      avg: sum / values.length,
      p50: this.percentile(sorted, 0.5),
      p90: this.percentile(sorted, 0.9),
      p95: this.percentile(sorted, 0.95),
      p99: this.percentile(sorted, 0.99),
    };
  }

  getAllMetrics(): Record<string, MetricData> {
    const result: Record<string, MetricData> = {};

    for (const [key] of this.data) {
      const metrics = this.getMetrics(key);
      if (metrics) {
        result[key] = metrics;
      }
    }

    return result;
  }

  reset(key?: string): void {
    if (key) {
      this.data.delete(key);
      this.counters.delete(key);
    } else {
      this.data.clear();
      this.counters.clear();
    }
  }

  private percentile(sorted: number[], p: number): number {
    const index = Math.ceil(sorted.length * p) - 1;
    return sorted[Math.max(0, index)];
  }
}

// Global metrics instance
export const metrics = new Metrics();
