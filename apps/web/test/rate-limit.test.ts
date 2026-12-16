import { describe, expect, it } from 'vitest';

import { LoginRateLimiter, clientRateLimitKey } from '../src/lib/server/rate-limit.js';

describe('LoginRateLimiter', () => {
  it('blocks after repeated failures and reports retry time', () => {
    const limiter = new LoginRateLimiter({ maxAttempts: 3, windowMs: 60_000 });
    const start = 1_000_000;
    expect(limiter.check('client', start).allowed).toBe(true);

    limiter.recordFailure('client', start);
    limiter.recordFailure('client', start + 1000);
    limiter.recordFailure('client', start + 2000);
    expect(limiter.check('client', start + 3000)).toEqual({
      allowed: false,
      retryAfterSeconds: 57,
    });
    expect(limiter.check('other-client', start + 3000).allowed).toBe(true);
  });

  it('resets after the window elapses and clears on success', () => {
    const limiter = new LoginRateLimiter({ maxAttempts: 2, windowMs: 10_000 });
    limiter.recordFailure('client', 1000);
    limiter.recordFailure('client', 2000);
    expect(limiter.check('client', 2500).allowed).toBe(false);
    expect(limiter.check('client', 11_001).allowed).toBe(true);

    limiter.recordFailure('client', 12_000);
    limiter.recordFailure('client', 12_500);
    limiter.clear('client');
    expect(limiter.check('client', 12_600).allowed).toBe(true);
  });

  it('bounds the number of tracked keys', () => {
    const limiter = new LoginRateLimiter({ maxAttempts: 5, windowMs: 60_000, maxKeys: 2 });
    limiter.recordFailure('a', 1000);
    limiter.recordFailure('b', 1000);
    limiter.recordFailure('c', 1000);
    limiter.recordFailure('d', 1000);
    expect(limiter.check('a', 2000).allowed).toBe(true);
  });
});

describe('clientRateLimitKey', () => {
  it('hashes the first forwarded address and never stores raw IPs', () => {
    const headers = new Map<string, string>([
      ['x-forwarded-for', '203.0.113.7, 10.0.0.1'],
      ['x-real-ip', '10.0.0.2'],
    ]);
    const key = clientRateLimitKey((name) => headers.get(name) ?? null);
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(key).not.toContain('203.0.113.7');

    const same = clientRateLimitKey((name) => (name === 'x-forwarded-for' ? '203.0.113.7' : null));
    expect(same).toBe(key);

    const different = clientRateLimitKey((name) =>
      name === 'x-forwarded-for' ? '203.0.113.8' : null,
    );
    expect(different).not.toBe(key);
  });

  it('falls back to x-real-ip and then a placeholder', () => {
    const realIp = clientRateLimitKey((name) => (name === 'x-real-ip' ? '198.51.100.4' : null));
    const unknown = clientRateLimitKey(() => null);
    expect(realIp).toMatch(/^[a-f0-9]{64}$/);
    expect(unknown).toMatch(/^[a-f0-9]{64}$/);
    expect(realIp).not.toBe(unknown);
  });
});
