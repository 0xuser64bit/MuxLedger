import { NextResponse } from 'next/server';
import { z } from 'zod';

import { loadOperatorEnv } from '../../../config/env';
import { publicApiRateLimiter } from '../../../lib/server/limiters';
import { clientRateLimitKey } from '../../../lib/server/rate-limit';

export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 3000;
const workerSchema = z.object({
  status: z.enum(['ok', 'disabled', 'starting', 'stalled', 'failing']),
});

type Health =
  | { readonly status: 'ok' | 'degraded'; readonly worker: string }
  | { readonly status: 'misconfigured' | 'api_unreachable' | 'rate_limited' };

function answer(code: number, health: Health): NextResponse<Health> {
  return NextResponse.json(health, { status: code, headers: { 'cache-control': 'no-store' } });
}

/** For an uptime monitor: one public address that covers the site, the API and the worker. */
export async function GET(request: Request): Promise<NextResponse<Health>> {
  if (!publicApiRateLimiter.take(clientRateLimitKey((name) => request.headers.get(name))).allowed) {
    return answer(429, { status: 'rate_limited' });
  }
  let baseUrl: string;
  try {
    baseUrl = loadOperatorEnv().API_BASE_URL;
  } catch {
    return answer(503, { status: 'misconfigured' });
  }
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/health/worker`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const worker = workerSchema.parse(await response.json()).status;
    return response.ok
      ? answer(200, { status: 'ok', worker })
      : answer(503, { status: 'degraded', worker });
  } catch {
    return answer(503, { status: 'api_unreachable' });
  }
}
