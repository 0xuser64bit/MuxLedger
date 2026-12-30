import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

/** The process environment wins over the file. */
export function loadLocalEnvFile(path = '.env'): void {
  if (existsSync(path)) {
    loadEnvFile(path);
  }
}
