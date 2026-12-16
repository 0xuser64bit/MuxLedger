import { describe, expect, it } from 'vitest';

import {
  EXAMPLE_API_ACCESS_TOKEN,
  EXAMPLE_DASHBOARD_PASSWORD,
  EXAMPLE_SESSION_SECRET,
  WebEnvValidationError,
  assetDisplayConfig,
  loadOperatorEnv,
  loadWebEnv,
} from '../src/config/env.js';

const VALID_OPERATOR_ENV = {
  NODE_ENV: 'development',
  API_BASE_URL: 'http://127.0.0.1:3001',
  API_ACCESS_TOKEN: 'test-api-token-0123456789abcdefghijklmnopqrstuvwxyz',
  DASHBOARD_PASSWORD: 'operator-password-for-tests',
  SESSION_SECRET: 'test-session-secret-0123456789abcdefghijklmnopqrstuvwxyz',
  ASSET_CODE: 'xlm',
  ASSET_DECIMALS: '7',
} as const;

function expectWebEnvError(source: Record<string, string | undefined>, variable: string): void {
  try {
    loadWebEnv(source);
    throw new Error('Expected loadWebEnv to reject');
  } catch (error) {
    expect(error).toBeInstanceOf(WebEnvValidationError);
    const envError = error as WebEnvValidationError;
    expect(envError.variables).toContain(variable);
    for (const raw of Object.values(source)) {
      if (raw && raw.length > 8 && raw !== variable) {
        expect(envError.message).not.toContain(raw);
      }
    }
  }
}

function expectOperatorEnvError(
  source: Record<string, string | undefined>,
  variable: string,
): void {
  try {
    loadOperatorEnv(source);
    throw new Error('Expected loadOperatorEnv to reject');
  } catch (error) {
    expect(error).toBeInstanceOf(WebEnvValidationError);
    const envError = error as WebEnvValidationError;
    expect(envError.variables).toContain(variable);
    for (const [key, raw] of Object.entries(source)) {
      if (raw && raw.length > 8 && raw !== variable) {
        expect(envError.message).not.toContain(raw);
        expect(envError.message).not.toContain(`${key}=${raw}`);
      }
    }
  }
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

  it('parses optional display-only asset metadata', () => {
    expect(loadWebEnv({ ASSET_CODE: ' xlm ', ASSET_DECIMALS: '7' })).toEqual({
      API_BASE_URL: 'http://127.0.0.1:3001',
      ASSET_CODE: 'XLM',
      ASSET_DECIMALS: 7,
    });
    expect(loadWebEnv({ ASSET_CODE: '', ASSET_DECIMALS: '' })).toEqual({
      API_BASE_URL: 'http://127.0.0.1:3001',
    });
  });

  it.each([
    ['missing decimals', { ASSET_CODE: 'XLM' }, 'ASSET_CODE'],
    ['missing code', { ASSET_DECIMALS: '7' }, 'ASSET_CODE'],
    ['code too long', { ASSET_CODE: 'TOOLONGASSET1', ASSET_DECIMALS: '7' }, 'ASSET_CODE'],
    ['code with symbols', { ASSET_CODE: 'XLM!', ASSET_DECIMALS: '7' }, 'ASSET_CODE'],
    ['decimals above 18', { ASSET_CODE: 'XLM', ASSET_DECIMALS: '19' }, 'ASSET_DECIMALS'],
    ['negative decimals', { ASSET_CODE: 'XLM', ASSET_DECIMALS: '-1' }, 'ASSET_DECIMALS'],
    ['fractional decimals', { ASSET_CODE: 'XLM', ASSET_DECIMALS: '1.5' }, 'ASSET_DECIMALS'],
  ])('rejects invalid asset metadata: %s', (_label, source, variable) => {
    expectWebEnvError(source, variable);
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['not a URL', 'api.example.test'],
    ['unsupported scheme', 'ftp://api.example.test'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['secret-bearing invalid value', 'not-a-url-secret-value'],
  ])('rejects %s without echoing raw values', (_label, input) => {
    expectWebEnvError({ API_BASE_URL: input }, 'API_BASE_URL');
  });
});

