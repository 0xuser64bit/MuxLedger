import { isContractAddress, isAllowedStellarRpcUrl } from '@muxledger/stellar';
import { z } from 'zod';

import { isWebhookSecret } from '../modules/webhooks/signature.js';

export const EXAMPLE_API_ACCESS_TOKEN = 'local-dev-token-change-me-0123456789abcdef';
export const EXAMPLE_STELLAR_CONTRACT_ID =
  'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
export const EXAMPLE_STELLAR_ASSET_CONTRACT_ID =
  'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526';

/** Each accepted asset is read on its own, so each adds requests to the RPC. */
const MAX_MORE_ASSETS = 9;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).max(255).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_PATH: z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .refine((value) => !value.includes('\0'))
    .default('./data/muxledger.db'),
  API_ACCESS_TOKEN: z
    .string()
    .min(32)
    .max(512)
    .refine((value) => !/\s/.test(value)),
  STELLAR_NETWORK: z.literal('testnet').default('testnet'),
  STELLAR_RPC_URL: z
    .string()
    .refine(isAllowedStellarRpcUrl)
    .default('https://soroban-testnet.stellar.org'),
  STELLAR_CONTRACT_ID: z.string().refine(isContractAddress),
  STELLAR_ASSET_CONTRACT_ID: z.string().refine(isContractAddress),
  STELLAR_MORE_ASSET_CONTRACT_IDS: z.preprocess(
    splitList,
    z.array(z.string().refine(isContractAddress)).max(MAX_MORE_ASSETS),
  ),
});

function emptyToUndefined(value: unknown): unknown {
  return value === '' ? undefined : value;
}

function splitList(value: unknown): unknown {
  if (value === undefined) {
    return [];
  }
  return typeof value === 'string'
    ? value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '')
    : value;
}

const MAX_LEDGER = 4_294_967_295;
const envSchemaWithIngestion = envSchema.extend({
  INGESTION_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  INGESTION_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(300_000).default(5000),
  INGESTION_CONFIRMATION_LAG: z.coerce.number().int().min(0).max(100).default(1),
  INGESTION_START_LEDGER: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).max(MAX_LEDGER).optional(),
  ),
  // HTTPS, or HTTP to this machine: the same rule as the RPC URL.
  WEBHOOK_URL: z.preprocess(
    emptyToUndefined,
    z.string().max(2048).refine(isAllowedStellarRpcUrl).optional(),
  ),
  WEBHOOK_SECRET: z.preprocess(emptyToUndefined, z.string().refine(isWebhookSecret).optional()),
});

export type Env = Readonly<z.infer<typeof envSchemaWithIngestion>>;

/** Every asset invoices can be billed in. The first is used when none is named. */
export function acceptedAssets(
  config: Pick<Env, 'STELLAR_ASSET_CONTRACT_ID' | 'STELLAR_MORE_ASSET_CONTRACT_IDS'>,
): readonly [main: string, ...more: string[]] {
  return [config.STELLAR_ASSET_CONTRACT_ID, ...config.STELLAR_MORE_ASSET_CONTRACT_IDS];
}

export class EnvValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid environment configuration:\n${issues.map((issue) => `- ${issue}`).join('\n')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

/**
 * Formats a Zod issue using only schema paths, issue codes, and schema-owned
 * enum values. Raw environment input is never echoed into error messages.
 */
function formatIssue(issue: z.core.$ZodIssue): string {
  const variable = issue.path.map(String).join('.') || 'environment';

  if (issue.code === 'invalid_value') {
    const allowed = issue.values.filter((value): value is string => typeof value === 'string');
    return `${variable}: must be one of [${allowed.join(', ')}]`;
  }

  if (issue.code === 'too_small' || issue.code === 'too_big') {
    return `${variable}: ${issue.code === 'too_small' ? 'is below the minimum' : 'exceeds the maximum'}`;
  }

  return `${variable}: is invalid (${issue.code})`;
}

/**
 * Validates environment configuration once at process startup. Unknown
 * variables are ignored; invalid variables fail with a sanitized error.
 * Example placeholder contracts and secrets are rejected in production.
 */
export function loadEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const result = envSchemaWithIngestion.safeParse(source);

  if (!result.success) {
    throw new EnvValidationError(result.error.issues.map(formatIssue));
  }

  const env = result.data;

  if ((env.WEBHOOK_URL === undefined) !== (env.WEBHOOK_SECRET === undefined)) {
    throw new EnvValidationError(['WEBHOOK_URL: must be set together with WEBHOOK_SECRET']);
  }

  // Two loops on one cursor would each move it past payments the other has not stored.
  if (new Set(acceptedAssets(env)).size !== acceptedAssets(env).length) {
    throw new EnvValidationError(['STELLAR_MORE_ASSET_CONTRACT_IDS: lists an asset twice']);
  }

  if (env.NODE_ENV === 'production') {
    const issues: string[] = [];
    if (env.API_ACCESS_TOKEN === EXAMPLE_API_ACCESS_TOKEN) {
      issues.push('API_ACCESS_TOKEN: must not use the example placeholder in production');
    }
    if (env.STELLAR_CONTRACT_ID === EXAMPLE_STELLAR_CONTRACT_ID) {
      issues.push('STELLAR_CONTRACT_ID: must not use the example placeholder in production');
    }
    if (env.STELLAR_ASSET_CONTRACT_ID === EXAMPLE_STELLAR_ASSET_CONTRACT_ID) {
      issues.push('STELLAR_ASSET_CONTRACT_ID: must not use the example placeholder in production');
    }
    if (env.STELLAR_MORE_ASSET_CONTRACT_IDS.includes(EXAMPLE_STELLAR_ASSET_CONTRACT_ID)) {
      issues.push(
        'STELLAR_MORE_ASSET_CONTRACT_IDS: must not use the example placeholder in production',
      );
    }
    if (issues.length > 0) {
      throw new EnvValidationError(issues);
    }
  }

  return Object.freeze(env);
}
