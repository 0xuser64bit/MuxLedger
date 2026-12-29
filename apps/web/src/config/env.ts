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

const contractIdSchema = z.string().regex(/^C[A-Z2-7]{55}$/);

/** `USDC:7:CBIEL…`, and more of them after commas. */
const moreAssetsSchema = z
  .string()
  .default('')
  .transform((list) => list.split(',').flatMap((entry) => entry.trim() || []))
  .pipe(
    z
      .array(
        z
          .string()
          .transform((entry) => entry.split(':'))
          .pipe(
            z.tuple([
              assetCodeSchema,
              z
                .string()
                .regex(/^(\d|1[0-8])$/)
                .transform(Number),
              contractIdSchema,
            ]),
          )
          .transform(([code, decimals, contractId]) => ({ code, decimals, contractId })),
      )
      .max(9),
  );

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
    MORE_ASSETS: moreAssetsSchema,
    CCTP_RECEIVER_ID: z.preprocess(emptyToUndefined, contractIdSchema.optional()),
    DEMO_READ_ONLY_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SANDBOX_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .superRefine((value, context) => {
    if ((value.ASSET_CODE === undefined) !== (value.ASSET_DECIMALS === undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['ASSET_CODE'],
        message: 'ASSET_CODE and ASSET_DECIMALS must be set together',
      });
    }
    // Two assets that look alike on screen would make every amount ambiguous.
    const codes = [value.ASSET_CODE, ...value.MORE_ASSETS.map(({ code }) => code)];
    const contractIds = value.MORE_ASSETS.map(({ contractId }) => contractId);
    if (
      value.MORE_ASSETS.length > 0 &&
      (value.ASSET_CODE === undefined ||
        new Set(codes).size !== codes.length ||
        new Set(contractIds).size !== contractIds.length)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['MORE_ASSETS'],
        message: 'MORE_ASSETS needs ASSET_CODE, and no code or contract twice',
      });
    }
  });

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
  return [...new Set(issues.map((issue) => String(issue.path[0] ?? 'env')))];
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

export interface ListedAsset extends AssetDisplayConfig {
  readonly contractId: string;
}

/** How to write amounts in each asset that this deployment bills in. */
export interface AssetBook {
  /** Null shows base units, because nobody said what the asset is called. */
  readonly main: AssetDisplayConfig | null;
  readonly more: readonly ListedAsset[];
  /** Any contract that `more` does not list is the main asset. */
  readonly of: (assetContractId: string) => AssetDisplayConfig | null;
}

export function assetBook(
  env: Pick<OperatorEnv, 'ASSET_CODE' | 'ASSET_DECIMALS' | 'MORE_ASSETS'>,
): AssetBook {
  const main =
    env.ASSET_CODE === undefined || env.ASSET_DECIMALS === undefined
      ? null
      : { code: env.ASSET_CODE, decimals: env.ASSET_DECIMALS };
  const more = env.MORE_ASSETS;
  return {
    main,
    more,
    of: (assetContractId) => more.find(({ contractId }) => contractId === assetContractId) ?? main,
  };
}
