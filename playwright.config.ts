import { defineConfig } from '@playwright/test';

/**
 * The mobile regression suite runs against the built game (`dist/`), not the dev server:
 * `vite preview` serves exactly what ships. One worker keeps the shared group session and
 * canvas timing deterministic.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 240_000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Headless CI has no GPU: SwiftShader renders Phaser's 1080×1920 WebGL canvas at ~2 fps,
    // which makes timed boss windows untestable. Canvas 2D renders the same production bundle
    // at a normal test pace. The smoke asserts game state and input, not the WebGL pipeline.
    launchOptions: { args: ['--disable-3d-apis'] },
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
