import process from 'node:process';

import { EnvValidationError, loadEnv, type Env } from './env.js';

/** Reports a bad setting by its name and never shows its value. */
export function loadRuntimeConfigOrExit(
  source: Readonly<Record<string, string | undefined>> = process.env,
): Env | null {
  try {
    return loadEnv(source);
  } catch (error) {
    const message =
      error instanceof EnvValidationError ? error.message : 'Environment validation failed.';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
    return null;
  }
}
