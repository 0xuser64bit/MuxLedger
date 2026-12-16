import { z } from 'zod';

const DEFAULT_API_BASE_URL = 'http://127.0.0.1:3001';

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

const webEnvSchema = z.object({
  API_BASE_URL: z.string().trim().min(1).refine(isHttpUrl).default(DEFAULT_API_BASE_URL),
});

export type WebEnv = Readonly<z.infer<typeof webEnvSchema>>;

export class WebEnvValidationError extends Error {
  readonly variables: readonly string[];

  constructor(variables: readonly string[]) {
    super(`Invalid web environment configuration: ${variables.join(', ')}`);
    this.name = 'WebEnvValidationError';
    this.variables = variables;
  }
}

/**
 * Validates server-side web configuration. Only server-rendered code should
 * call this; no environment value is exposed to browser bundles.
 */
export function loadWebEnv(
  source: Readonly<Record<string, string | undefined>> = process.env,
): WebEnv {
  const result = webEnvSchema.safeParse(source);

  if (!result.success) {
    const variables = [
      ...new Set(result.error.issues.map((issue) => issue.path.map(String).join('.') || 'env')),
    ];
    throw new WebEnvValidationError(variables);
  }

  return Object.freeze(result.data);
}
