import { describe, expect, it } from 'vitest';

import { WebEnvValidationError, loadWebEnv } from '../src/config/env.js';

function expectEnvError(source: Record<string, string | undefined>): WebEnvValidationError {
  try {
    loadWebEnv(source);
  } catch (error) {
    expect(error).toBeInstanceOf(WebEnvValidationError);
    const envError = error as WebEnvValidationError;
    expect(envError.name).toBe('WebEnvValidationError');
    expect(envError.variables).toContain('API_BASE_URL');
    return envError;
  }
  throw new Error('Expected loadWebEnv to reject the environment');
}

describe('loadWebEnv', () => {
  it('defaults to the local development API', () => {
    expect(loadWebEnv({})).toEqual({ API_BASE_URL: 'http://127.0.0.1:3001' });
  });

  it('parses and normalizes an explicit http or https API base URL', () => {
    expect(loadWebEnv({ API_BASE_URL: ' https://api.example.test ' })).toEqual({
      API_BASE_URL: 'https://api.example.test',
    });
    expect(loadWebEnv({ API_BASE_URL: 'http://localhost:4000' })).toEqual({
      API_BASE_URL: 'http://localhost:4000',
    });
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['not a URL', 'api.example.test'],
    ['unsupported scheme', 'ftp://api.example.test'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['secret-bearing invalid value', 'not-a-url-secret-value'],
  ])('rejects %s without echoing raw values', (_label, input) => {
    const error = expectEnvError({ API_BASE_URL: input });

    if (input.length > 0) {
      expect(error.message).not.toContain(input);
    }
    expect(error.message).not.toContain('secret-value');
  });
});
