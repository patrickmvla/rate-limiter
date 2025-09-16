export class RateLimiterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimiterError';
  }
}

export class RateLimitExceededError extends RateLimiterError {
  public readonly retryAfter: number;
  public readonly resetAt: Date;
  public readonly limit: number;
  public readonly remaining: number;

  constructor(options: {
    message?: string;
    retryAfter: number;
    resetAt: Date;
    limit: number;
    remaining: number;
  }) {
    super(options.message || 'Rate limit exceeded');
    this.name = 'RateLimitExceededError';
    this.retryAfter = options.retryAfter;
    this.resetAt = options.resetAt;
    this.limit = options.limit;
    this.remaining = options.remaining;
  }
}

export class StorageError extends RateLimiterError {
  public readonly operation: string;
  public readonly key?: string;
  public readonly originalError?: Error;

  constructor(options: {
    message: string;
    operation: string;
    key?: string;
    originalError?: Error;
  }) {
    super(options.message);
    this.name = 'StorageError';
    this.operation = options.operation;
    this.key = options.key;
    this.originalError = options.originalError;
  }
}

export class ConfigurationError extends RateLimiterError {
  public readonly field: string;
  public readonly value: any;

  constructor(options: {
    message: string;
    field: string;
    value: any;
  }) {
    super(options.message);
    this.name = 'ConfigurationError';
    this.field = options.field;
    this.value = options.value;
  }
}

export class KeyGenerationError extends RateLimiterError {
  public readonly context: any;

  constructor(message: string, context?: any) {
    super(message);
    this.name = 'KeyGenerationError';
    this.context = context;
  }
}