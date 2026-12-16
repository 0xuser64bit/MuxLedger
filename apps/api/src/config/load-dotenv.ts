import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

/**
 * Loads a local `.env` file when present. Existing process environment
 * variables take precedence, so CI and production configuration are never
 * overridden by a checked-out `.env` file.
 */
export function loadLocalEnvFile(path = '.env'): void {
  if (existsSync(path)) {
    loadEnvFile(path);
  }
}
