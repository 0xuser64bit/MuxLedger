import { describe, expect, it } from 'vitest';

import { createLogger } from '../src/lib/logger.js';

function captureLogs() {
  const lines: string[] = [];
  const destination = {
    write(message: string): void {
      lines.push(message);
    },
  };
  const logger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'info' }, destination);
  return {
    logger,
    lines,
    entries(): Record<string, unknown>[] {
      return lines
        .join('')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    },
  };
}

describe('createLogger', () => {
  it('writes structured JSON with service and environment metadata', () => {
    const capture = captureLogs();

    capture.logger.info({ event: 'test.event' }, 'structured message');

    expect(capture.entries()).toHaveLength(1);
    const entry = capture.entries()[0];
    expect(entry?.service).toBe('muxledger-api');
    expect(entry?.env).toBe('test');
    expect(entry?.level).toBe(30);
    expect(entry?.msg).toBe('structured message');
    expect(entry?.event).toBe('test.event');
    expect(typeof entry?.time).toBe('string');
    expect(Number.isNaN(Date.parse(String(entry?.time)))).toBe(false);
  });

  it('redacts secrets in headers, nested objects, and top-level fields', () => {
    const capture = captureLogs();

    capture.logger.info(
      {
        req: {
          headers: { authorization: 'Bearer header-secret', cookie: 'session=cookie-secret' },
        },
        res: { headers: { 'set-cookie': 'session=response-secret' } },
        token: 'top-level-token-secret',
        password: 'top-level-password-secret',
        secret: 'top-level-secret-value',
        nested: { privateKey: 'nested-private-key-secret', seed: 'nested-seed-secret' },
      },
      'redaction check',
    );

    const raw = capture.lines.join('');
    expect(raw).not.toContain('header-secret');
    expect(raw).not.toContain('cookie-secret');
    expect(raw).not.toContain('response-secret');
    expect(raw).not.toContain('top-level-token-secret');
    expect(raw).not.toContain('top-level-password-secret');
    expect(raw).not.toContain('top-level-secret-value');
    expect(raw).not.toContain('nested-private-key-secret');
    expect(raw).not.toContain('nested-seed-secret');
    expect(raw).toContain('[REDACTED]');
  });

  it('respects the configured log level', () => {
    const capture = captureLogs();
    const quietLogger = createLogger(
      { NODE_ENV: 'test', LOG_LEVEL: 'warn' },
      {
        write(message: string): void {
          capture.lines.push(message);
        },
      },
    );

    quietLogger.info('should not appear');
    quietLogger.warn('should appear');

    expect(capture.lines.join('')).not.toContain('should not appear');
    expect(capture.lines.join('')).toContain('should appear');
  });
});
