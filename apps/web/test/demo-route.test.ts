import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';

import { GET } from '../src/app/demo/route.js';
import { signSessionToken, verifySessionToken } from '../src/lib/server/session.js';

const ENV_KEYS = [
  'NODE_ENV',
  'API_BASE_URL',
  'API_ACCESS_TOKEN',
  'DASHBOARD_PASSWORD',
  'SESSION_SECRET',
  'DEMO_READ_ONLY_ENABLED',
] as const;

const saved = new Map<string, string | undefined>();

function setDemoEnv(enabled: string): void {
  for (const key of ENV_KEYS) {
    if (!saved.has(key)) {
      saved.set(key, process.env[key]);
    }
  }
  Object.assign(process.env, {
    NODE_ENV: 'test',
    API_BASE_URL: 'http://127.0.0.1:3001',
    API_ACCESS_TOKEN: 'test-api-token-0123456789abcdefghijklmnopqrstuvwxyz',
    DASHBOARD_PASSWORD: 'operator-password-for-tests',
    SESSION_SECRET: 'test-session-secret-0123456789abcdefghijklmnopqrstuvwxyz',
    DEMO_READ_ONLY_ENABLED: enabled,
  });
}

afterEach(() => {
  for (const [key, value] of saved) {
    if (value === undefined) {
      Reflect.deleteProperty(process.env, key);
    } else {
      process.env[key] = value;
    }
  }
  saved.clear();
});

describe('GET /demo', () => {
  it('redirects to login without issuing a cookie when demo mode is disabled', () => {
    setDemoEnv('false');
    const response = GET(new NextRequest('http://localhost/demo'));
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/login');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('issues a signed read-only session cookie when demo mode is enabled', () => {
    setDemoEnv('true');
    const response = GET(new NextRequest('http://localhost/demo'));
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/overview');
    expect(response.headers.get('cache-control')).toBe('no-store');

    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toContain('muxledger_session=');
    expect(setCookie?.toLowerCase()).toContain('httponly');
    expect(setCookie?.toLowerCase()).toContain('samesite=lax');

    const token = setCookie?.match(/muxledger_session=([^;]+)/)?.[1];
    const payload = verifySessionToken(token, {
      secret: 'test-session-secret-0123456789abcdefghijklmnopqrstuvwxyz',
    });
    expect(payload?.readOnly).toBe(true);
  });

  it('opens the requested page and leaves an operator signed in', () => {
    setDemoEnv('true');
    const token = signSessionToken({
      secret: 'test-session-secret-0123456789abcdefghijklmnopqrstuvwxyz',
    });
    const response = GET(
      new NextRequest('http://localhost/demo?next=/books', {
        headers: { cookie: `muxledger_session=${token}` },
      }),
    );
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/books');
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
