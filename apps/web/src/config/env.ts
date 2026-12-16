import { z } from 'zod';

const DEFAULT_API_BASE_URL = 'http://127.0.0.1:3001';

export const EXAMPLE_API_ACCESS_TOKEN = 'local-dev-token-change-me-0123456789abcdef';
export const EXAMPLE_DASHBOARD_PASSWORD = 'local-operator-password-change-me';
export const EXAMPLE_SESSION_SECRET = 'local-session-secret-change-me-0123456789abcdef';

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

function emptyToUndefined(value: unknown): unknown {
  return value === '' ? undefined : value;
}

const assetCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(12)
  .regex(/^[A-Za-z0-9]+$/)
  .transform((value) => value.toUpperCase());

const assetDecimalsSchema = z.coerce.number().int().min(0).max(18);

const webEnvSchema = z
  .object({
    API_BASE_URL: z.string().trim().min(1).refine(isHttpUrl).default(DEFAULT_API_BASE_URL),
    ASSET_CODE: z.preprocess(emptyToUndefined, assetCodeSchema.optional()),
    ASSET_DECIMALS: z.preprocess(emptyToUndefined, assetDecimalsSchema.optional()),
  })
  .superRefine((value, context) => {
    if ((value.ASSET_CODE === undefined) !== (value.ASSET_DECIMALS === undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['ASSET_CODE'],
        message: 'ASSET_CODE and ASSET_DECIMALS must be set together',
      });
    }
  });

const operatorEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_BASE_URL: z.string().trim().min(1).refine(isHttpUrl).default(DEFAULT_API_BASE_URL),
    API_ACCESS_TOKEN: z
      .string()
      .min(32)
      .max(512)
      .refine((value) => !/\s/.test(value)),
    DASHBOARD_PASSWORD: z
      .string()
      .min(12)
      .max(256)
      .refine((value) => !/[\r\n]/.test(value)),
    SESSION_SECRET: z
      .string()
      .min(32)
      .max(512)
      .refine((value) => !/\s/.test(value)),
    ASSET_CODE: z.preprocess(emptyToUndefined, assetCodeSchema.optional()),
    ASSET_DECIMALS: z.preprocess(emptyToUndefined, assetDecimalsSchema.optional()),
  })
  .superRefine((value, context) => {
    if ((value.ASSET_CODE === undefined) !== (value.ASSET_DECIMALS === undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['ASSET_CODE'],
        message: 'ASSET_CODE and ASSET_DECIMALS must be set together',
      });
    }
  });

export type WebEnv = Readonly<z.infer<typeof webEnvSchema>>;
export type OperatorEnv = Readonly<z.infer<typeof operatorEnvSchema>>;

export class WebEnvValidationError extends Error {
  readonly variables: readonly string[];

  constructor(variables: readonly string[]) {
    super(`Invalid web environment configuration: ${variables.join(', ')}`);
    this.name = 'WebEnvValidationError';
    this.variables = variables;
  }
}

function variableNames(issues: readonly z.core.$ZodIssue[]): string[] {
  return [...new Set(issues.map((issue) => issue.path.map(String).join('.') || 'env'))];
}

/**
 * Validates server-side web configuration. Only server-rendered code should
 * call this; no environment value is exposed to browser bundles. Errors list
 * variable names only and never echo raw values.
 */
export function loadWebEnv(
  source: Readonly<Record<string, string | undefined>> = process.env,
): WebEnv {
  const result = webEnvSchema.safeParse(source);

  if (!result.success) {
    throw new WebEnvValidationError(variableNames(result.error.issues));
  }

  return Object.freeze(result.data);
}

/**
 * Validates the complete server-only operator configuration. Production
 * deployments reject the documented example secrets and non-loopback HTTP API
 * URLs so local defaults cannot silently become a public deployment.
 */
export function loadOperatorEnv(
  source: Readonly<Record<string, string | undefined>> = process.env,
): OperatorEnv {
  const result = operatorEnvSchema.safeParse(source);

  if (!result.success) {
    throw new WebEnvValidationError(variableNames(result.error.issues));
  }

  const env = result.data;
  const issues: string[] = [];

  if (env.NODE_ENV === 'production') {
    if (env.API_ACCESS_TOKEN === EXAMPLE_API_ACCESS_TOKEN) {
      issues.push('API_ACCESS_TOKEN');
    }
    if (env.DASHBOARD_PASSWORD === EXAMPLE_DASHBOARD_PASSWORD) {
      issues.push('DASHBOARD_PASSWORD');
    }
    if (env.SESSION_SECRET === EXAMPLE_SESSION_SECRET) {
      issues.push('SESSION_SECRET');
    }
    const apiUrl = new URL(env.API_BASE_URL);
    if (apiUrl.protocol !== 'https:' && !isLoopbackHostname(apiUrl.hostname)) {
      issues.push('API_BASE_URL');
    }
  }

  if (issues.length > 0) {
    throw new WebEnvValidationError([...new Set(issues)]);
  }

  return Object.freeze(env);
}

export interface AssetDisplayConfig {
  readonly code: string;
  readonly decimals: number;
}

/** Returns display-only asset metadata when both fields are configured. */
export function assetDisplayConfig(
  env: Pick<OperatorEnv, 'ASSET_CODE' | 'ASSET_DECIMALS'>,
): AssetDisplayConfig | null {
  if (env.ASSET_CODE === undefined || env.ASSET_DECIMALS === undefined) {
    return null;
  }
  return { code: env.ASSET_CODE, decimals: env.ASSET_DECIMALS };
}
