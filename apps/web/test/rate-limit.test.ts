import { describe, expect, it } from 'vitest';

import { RateLimiter, clientRateLimitKey } from '../src/lib/server/rate-limit.js';

describe('RateLimiter', () => {
  it('blocks after repeated failures and reports retry time', () => {
    const limiter = new RateLimiter({ maxAttempts: 3, windowMs: 60_000 });
    const start = 1_000_000;
    expect(limiter.check('client', start).allowed).toBe(true);

    limiter.record('client', start);
    limiter.record('client', start + 1000);
    limiter.record('client', start + 2000);
    expect(limiter.check('client', start + 3000)).toEqual({
      allowed: false,
      retryAfterSeconds: 57,
    });
    expect(limiter.check('other-client', start + 3000).allowed).toBe(true);
  });

  it('resets after the window elapses and clears on success', () => {
    const limiter = new RateLimiter({ maxAttempts: 2, windowMs: 10_000 });
    limiter.record('client', 1000);
    limiter.record('client', 2000);
    expect(limiter.check('client', 2500).allowed).toBe(false);
    expect(limiter.check('client', 11_001).allowed).toBe(true);

    limiter.record('client', 12_000);
    limiter.record('client', 12_500);
    limiter.clear('client');
    expect(limiter.check('client', 12_600).allowed).toBe(true);
  });

  it('takes one use at a time and does not extend the window when refused', () => {
    const limiter = new RateLimiter({ maxAttempts: 2, windowMs: 10_000 });
    expect([1000, 2000, 3000].map((at) => limiter.take('client', at).allowed)).toEqual([
      true,
      true,
      false,
    ]);
    expect(limiter.take('client', 11_001).allowed).toBe(true);
  });

  it('bounds the number of tracked keys', () => {
    const limiter = new RateLimiter({ maxAttempts: 5, windowMs: 60_000, maxKeys: 2 });
    limiter.record('a', 1000);
    limiter.record('b', 1000);
    limiter.record('c', 1000);
    limiter.record('d', 1000);
    expect(limiter.check('a', 2000).allowed).toBe(true);
  });
});

describe('clientRateLimitKey', () => {
  const forwarded = (value: string) =>
    clientRateLimitKey((name) => (name === 'x-forwarded-for' ? value : null));

  it('hashes the address the nearest proxy saw and never stores it raw', () => {
    const key = forwarded('203.0.113.7');
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(forwarded('203.0.113.8')).not.toBe(key);
  });

  it('gives a client that forges the header no fresh allowance', () => {
    const key = forwarded('203.0.113.7');
    expect(forwarded('198.51.100.1, 203.0.113.7')).toBe(key);
    expect(forwarded('198.51.100.2, 10.0.0.1, 203.0.113.7')).toBe(key);
  });

  it('falls back to x-real-ip and then a placeholder', () => {
    const realIp = clientRateLimitKey((name) => (name === 'x-real-ip' ? '198.51.100.4' : null));
    const unknown = clientRateLimitKey(() => null);
    expect(realIp).toMatch(/^[a-f0-9]{64}$/);
    expect(unknown).toMatch(/^[a-f0-9]{64}$/);
    expect(realIp).not.toBe(unknown);
  });
});
