import { z } from 'zod';

import type { WebEnv } from '../config/env';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ApiHealthResult =
  | {
      status: 'reachable';
      service: 'muxledger-api';
      apiBaseUrl: string;
    }
  | {
      status: 'unreachable';
      reason: 'timeout' | 'network' | 'invalid_response';
      apiBaseUrl: string;
    };

const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('muxledger-api'),
});

export interface CheckApiHealthOptions {
  env: WebEnv;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Probes the API liveness endpoint from server-side code. All failures are
 * converted to a small, safe result value; raw errors and response bodies are
 * never returned to the page.
 */
export async function checkApiHealth({
  env,
  fetchImpl = fetch,
  timeoutMs = 1500,
}: CheckApiHealthOptions): Promise<ApiHealthResult> {
  const apiBaseUrl = env.API_BASE_URL;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${apiBaseUrl}/health`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) {
      return { status: 'unreachable', reason: 'invalid_response', apiBaseUrl };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { status: 'unreachable', reason: 'invalid_response', apiBaseUrl };
    }

    const parsed = healthResponseSchema.safeParse(body);
    if (!parsed.success) {
      return { status: 'unreachable', reason: 'invalid_response', apiBaseUrl };
    }

    return {
      status: 'reachable',
      service: parsed.data.service,
      apiBaseUrl,
    };
  } catch (error) {
    return {
      status: 'unreachable',
      reason: isAbortError(error) ? 'timeout' : 'network',
      apiBaseUrl,
    };
  } finally {
    clearTimeout(timeout);
  }
}
