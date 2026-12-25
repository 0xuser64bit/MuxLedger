import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as getCheckout } from '../src/app/api/checkout/[id]/route.js';
import { GET as getHealth } from '../src/app/api/health/route.js';
import robots from '../src/app/robots.js';
import sitemap from '../src/app/sitemap.js';
import { publicSiteUrl, siteUrl } from '../src/config/site.js';
import { createOperatorApiClient } from '../src/lib/server/operator-api.js';
import { signSessionToken } from '../src/lib/server/session.js';
import { proxy } from '../src/proxy.js';

const SECRET = 'test-session-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const TOKEN = 'test-api-token-0123456789abcdefghijklmnopqrstuvwxyz';
const INVOICE = '10000000-0000-4000-8000-000000000001';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('API_BASE_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('API_ACCESS_TOKEN', TOKEN);
  vi.stubEnv('DASHBOARD_PASSWORD', 'operator-password-for-tests');
  vi.stubEnv('SESSION_SECRET', SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('proxy', () => {
  const visit = (path: string, init: { method?: string; cookie?: string } = {}) =>
    proxy(
      new NextRequest(`http://localhost${path}`, {
        method: init.method ?? 'GET',
        ...(init.cookie ? { headers: { cookie: init.cookie } } : {}),
      }),
    );
  const policyOf = (response: Response) => response.headers.get('content-security-policy') ?? '';

  it('lets only scripts with this request’s nonce run', () => {
    const first = visit('/');
    const policy = policyOf(first);
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1] ?? '';
    expect(Buffer.from(nonce, 'base64')).toHaveLength(16);
    expect(policy).toContain("default-src 'self'");
    const scripts = policy.split('; ').find((directive) => directive.startsWith('script-src'));
    expect(scripts).not.toContain('unsafe');
    // Next.js reads the nonce from the request it renders.
    expect(first.headers.get('x-middleware-request-content-security-policy')).toBe(policy);
    expect(policyOf(visit('/'))).not.toBe(policy);
  });

  it('allows eval in development only', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(policyOf(visit('/'))).toContain("'unsafe-eval'");
  });

  it('sends visitors without a session from the console to the login page', () => {
    for (const path of ['/overview', '/invoices/export?status=paid', '/books']) {
      const location = new URL(visit(path).headers.get('location') ?? '');
      expect(location.pathname).toBe('/login');
      expect(location.searchParams.get('next') ?? '/overview').toBe(path);
    }
    const cookie = `muxledger_session=${signSessionToken({ secret: SECRET })}`;
    expect(visit('/books', { cookie }).headers.get('location')).toBeNull();
  });

  it('leaves public pages and look-alike paths alone', () => {
    for (const path of ['/', '/login', `/pay/${INVOICE}`, '/bookshelf']) {
      expect(visit(path).headers.get('location')).toBeNull();
    }
  });
});

describe('GET /api/health', () => {
  const check = async (fetchImpl: () => Promise<Response>) => {
    vi.stubGlobal('fetch', vi.fn(fetchImpl));
    const response = await getHealth(new Request('http://localhost/api/health'));
    return [response.status, await response.json()];
  };

  it('covers the site, the API and the worker', async () => {
    expect(await check(async () => json({ status: 'ok' }))).toEqual([
      200,
      { status: 'ok', worker: 'ok' },
    ]);
    expect(await check(async () => json({ status: 'stalled' }, 503))).toEqual([
      503,
      { status: 'degraded', worker: 'stalled' },
    ]);
    expect(
      await check(async () => {
        throw new TypeError('connect ECONNREFUSED 127.0.0.1:3001');
      }),
    ).toEqual([503, { status: 'api_unreachable' }]);
    expect(await check(async () => new Response('<html>', { status: 200 }))).toEqual([
      503,
      { status: 'api_unreachable' },
    ]);
  });

  it('keeps the path of an API that is not at the root of its host', async () => {
    vi.stubEnv('API_BASE_URL', 'https://host.example/muxledger/');
    await check(async () => json({ status: 'ok' }));
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe(
      'https://host.example/muxledger/health/worker',
    );
  });

  it('reports a bad configuration without naming it', async () => {
    vi.stubEnv('SESSION_SECRET', 'short');
    expect(await check(async () => json({ status: 'ok' }))).toEqual([
      503,
      { status: 'misconfigured' },
    ]);
  });
});

describe('GET /api/checkout/:id', () => {
  it('stops one client that asks far more often than a checkout page does', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ error: { code: 'invoice_not_found', message: 'x', requestId: 'r' } }, 404),
      ),
    );
    const ask = (address: string) =>
      getCheckout(new Request('http://localhost/', { headers: { 'x-forwarded-for': address } }), {
        params: Promise.resolve({ id: INVOICE }),
      });
    for (let count = 0; count < 600; count += 1) {
      expect((await ask('203.0.113.50')).status).toBe(404);
    }
    const refused = await ask('203.0.113.50');
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await ask('203.0.113.51')).status).toBe(404);
  });
});

describe('logging of API failures', () => {
  const failWith = async (respond: () => Promise<Response>) => {
    const written = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(respond));
    const api = createOperatorApiClient({
      API_BASE_URL: 'http://127.0.0.1:3001',
      API_ACCESS_TOKEN: TOKEN,
    });
    await expect(api.getInvoice(INVOICE)).rejects.toThrow();
    return written.mock.calls.map(([line]) => String(line));
  };
  const envelope = (code: string) => ({ error: { code, message: 'raw detail', requestId: 'r' } });

  it('writes what is needed to find the request, and no secret or link', async () => {
    const [line = ''] = await failWith(async () =>
      json(envelope('internal_error'), 500, { 'x-request-id': 'req-7' }),
    );
    expect(JSON.parse(line)).toMatchObject({
      level: 50,
      service: 'muxledger-web',
      msg: 'api.request_failed',
      status: 500,
      apiRequestId: 'req-7',
    });
    for (const secret of [TOKEN, INVOICE, 'raw detail']) {
      expect(line).not.toContain(secret);
    }
  });

  it('stays quiet about a missing record, but not about a rejected token', async () => {
    expect(await failWith(async () => json(envelope('invoice_not_found'), 404))).toEqual([]);
    expect(await failWith(async () => json(envelope('unauthorized'), 401))).toHaveLength(1);
  });
});

describe('site address', () => {
  it('comes from SITE_URL, then Vercel, then localhost', () => {
    const vercel = { VERCEL_PROJECT_PRODUCTION_URL: 'muxledger.example' };
    expect(siteUrl({ SITE_URL: 'https://pay.example', ...vercel }).href).toBe(
      'https://pay.example/',
    );
    expect(siteUrl({ SITE_URL: '', ...vercel }).href).toBe('https://muxledger.example/');
    expect(siteUrl({ SITE_URL: 'javascript:alert(1)' }).href).toBe('http://localhost:3000/');
    expect(siteUrl({}).href).toBe('http://localhost:3000/');
    expect(publicSiteUrl({ SITE_URL: 'pay.example' })).toBeNull();
  });

  it('is used by robots.txt and the sitemap', () => {
    vi.stubEnv('SITE_URL', 'https://pay.example');
    expect(robots().sitemap).toBe('https://pay.example/sitemap.xml');
    expect(sitemap()).toEqual([{ url: 'https://pay.example/' }]);
  });
});
