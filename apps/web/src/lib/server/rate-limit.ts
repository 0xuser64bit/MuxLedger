import { createHash } from 'node:crypto';

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

interface FailureEntry {
  count: number;
  resetAt: number;
}

export interface LoginRateLimiterOptions {
  readonly maxAttempts?: number;
  readonly windowMs?: number;
  readonly maxKeys?: number;
}

/**
 * Small in-memory brute-force throttle for the single-operator login form.
 * State is per server instance; it complements, but does not replace, a strong
 * unique password and platform-level protections.
 */
export class LoginRateLimiter {
  private readonly failures = new Map<string, FailureEntry>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor({
    maxAttempts = 8,
    windowMs = 10 * 60 * 1000,
    maxKeys = 2000,
  }: LoginRateLimiterOptions = {}) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.failures) {
      if (entry.resetAt <= nowMs) {
        this.failures.delete(key);
      }
    }
  }

  check(key: string, nowMs: number = Date.now()): RateLimitDecision {
    const entry = this.failures.get(key);
    if (!entry) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (entry.resetAt <= nowMs) {
      this.failures.delete(key);
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (entry.count < this.maxAttempts) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)),
    };
  }

  recordFailure(key: string, nowMs: number = Date.now()): void {
    const existing = this.failures.get(key);
    if (existing && existing.resetAt > nowMs) {
      existing.count += 1;
      return;
    }
    if (this.failures.size >= this.maxKeys) {
      this.pruneExpired(nowMs);
      if (this.failures.size >= this.maxKeys) {
        const oldestKey = this.failures.keys().next().value;
        if (oldestKey !== undefined) {
          this.failures.delete(oldestKey);
        }
      }
    }
    this.failures.set(key, { count: 1, resetAt: nowMs + this.windowMs });
  }

  clear(key: string): void {
    this.failures.delete(key);
  }
}

/**
 * Derives a privacy-preserving throttle key from proxy headers. The raw client
 * IP is hashed and never persisted or logged.
 */
export function clientRateLimitKey(getHeader: (name: string) => string | null): string {
  const forwarded = getHeader('x-forwarded-for');
  const realIp = getHeader('x-real-ip');
  const raw = (forwarded?.split(',')[0] ?? realIp ?? 'unknown').trim().slice(0, 128) || 'unknown';
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}
