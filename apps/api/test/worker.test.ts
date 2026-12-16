import { describe, expect, it } from 'vitest';

import { createLogger } from '../src/lib/logger.js';
import { startWorker } from '../src/worker/runtime.js';

function captureLogs() {
  const lines: string[] = [];
  const logger = createLogger(
    { NODE_ENV: 'test', LOG_LEVEL: 'info' },
    {
      write(message: string): void {
        lines.push(message);
      },
    },
  );
  return {
    logger,
    entries(): Record<string, unknown>[] {
      const raw = lines.join('').trim();
      if (raw.length === 0) {
        return [];
      }
      return raw.split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    },
  };
}

function makeFakeDatabase() {
  const calls = { pings: 0, closes: 0 };
  return {
    calls,
    database: {
      ping(): void {
        calls.pings += 1;
      },
      close(): void {
        calls.closes += 1;
      },
    },
  };
}

describe('startWorker', () => {
  it('checks database readiness, logs start, and stops idempotently', async () => {
    const capture = captureLogs();
    const { calls, database } = makeFakeDatabase();

    const runtime = startWorker({ logger: capture.logger, database });
    expect(calls).toEqual({ pings: 1, closes: 0 });

    await runtime.stop();
    await runtime.stop();

    expect(calls).toEqual({ pings: 1, closes: 1 });
    expect(capture.entries().map((entry) => entry.msg)).toEqual([
      'worker.started',
      'worker.stopped',
    ]);
  });

  it('fails to start without logging started when the database check fails', () => {
    const capture = captureLogs();
    const calls = { closes: 0 };
    const database = {
      ping(): void {
        throw new Error('database unavailable');
      },
      close(): void {
        calls.closes += 1;
      },
    };

    expect(() => startWorker({ logger: capture.logger, database })).toThrow('database unavailable');
    expect(calls.closes).toBe(0);
    expect(capture.entries()).toHaveLength(0);
  });
});
