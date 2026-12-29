import { afterEach, describe, expect, it, vi } from 'vitest';

import { createLogger } from '../src/lib/logger.js';
import { IngestionAbortedError } from '../src/modules/ingestion/errors.js';
import { startWorker, type WorkerIngestion } from '../src/worker/runtime.js';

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

const runtimes: { stop(): Promise<void> }[] = [];

afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
});

describe('startWorker', () => {
  it('checks database readiness, logs disabled ingestion, and stops idempotently', async () => {
    const capture = captureLogs();
    const { calls, database } = makeFakeDatabase();

    const runtime = startWorker({ logger: capture.logger, database });
    runtimes.push(runtime);
    expect(calls).toEqual({ pings: 1, closes: 0 });

    await runtime.stop();
    await runtime.stop();

    expect(calls).toEqual({ pings: 1, closes: 1 });
    expect(capture.entries().map((entry) => entry.msg)).toEqual([
      'worker.started',
      'worker.ingestion_disabled',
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

  it('polls sequentially, logs failures safely, and aborts/waits on stop', async () => {
    const capture = captureLogs();
    const { calls, database } = makeFakeDatabase();
    let inFlight = 0;
    let maxInFlight = 0;
    let polls = 0;
    let pollStartedResolve: (() => void) | undefined;
    const pollStarted = new Promise<void>((resolve) => {
      pollStartedResolve = resolve;
    });
    let releaseSecondPoll: (() => void) | undefined;

    const ingestion: WorkerIngestion = {
      streamKey: 'stream',
      async pollOnce(signal?: AbortSignal): Promise<void> {
        polls += 1;
        const pollNumber = polls;
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        pollStartedResolve?.();

        try {
          if (pollNumber === 1) {
            return;
          }
          await new Promise<void>((resolve, reject) => {
            releaseSecondPoll = resolve;
            if (signal?.aborted) {
              reject(new IngestionAbortedError());
              return;
            }
            signal?.addEventListener(
              'abort',
              () => {
                reject(new IngestionAbortedError());
              },
              { once: true },
            );
          });
        } finally {
          inFlight -= 1;
        }
      },
    };

    const runtime = startWorker({
      logger: capture.logger,
      database,
      ingestion: [ingestion],
      pollIntervalMs: 5,
    });
    runtimes.push(runtime);

    await pollStarted;
    await vi.waitFor(() => expect(polls).toBeGreaterThanOrEqual(2));
    expect(maxInFlight).toBe(1);

    const stopped = runtime.stop();
    releaseSecondPoll?.();
    await stopped;

    expect(calls.closes).toBe(1);
    expect(inFlight).toBe(0);
    expect(capture.entries().map((entry) => entry.msg)).toEqual(
      expect.arrayContaining(['worker.started', 'worker.ingestion_enabled', 'worker.stopped']),
    );
  });

  it('logs poll failures and keeps retrying without crashing', async () => {
    const capture = captureLogs();
    const { database } = makeFakeDatabase();
    let polls = 0;
    const ingestion: WorkerIngestion = {
      streamKey: 'broken-stream',
      async pollOnce(): Promise<void> {
        polls += 1;
        throw new Error('RPC unavailable');
      },
    };

    const runtime = startWorker({
      logger: capture.logger,
      database,
      ingestion: [ingestion],
      pollIntervalMs: 5,
    });
    runtimes.push(runtime);

    await vi.waitFor(() => expect(polls).toBeGreaterThanOrEqual(2));
    expect(capture.entries()).toContainEqual(
      expect.objectContaining({ msg: 'ingestion.poll_failed', streamKey: 'broken-stream' }),
    );

    await runtime.stop();
    expect(capture.entries().map((entry) => entry.msg)).toContain('worker.stopped');
  });

  it('keeps reading one asset while another fails or hangs', async () => {
    const { database } = makeFakeDatabase();
    let polls = 0;
    const runtime = startWorker({
      logger: captureLogs().logger,
      database,
      ingestion: [
        { streamKey: 'failing', pollOnce: () => Promise.reject(new Error('RPC unavailable')) },
        {
          streamKey: 'hanging',
          pollOnce: (signal) =>
            new Promise((_resolve, reject) => {
              signal?.addEventListener('abort', () => reject(new IngestionAbortedError()));
            }),
        },
        {
          streamKey: 'healthy',
          pollOnce: async () => {
            polls += 1;
          },
        },
      ],
      pollIntervalMs: 5,
    });
    runtimes.push(runtime);
    await vi.waitFor(() => expect(polls).toBeGreaterThanOrEqual(3));
  });
});
