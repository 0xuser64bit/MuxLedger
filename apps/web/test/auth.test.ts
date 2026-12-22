import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { cookiesMock, redirectMock } = vi.hoisted(() => ({
  cookiesMock: vi.fn(),
  redirectMock: vi.fn((target: string): never => {
    throw new Error(`REDIRECT:${target}`);
  }),
}));

vi.mock('next/headers', () => ({
  cookies: cookiesMock,
}));

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
}));

import { requireOperatorAction, requireOperatorSession } from '../src/lib/server/auth.js';
import { signSessionToken } from '../src/lib/server/session.js';

const SESSION_SECRET = 'test-session-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const saved = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of ['API_BASE_URL', 'API_ACCESS_TOKEN', 'DASHBOARD_PASSWORD', 'SESSION_SECRET']) {
    if (!saved.has(key)) {
      saved.set(key, process.env[key]);
    }
  }
  Object.assign(process.env, {
    API_BASE_URL: 'http://127.0.0.1:3001',
    API_ACCESS_TOKEN: 'test-api-token-0123456789abcdefghijklmnopqrstuvwxyz',
    DASHBOARD_PASSWORD: 'operator-password-for-tests',
    SESSION_SECRET,
  });
  cookiesMock.mockReset();
  redirectMock.mockClear();
});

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

function setCookie(value: string | undefined): void {
  cookiesMock.mockResolvedValue({
    get: (name: string) => (name === 'muxledger_session' && value ? { value } : undefined),
  });
}

describe('operator auth helpers', () => {
  it('allows mutations for an operator session', async () => {
    setCookie(signSessionToken({ secret: SESSION_SECRET }));
    const session = await requireOperatorSession();
    expect(session.readOnly).toBe(false);
    await expect(requireOperatorAction()).resolves.toMatchObject({ allowed: true });
  });

  it('denies mutations for a read-only demo session', async () => {
    setCookie(signSessionToken({ secret: SESSION_SECRET, readOnly: true }));
    const session = await requireOperatorSession();
    expect(session.readOnly).toBe(true);
    await expect(requireOperatorAction()).resolves.toEqual({ allowed: false, readOnly: true });
  });

  it('redirects missing or invalid sessions to login', async () => {
    setCookie(undefined);
    await expect(requireOperatorSession('/invoices')).rejects.toThrow(
      'REDIRECT:/login?next=%2Finvoices',
    );
    setCookie('v1.invalid.signature');
    await expect(requireOperatorAction()).rejects.toThrow('REDIRECT:/login');
  });
});
