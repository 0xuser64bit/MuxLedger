import process from 'node:process';

import { EnvValidationError, loadEnv, type Env } from './env.js';

/**
 * Loads and validates process configuration for an entry point. Invalid
 * configuration is reported to stderr without values and sets a failing exit
 * code, allowing entry points to return before opening resources.
 */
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
