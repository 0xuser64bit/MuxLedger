import { z } from 'zod';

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
});

export type Env = Readonly<z.infer<typeof envSchema>>;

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
 */
export function loadEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    throw new EnvValidationError(result.error.issues.map(formatIssue));
  }

  return Object.freeze(result.data);
}
