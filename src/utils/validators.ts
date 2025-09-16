import { ConfigurationError } from "./errors";
import type { RateLimiterOptions } from "../core/interfaces/IRateLimiter";

export function validateRateLimiterOptions(options: RateLimiterOptions): void {
  if (!options) {
    throw new ConfigurationError({
      message: "Rate limiter options are required",
      field: "options",
      value: options,
    });
  }

  if (typeof options.windowMs !== "number" || options.windowMs <= 0) {
    throw new ConfigurationError({
      message: "windowMs must be a positive number",
      field: "windowMs",
      value: options.windowMs,
    });
  }

  if (typeof options.maxRequests !== "number" || options.maxRequests <= 0) {
    throw new ConfigurationError({
      message: "maxRequests must be a positive number",
      field: "maxRequests",
      value: options.maxRequests,
    });
  }

  if (
    options.keyPrefix !== undefined &&
    typeof options.keyPrefix !== "string"
  ) {
    throw new ConfigurationError({
      message: "keyPrefix must be a string",
      field: "keyPrefix",
      value: options.keyPrefix,
    });
  }

  if (
    options.skipSuccessfulRequests !== undefined &&
    typeof options.skipSuccessfulRequests !== "boolean"
  ) {
    throw new ConfigurationError({
      message: "skipSuccessfulRequests must be a boolean",
      field: "skipSuccessfulRequests",
      value: options.skipSuccessfulRequests,
    });
  }

  if (
    options.skipFailedRequests !== undefined &&
    typeof options.skipFailedRequests !== "boolean"
  ) {
    throw new ConfigurationError({
      message: "skipFailedRequests must be a boolean",
      field: "skipFailedRequests",
      value: options.skipFailedRequests,
    });
  }
}

export function validateKey(key: string): void {
  if (!key || typeof key !== "string") {
    throw new ConfigurationError({
      message: "Key must be a non-empty string",
      field: "key",
      value: key,
    });
  }

  if (key.length > 250) {
    throw new ConfigurationError({
      message: "Key length must not exceed 250 characters",
      field: "key",
      value: key,
    });
  }
}

export function validateTokens(tokens: number): void {
  if (typeof tokens !== "number" || tokens <= 0 || !Number.isInteger(tokens)) {
    throw new ConfigurationError({
      message: "Tokens must be a positive integer",
      field: "tokens",
      value: tokens,
    });
  }
}
