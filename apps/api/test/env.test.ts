import { describe, expect, it } from 'vitest';

import {
  EXAMPLE_API_ACCESS_TOKEN,
  EXAMPLE_STELLAR_ASSET_CONTRACT_ID,
  EXAMPLE_STELLAR_CONTRACT_ID,
  EnvValidationError,
  acceptedAssets,
  loadEnv,
} from '../src/config/env.js';
import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  TEST_OTHER_ASSET_CONTRACT_ID,
} from './helpers.js';

const baseEnv = {
  API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
  STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
  STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
};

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
  it('returns safe defaults when optional variables are absent', () => {
    expect(loadEnv(baseEnv)).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3001,
      LOG_LEVEL: 'info',
      DATABASE_PATH: './data/muxledger.db',
      API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
      STELLAR_NETWORK: 'testnet',
      STELLAR_RPC_URL: 'https://soroban-testnet.stellar.org',
      STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
      STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
      STELLAR_MORE_ASSET_CONTRACT_IDS: [],
      INGESTION_ENABLED: false,
      INGESTION_POLL_INTERVAL_MS: 5000,
      INGESTION_CONFIRMATION_LAG: 1,
    });
  });

  it('parses worker ingestion configuration exactly', () => {
    expect(
      loadEnv({
        ...baseEnv,
        INGESTION_ENABLED: 'true',
        INGESTION_POLL_INTERVAL_MS: '1500',
        INGESTION_CONFIRMATION_LAG: '0',
        INGESTION_START_LEDGER: '123456',
      }),
    ).toMatchObject({
      INGESTION_ENABLED: true,
      INGESTION_POLL_INTERVAL_MS: 1500,
      INGESTION_CONFIRMATION_LAG: 0,
      INGESTION_START_LEDGER: 123456,
    });

    expect(
      loadEnv({
        ...baseEnv,
        INGESTION_ENABLED: 'false',
        INGESTION_POLL_INTERVAL_MS: '300000',
        INGESTION_CONFIRMATION_LAG: '100',
        INGESTION_START_LEDGER: '',
      }),
    ).toMatchObject({
      INGESTION_ENABLED: false,
      INGESTION_POLL_INTERVAL_MS: 300000,
      INGESTION_CONFIRMATION_LAG: 100,
    });
  });

  it('parses explicit valid values and ignores unrelated environment variables', () => {
    expect(
      loadEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        HOST: ' 0.0.0.0 ',
        PORT: '8080',
        LOG_LEVEL: 'debug',
        DATABASE_PATH: './tmp/muxledger.db',
        STELLAR_RPC_URL: 'https://rpc.example.test/stellar',
        STELLAR_ASSET_CONTRACT_ID: 'CABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAFNSZ',
        PATH: '/usr/bin',
        UNRELATED_VALUE: 'ignored',
      }),
    ).toMatchObject({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: 8080,
      LOG_LEVEL: 'debug',
      DATABASE_PATH: './tmp/muxledger.db',
      STELLAR_NETWORK: 'testnet',
      STELLAR_RPC_URL: 'https://rpc.example.test/stellar',
    });
  });

  it('accepts loopback http RPC URLs for local development', () => {
    expect(
      loadEnv({ ...baseEnv, STELLAR_RPC_URL: 'http://localhost:8000/rpc' }).STELLAR_RPC_URL,
    ).toBe('http://localhost:8000/rpc');
    expect(
      loadEnv({ ...baseEnv, STELLAR_RPC_URL: 'http://127.0.0.1:8000/rpc' }).STELLAR_RPC_URL,
    ).toBe('http://127.0.0.1:8000/rpc');
  });

  it('accepts an in-memory SQLite path', () => {
    expect(loadEnv({ ...baseEnv, DATABASE_PATH: ':memory:' }).DATABASE_PATH).toBe(':memory:');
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
    expect(loadEnv({ ...baseEnv, LOG_LEVEL: input }).LOG_LEVEL).toBe(expected);
  });

  it.each([
    ['lower bound port', '1'],
    ['upper bound port', '65535'],
  ])('accepts %s', (_label, port) => {
    expect(loadEnv({ ...baseEnv, PORT: port }).PORT).toBe(Number(port));
  });

  it('reports all missing required variables', () => {
    const error = expectEnvError({});

    expect(error.issues).toHaveLength(3);
    const issues = error.issues.join('\n');
    expect(issues).toContain('API_ACCESS_TOKEN');
    expect(issues).toContain('STELLAR_CONTRACT_ID');
    expect(issues).toContain('STELLAR_ASSET_CONTRACT_ID');
  });

  it('reports all invalid variables without echoing raw values', () => {
    const error = expectEnvError({
      NODE_ENV: 'staging-secret-value',
      HOST: '   ',
      PORT: 'not-a-port-secret',
      LOG_LEVEL: 'verbose-secret-value',
      DATABASE_PATH: '   ',
      API_ACCESS_TOKEN: 'short-secret',
      STELLAR_CONTRACT_ID: 'G-SECRET-CONTRACT',
      STELLAR_ASSET_CONTRACT_ID: 'NOT-A-CONTRACT-SECRET',
      STELLAR_NETWORK: 'mainnet-secret',
    });

    expect(error.issues.length).toBeGreaterThanOrEqual(8);
    const issues = error.issues.join('\n');
    for (const variable of [
      'NODE_ENV',
      'HOST',
      'PORT',
      'LOG_LEVEL',
      'DATABASE_PATH',
      'API_ACCESS_TOKEN',
      'STELLAR_CONTRACT_ID',
      'STELLAR_ASSET_CONTRACT_ID',
      'STELLAR_NETWORK',
    ]) {
      expect(issues).toContain(variable);
    }
    for (const secret of [
      'staging-secret-value',
      'not-a-port-secret',
      'verbose-secret-value',
      'short-secret',
      'G-SECRET-CONTRACT',
      'NOT-A-CONTRACT-SECRET',
      'mainnet-secret',
    ]) {
      expect(error.message).not.toContain(secret);
    }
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
    ['DATABASE_PATH empty', { DATABASE_PATH: '' }],
    ['DATABASE_PATH whitespace', { DATABASE_PATH: '   ' }],
    ['DATABASE_PATH null byte', { DATABASE_PATH: './data/bad\u0000name.db' }],
    ['DATABASE_PATH too long', { DATABASE_PATH: 'a'.repeat(1025) }],
    ['API token too short', { API_ACCESS_TOKEN: 'a'.repeat(31) }],
    ['API token too long', { API_ACCESS_TOKEN: 'a'.repeat(513) }],
    ['API token whitespace', { API_ACCESS_TOKEN: `${'a'.repeat(20)} ${'b'.repeat(20)}` }],
    ['network mainnet', { STELLAR_NETWORK: 'mainnet' }],
    ['network empty', { STELLAR_NETWORK: '' }],
    ['RPC remote http', { STELLAR_RPC_URL: 'http://rpc.example.test' }],
    ['RPC ftp', { STELLAR_RPC_URL: 'ftp://rpc.example.test' }],
    ['RPC credentials', { STELLAR_RPC_URL: 'https://user:secret@rpc.example.test' }],
    ['RPC invalid', { STELLAR_RPC_URL: 'not-a-url' }],
    [
      'contract account',
      { STELLAR_CONTRACT_ID: 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ' },
    ],
    [
      'contract invalid checksum',
      { STELLAR_CONTRACT_ID: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KN' },
    ],
    [
      'asset contract invalid',
      { STELLAR_ASSET_CONTRACT_ID: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KN' },
    ],
    ['ingestion enabled empty', { INGESTION_ENABLED: '' }],
    ['ingestion enabled invalid', { INGESTION_ENABLED: 'yes' }],
    ['ingestion enabled uppercase', { INGESTION_ENABLED: 'TRUE' }],
    ['poll interval too low', { INGESTION_POLL_INTERVAL_MS: '999' }],
    ['poll interval too high', { INGESTION_POLL_INTERVAL_MS: '300001' }],
    ['poll interval fractional', { INGESTION_POLL_INTERVAL_MS: '1000.5' }],
    ['confirmation lag negative', { INGESTION_CONFIRMATION_LAG: '-1' }],
    ['confirmation lag too high', { INGESTION_CONFIRMATION_LAG: '101' }],
    ['start ledger negative', { INGESTION_START_LEDGER: '-1' }],
    ['start ledger too high', { INGESTION_START_LEDGER: '4294967296' }],
    ['start ledger fractional', { INGESTION_START_LEDGER: '1.5' }],
    ['start ledger not numeric', { INGESTION_START_LEDGER: 'abc' }],
    ['another asset that is no contract', { STELLAR_MORE_ASSET_CONTRACT_IDS: 'USDC' }],
    ['the main asset again', { STELLAR_MORE_ASSET_CONTRACT_IDS: TEST_ASSET_CONTRACT_ID }],
    [
      'another asset twice',
      {
        STELLAR_MORE_ASSET_CONTRACT_IDS: `${TEST_OTHER_ASSET_CONTRACT_ID},${TEST_OTHER_ASSET_CONTRACT_ID}`,
      },
    ],
  ])('rejects %s', (_label, override) => {
    expectEnvError({ ...baseEnv, ...override });
  });

  it('accepts more assets next to the main one', () => {
    expect(acceptedAssets(loadEnv(baseEnv))).toEqual([TEST_ASSET_CONTRACT_ID]);
    expect(
      acceptedAssets(loadEnv({ ...baseEnv, STELLAR_MORE_ASSET_CONTRACT_IDS: '' })),
    ).toHaveLength(1);
    const more = ` ${TEST_OTHER_ASSET_CONTRACT_ID} , ${TEST_CONTRACT_ID},`;
    expect(acceptedAssets(loadEnv({ ...baseEnv, STELLAR_MORE_ASSET_CONTRACT_IDS: more }))).toEqual([
      TEST_ASSET_CONTRACT_ID,
      TEST_OTHER_ASSET_CONTRACT_ID,
      TEST_CONTRACT_ID,
    ]);
  });

  it('rejects example placeholders in production without echoing values', () => {
    const error = expectEnvError({
      NODE_ENV: 'production',
      API_ACCESS_TOKEN: EXAMPLE_API_ACCESS_TOKEN,
      STELLAR_CONTRACT_ID: EXAMPLE_STELLAR_CONTRACT_ID,
      STELLAR_ASSET_CONTRACT_ID: EXAMPLE_STELLAR_ASSET_CONTRACT_ID,
    });
    const second = expectEnvError({
      ...baseEnv,
      NODE_ENV: 'production',
      STELLAR_MORE_ASSET_CONTRACT_IDS: EXAMPLE_STELLAR_ASSET_CONTRACT_ID,
      STELLAR_ASSET_CONTRACT_ID: TEST_OTHER_ASSET_CONTRACT_ID,
    });

    expect(second.message).toContain('STELLAR_MORE_ASSET_CONTRACT_IDS');
    expect(error.issues).toHaveLength(3);
    expect(error.issues.join('\n')).toContain('API_ACCESS_TOKEN');
    expect(error.issues.join('\n')).toContain('STELLAR_CONTRACT_ID');
    expect(error.issues.join('\n')).toContain('STELLAR_ASSET_CONTRACT_ID');
    expect(error.message).not.toContain(EXAMPLE_API_ACCESS_TOKEN);
  });

  it('allows explicit non-placeholder production configuration', () => {
    const env = loadEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      API_ACCESS_TOKEN: 'prod-token-0123456789abcdefghijklmnopqrstuvwxyz',
      STELLAR_CONTRACT_ID: 'CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR',
      STELLAR_ASSET_CONTRACT_ID: 'CABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAFNSZ',
    });
    expect(env.NODE_ENV).toBe('production');
  });
});
