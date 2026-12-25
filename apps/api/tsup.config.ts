import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    server: 'src/server.ts',
    'worker/main': 'src/worker/main.ts',
    'worker/health-cli': 'src/worker/health-cli.ts',
    'db/migrate-cli': 'src/db/migrate-cli.ts',
    'db/backup-cli': 'src/db/backup-cli.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node26',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  // Workspace packages export TypeScript source; bundle them into the API
  // artifacts so `node dist/*.js` runs without a separate package build step.
  noExternal: ['@muxledger/domain', '@muxledger/stellar'],
});
