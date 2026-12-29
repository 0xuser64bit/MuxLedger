import { describe, expect, it } from 'vitest';

import {
  EXAMPLE_API_ACCESS_TOKEN,
  EXAMPLE_DASHBOARD_PASSWORD,
  EXAMPLE_SESSION_SECRET,
  WebEnvValidationError,
  assetBook,
  loadOperatorEnv,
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
      DEMO_READ_ONLY_ENABLED: false,
    });
    expect(
      loadOperatorEnv({ ...VALID_OPERATOR_ENV, DEMO_READ_ONLY_ENABLED: 'true' })
        .DEMO_READ_ONLY_ENABLED,
    ).toBe(true);
    expect(
      loadOperatorEnv({ ...VALID_OPERATOR_ENV, DEMO_READ_ONLY_ENABLED: 'false' })
        .DEMO_READ_ONLY_ENABLED,
    ).toBe(false);
    expect(env.MORE_ASSETS).toEqual([]);
    expect(assetBook(env).main).toEqual({ code: 'XLM', decimals: 7 });
    expect(
      assetBook(loadOperatorEnv({ ...VALID_OPERATOR_ENV, ASSET_CODE: '', ASSET_DECIMALS: '' }))
        .main,
    ).toBeNull();
  });

  const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';

  it('names each further asset by its contract, and everything else after the main one', () => {
    const assets = assetBook(
      loadOperatorEnv({ ...VALID_OPERATOR_ENV, MORE_ASSETS: ` usdc:7:${USDC}, ` }),
    );
    expect(assets.more).toEqual([{ code: 'USDC', decimals: 7, contractId: USDC }]);
    expect(assets.of(USDC)?.code).toBe('USDC');
    expect(assets.of('CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526')?.code).toBe('XLM');
  });

  it.each([
    ['no contract', 'USDC:7'],
    ['no decimals', `USDC::${USDC}`],
    ['too many decimals', `USDC:19:${USDC}`],
    [
      'an account for a contract',
      'USDC:7:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    ],
    ['the code of the main asset', `XLM:7:${USDC}`],
    ['one contract twice', `USDC:7:${USDC},EURC:7:${USDC}`],
  ])('rejects a further asset with %s', (_label, value) => {
    expectOperatorEnvError({ ...VALID_OPERATOR_ENV, MORE_ASSETS: value }, 'MORE_ASSETS');
  });

  it('takes payments from Base only when it knows the contract that receives them', () => {
    const load = (value: string) =>
      loadOperatorEnv({ ...VALID_OPERATOR_ENV, CCTP_RECEIVER_ID: value }).CCTP_RECEIVER_ID;
    expect(loadOperatorEnv(VALID_OPERATOR_ENV).CCTP_RECEIVER_ID).toBeUndefined();
    expect(load('')).toBeUndefined();
    expect(load(USDC)).toBe(USDC);
    expectOperatorEnvError(
      { ...VALID_OPERATOR_ENV, CCTP_RECEIVER_ID: '0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA' },
      'CCTP_RECEIVER_ID',
    );
  });

  it('rejects further assets next to a main one without a name', () => {
    expectOperatorEnvError(
      {
        ...VALID_OPERATOR_ENV,
        ASSET_CODE: '',
        ASSET_DECIMALS: '',
        MORE_ASSETS: `USDC:7:${USDC}`,
      },
      'MORE_ASSETS',
    );
  });

  it.each([
    ['missing decimals', { ASSET_CODE: 'XLM', ASSET_DECIMALS: undefined }, 'ASSET_CODE'],
    ['missing code', { ASSET_CODE: undefined, ASSET_DECIMALS: '7' }, 'ASSET_CODE'],
    ['code too long', { ASSET_CODE: 'TOOLONGASSET1', ASSET_DECIMALS: '7' }, 'ASSET_CODE'],
    ['code with symbols', { ASSET_CODE: 'XLM!', ASSET_DECIMALS: '7' }, 'ASSET_CODE'],
    ['decimals above 18', { ASSET_CODE: 'XLM', ASSET_DECIMALS: '19' }, 'ASSET_DECIMALS'],
    ['negative decimals', { ASSET_CODE: 'XLM', ASSET_DECIMALS: '-1' }, 'ASSET_DECIMALS'],
    ['fractional decimals', { ASSET_CODE: 'XLM', ASSET_DECIMALS: '1.5' }, 'ASSET_DECIMALS'],
  ])('rejects invalid asset metadata: %s', (_label, overrides, variable) => {
    expectOperatorEnvError({ ...VALID_OPERATOR_ENV, ...overrides }, variable);
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['not a URL', 'api.example.test'],
    ['unsupported scheme', 'ftp://api.example.test'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['secret-bearing invalid value', 'not-a-url-secret-value'],
  ])('rejects %s API_BASE_URL without echoing raw values', (_label, input) => {
    expectOperatorEnvError(
      {
        ...VALID_OPERATOR_ENV,
        API_ACCESS_TOKEN: 'synthetic-operator-token-0123456789abcdef',
        API_BASE_URL: input,
      },
      'API_BASE_URL',
    );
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
    [
      'invalid DEMO_READ_ONLY_ENABLED',
      { ...VALID_OPERATOR_ENV, DEMO_READ_ONLY_ENABLED: 'yes' },
      'DEMO_READ_ONLY_ENABLED',
    ],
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
