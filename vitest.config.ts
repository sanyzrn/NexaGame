import { defineConfig } from 'vitest/config';

/** Unit tests live beside the source (src test folders); Playwright owns tests/e2e. */
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.spec.ts'],
  },
});
