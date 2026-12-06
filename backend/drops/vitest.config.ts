import { defineConfig } from 'vitest/config';

// Its own config, so vitest doesn't pick up the website's Vite config from the repo root.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