describe('loadOperatorEnv', () => {
  it('parses a complete operator configuration including asset display metadata', () => {
    const env = loadOperatorEnv(VALID_OPERATOR_ENV);
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      API_BASE_URL: 'http://127.0.0.1:3001',
      API_ACCESS_TOKEN: VALID_OPERATOR_ENV.API_ACCESS_TOKEN,
      DASHBOARD_PASSWORD: VALID_OPERATOR_ENV.DASHBOARD_PASSWORD,
      SESSION_SECRET: VALID_OPERATOR_ENV.SESSION_SECRET,
      ASSET_CODE: 'XLM',
      ASSET_DECIMALS: 7,
    });
    expect(assetDisplayConfig(env)).toEqual({ code: 'XLM', decimals: 7 });
    expect(
      assetDisplayConfig(
        loadOperatorEnv({ ...VALID_OPERATOR_ENV, ASSET_CODE: '', ASSET_DECIMALS: '' }),
      ),
    ).toBeNull();
  });

  it.each([
    [
      'API_ACCESS_TOKEN missing',
      { ...VALID_OPERATOR_ENV, API_ACCESS_TOKEN: undefined },
      'API_ACCESS_TOKEN',
    ],
    [
      'API_ACCESS_TOKEN short',
      { ...VALID_OPERATOR_ENV, API_ACCESS_TOKEN: 'short' },
      'API_ACCESS_TOKEN',
    ],
    [
      'API_ACCESS_TOKEN whitespace',
      { ...VALID_OPERATOR_ENV, API_ACCESS_TOKEN: 'a'.repeat(20) + ' ' + 'b'.repeat(20) },
      'API_ACCESS_TOKEN',
    ],
    [
      'DASHBOARD_PASSWORD short',
      { ...VALID_OPERATOR_ENV, DASHBOARD_PASSWORD: 'short' },
      'DASHBOARD_PASSWORD',
    ],
    [
      'DASHBOARD_PASSWORD newline',
      { ...VALID_OPERATOR_ENV, DASHBOARD_PASSWORD: 'long\npassword-123' },
      'DASHBOARD_PASSWORD',
    ],
    [
      'SESSION_SECRET missing',
      { ...VALID_OPERATOR_ENV, SESSION_SECRET: undefined },
      'SESSION_SECRET',
    ],
    [
      'SESSION_SECRET whitespace',
      { ...VALID_OPERATOR_ENV, SESSION_SECRET: 's'.repeat(20) + ' ' + 't'.repeat(20) },
      'SESSION_SECRET',
    ],
    ['invalid NODE_ENV', { ...VALID_OPERATOR_ENV, NODE_ENV: 'staging' }, 'NODE_ENV'],
  ])('rejects %s without echoing raw values', (_label, source, variable) => {
    expectOperatorEnvError(source, variable);
  });

  it('rejects example placeholder secrets and non-loopback http API URLs in production', () => {
    expectOperatorEnvError(
      {
        ...VALID_OPERATOR_ENV,
        NODE_ENV: 'production',
        API_BASE_URL: 'https://api.example.test',
        API_ACCESS_TOKEN: EXAMPLE_API_ACCESS_TOKEN,
      },
      'API_ACCESS_TOKEN',
    );
    expectOperatorEnvError(
      {
        ...VALID_OPERATOR_ENV,
        NODE_ENV: 'production',
        API_BASE_URL: 'https://api.example.test',
        DASHBOARD_PASSWORD: EXAMPLE_DASHBOARD_PASSWORD,
      },
      'DASHBOARD_PASSWORD',
    );
    expectOperatorEnvError(
      {
        ...VALID_OPERATOR_ENV,
        NODE_ENV: 'production',
        API_BASE_URL: 'https://api.example.test',
        SESSION_SECRET: EXAMPLE_SESSION_SECRET,
      },
      'SESSION_SECRET',
    );
    expectOperatorEnvError(
      {
        ...VALID_OPERATOR_ENV,
        NODE_ENV: 'production',
        API_BASE_URL: 'http://api.example.test',
      },
      'API_BASE_URL',
    );
  });

  it('accepts production https and loopback http configuration with strong secrets', () => {
    expect(
      loadOperatorEnv({
        ...VALID_OPERATOR_ENV,
        NODE_ENV: 'production',
        API_BASE_URL: 'https://api.example.test',
      }),
    ).toMatchObject({ NODE_ENV: 'production', API_BASE_URL: 'https://api.example.test' });
    expect(
      loadOperatorEnv({
        ...VALID_OPERATOR_ENV,
        NODE_ENV: 'production',
        API_BASE_URL: 'http://127.0.0.1:3001',
      }),
    ).toMatchObject({ NODE_ENV: 'production' });
  });
});
