import process from 'node:process';

import { EnvValidationError, loadEnv } from './env.js';
import { loadLocalEnvFile } from './load-dotenv.js';

loadLocalEnvFile();

try {
  loadEnv(process.env);
  process.stdout.write('Environment configuration is valid.\n');
} catch (error) {
  if (error instanceof EnvValidationError) {
    process.stderr.write(`${error.message}\n`);
  } else {
    process.stderr.write('Environment validation failed unexpectedly.\n');
  }
  process.exitCode = 1;
}
