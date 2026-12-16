import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    server: 'src/server.ts',
    'worker/main': 'src/worker/main.ts',
    'db/migrate-cli': 'src/db/migrate-cli.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node26',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
});
