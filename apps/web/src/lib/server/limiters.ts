import { RateLimiter } from './rate-limit';

// Kept on globalThis so a hot reload does not reset the counters.
const store = globalThis as typeof globalThis & {
  __muxledgerLimiters?: { readonly login: RateLimiter; readonly sandbox: RateLimiter };
};

export const { login: loginRateLimiter, sandbox: sandboxRateLimiter } =
  (store.__muxledgerLimiters ??= {
    login: new RateLimiter(),
    sandbox: new RateLimiter({ maxAttempts: 10 }),
  });
