import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { afterEach, describe, expect, it } from 'vitest';

import { loadLocalEnvFile } from '../src/config/load-dotenv.js';

const TEST_KEY = 'MUXLEDGER_TEST_DOTENV_VALUE';
const directories: string[] = [];

function makeEnvFile(contents: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-dotenv-'));
  directories.push(directory);
  const filePath = path.join(directory, '.env');
  writeFileSync(filePath, contents, 'utf8');
  return filePath;
}

afterEach(() => {
  delete process.env.MUXLEDGER_TEST_DOTENV_VALUE;
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('loadLocalEnvFile', () => {
  it('does nothing when the file does not exist', () => {
    expect(() => loadLocalEnvFile('/nonexistent/muxledger/.env')).not.toThrow();
  });

  it('loads variables from a present .env file', () => {
    const filePath = makeEnvFile(`${TEST_KEY}=from-file\n`);
    delete process.env.MUXLEDGER_TEST_DOTENV_VALUE;

    loadLocalEnvFile(filePath);

    expect(process.env.MUXLEDGER_TEST_DOTENV_VALUE).toBe('from-file');
  });

  it('does not override variables already present in the process environment', () => {
    const filePath = makeEnvFile(`${TEST_KEY}=from-file\n`);
    process.env.MUXLEDGER_TEST_DOTENV_VALUE = 'from-process';

    loadLocalEnvFile(filePath);

    expect(process.env.MUXLEDGER_TEST_DOTENV_VALUE).toBe('from-process');
  });
});
