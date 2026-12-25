import { createHash } from 'node:crypto';

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

interface Entry {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  readonly maxAttempts?: number;
  readonly windowMs?: number;
  readonly maxKeys?: number;
}

/**
 * Small in-memory throttle. State is per server instance, so it slows abuse
 * down but is never the only protection.
 */
export class RateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor({
    maxAttempts = 8,
    windowMs = 10 * 60 * 1000,
    maxKeys = 2000,
  }: RateLimiterOptions = {}) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= nowMs) {
        this.entries.delete(key);
      }
    }
  }

  check(key: string, nowMs: number = Date.now()): RateLimitDecision {
    const entry = this.entries.get(key);
    if (!entry) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (entry.resetAt <= nowMs) {
      this.entries.delete(key);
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

  record(key: string, nowMs: number = Date.now()): void {
    const existing = this.entries.get(key);
    if (existing && existing.resetAt > nowMs) {
      existing.count += 1;
      return;
    }
    if (this.entries.size >= this.maxKeys) {
      this.pruneExpired(nowMs);
      if (this.entries.size >= this.maxKeys) {
        const oldestKey = this.entries.keys().next().value;
        if (oldestKey !== undefined) {
          this.entries.delete(oldestKey);
        }
      }
    }
    this.entries.set(key, { count: 1, resetAt: nowMs + this.windowMs });
  }

  /** Counts one use and says whether it fits. For limits on use rather than on failures. */
  take(key: string, nowMs: number = Date.now()): RateLimitDecision {
    const decision = this.check(key, nowMs);
    if (decision.allowed) {
      this.record(key, nowMs);
    }
    return decision;
  }

  clear(key: string): void {
    this.entries.delete(key);
  }
}

/**
 * Derives a privacy-preserving throttle key from proxy headers. The raw client
 * IP is hashed and never persisted or logged. A proxy appends the address it saw
 * to `X-Forwarded-For`, so only the last entry is not the client's own claim.
 */
export function clientRateLimitKey(getHeader: (name: string) => string | null): string {
  const forwarded = getHeader('x-forwarded-for');
  const realIp = getHeader('x-real-ip');
  const raw =
    (forwarded?.split(',').at(-1) ?? realIp ?? 'unknown').trim().slice(0, 128) || 'unknown';
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}
