import { RateLimiter } from './rate-limit';

function createLimiters() {
  return {
    login: new RateLimiter(),
    sandbox: new RateLimiter({ maxAttempts: 10 }),
    // An open checkout asks up to 60 times a minute, and an office shares one address.
    publicApi: new RateLimiter({ maxAttempts: 600, windowMs: 60_000 }),
  };
}

// Kept on globalThis so a hot reload does not reset the counters.
const store = globalThis as typeof globalThis & {
  __muxledgerLimiters?: ReturnType<typeof createLimiters>;
};

export const {
  login: loginRateLimiter,
  sandbox: sandboxRateLimiter,
  publicApi: publicApiRateLimiter,
} = (store.__muxledgerLimiters ??= createLimiters());
