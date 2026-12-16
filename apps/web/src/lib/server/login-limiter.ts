import { LoginRateLimiter } from './rate-limit';

const globalStore = globalThis as typeof globalThis & {
  __muxledgerLoginLimiter?: LoginRateLimiter;
};

export const loginRateLimiter = (globalStore.__muxledgerLoginLimiter ??= new LoginRateLimiter());
