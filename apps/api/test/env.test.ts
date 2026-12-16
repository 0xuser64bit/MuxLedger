import { describe, expect, it } from 'vitest';

import { EnvValidationError, loadEnv } from '../src/config/env.js';

function expectEnvError(source: Record<string, string | undefined>): EnvValidationError {
  try {
    loadEnv(source);
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError);
    const envError = error as EnvValidationError;
    expect(envError.name).toBe('EnvValidationError');
    expect(envError.issues.length).toBeGreaterThan(0);
    return envError;
  }
  throw new Error('Expected loadEnv to reject the environment');
}

describe('loadEnv', () => {
  it('returns safe development defaults when optional variables are absent', () => {
    expect(loadEnv({})).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3001,
      LOG_LEVEL: 'info',
    });
  });

  it('parses explicit valid values and ignores unrelated environment variables', () => {
    expect(
      loadEnv({
        NODE_ENV: 'production',
        HOST: ' 0.0.0.0 ',
        PORT: '8080',
        LOG_LEVEL: 'debug',
        PATH: '/usr/bin',
        UNRELATED_VALUE: 'ignored',
      }),
    ).toEqual({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: 8080,
      LOG_LEVEL: 'debug',
    });
  });

  it.each([
    ['fatal', 'fatal'],
    ['error', 'error'],
    ['warn', 'warn'],
    ['info', 'info'],
    ['debug', 'debug'],
    ['trace', 'trace'],
    ['silent', 'silent'],
  ] as const)('accepts log level %s', (input, expected) => {
    expect(loadEnv({ LOG_LEVEL: input }).LOG_LEVEL).toBe(expected);
  });

  it.each([
    ['lower bound port', '1'],
    ['upper bound port', '65535'],
  ])('accepts %s', (_label, port) => {
    expect(loadEnv({ PORT: port }).PORT).toBe(Number(port));
  });

  it('reports all invalid variables without echoing their raw values', () => {
    const error = expectEnvError({
      NODE_ENV: 'staging-secret-value',
      HOST: '   ',
      PORT: 'not-a-port-secret',
      LOG_LEVEL: 'verbose-secret-value',
    });

    expect(error.issues).toHaveLength(4);
    expect(error.issues.join('\n')).toContain('NODE_ENV');
    expect(error.issues.join('\n')).toContain('HOST');
    expect(error.issues.join('\n')).toContain('PORT');
    expect(error.issues.join('\n')).toContain('LOG_LEVEL');
    expect(error.message).not.toContain('staging-secret-value');
    expect(error.message).not.toContain('not-a-port-secret');
    expect(error.message).not.toContain('verbose-secret-value');
  });

  it.each([
    ['PORT zero', { PORT: '0' }],
    ['PORT too large', { PORT: '65536' }],
    ['PORT negative', { PORT: '-1' }],
    ['PORT fractional', { PORT: '3001.5' }],
    ['PORT empty', { PORT: '' }],
    ['HOST empty', { HOST: '' }],
    ['HOST too long', { HOST: 'a'.repeat(256) }],
    ['NODE_ENV empty', { NODE_ENV: '' }],
    ['LOG_LEVEL empty', { LOG_LEVEL: '' }],
  ])('rejects %s', (_label, source) => {
    expectEnvError(source);
  });
});
