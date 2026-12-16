import { describe, expect, it, vi } from 'vitest';

import { checkApiHealth, type FetchLike } from '../src/lib/api-health.js';

const env = { API_BASE_URL: 'http://api.test' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('checkApiHealth', () => {
  it('calls GET /health with no-store caching and returns reachable on the expected envelope', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      jsonResponse({ status: 'ok', service: 'muxledger-api' }),
    );

    const result = await checkApiHealth({ env, fetchImpl });

    expect(result).toEqual({
      status: 'reachable',
      service: 'muxledger-api',
      apiBaseUrl: 'http://api.test',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe('http://api.test/health');
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.headers).toEqual({ accept: 'application/json' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['non-2xx status', () => jsonResponse({ status: 'ok' }, 503)],
    ['malformed JSON', () => new Response('not-json', { status: 200 })],
    ['unexpected body', () => jsonResponse({ status: 'ok', service: 'another-service' })],
    ['missing fields', () => jsonResponse({ status: 'ok' })],
  ])(
    'returns invalid_response for %s without exposing body details',
    async (_label, makeResponse) => {
      const fetchImpl = vi.fn<FetchLike>(async () => makeResponse());

      const result = await checkApiHealth({ env, fetchImpl });

      expect(result).toEqual({
        status: 'unreachable',
        reason: 'invalid_response',
        apiBaseUrl: 'http://api.test',
      });
      expect(JSON.stringify(result)).not.toContain('another-service');
    },
  );

  it('returns network when fetch rejects', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => {
      throw new Error('connect ECONNREFUSED internal-host-detail');
    });

    const result = await checkApiHealth({ env, fetchImpl });

    expect(result).toEqual({
      status: 'unreachable',
      reason: 'network',
      apiBaseUrl: 'http://api.test',
    });
    expect(JSON.stringify(result)).not.toContain('internal-host-detail');
  });

  it('aborts a slow request and returns timeout', async () => {
    const fetchImpl: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });

    const result = await checkApiHealth({ env, fetchImpl, timeoutMs: 5 });

    expect(result).toEqual({
      status: 'unreachable',
      reason: 'timeout',
      apiBaseUrl: 'http://api.test',
    });
  });
});
