import { defineConfig } from '@playwright/test';

// PADLAB.Web supports Chrome and Edge only (decision 2).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:4173',
    // Most tests start on BUILD; tests/e2e/start.spec.ts turns the START screen back on.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://localhost:4173',
          localStorage: [
            { name: 'padlab.showStart', value: '0' },
            { name: 'padlab.splash', value: '0' }, // straight in; start.spec.ts plays the splash
          ],
        },
      ],
    },
    // Optional: point at an already-installed Chromium (PW_CHROMIUM=/path/to/chrome).
    ...(process.env.PW_CHROMIUM ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } } : {}),
  },
  webServer: {
    command: 'pnpm preview --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'chrome', use: { browserName: 'chromium', channel: process.env.CI ? undefined : 'chrome' } },
    { name: 'edge', use: { browserName: 'chromium', channel: 'msedge' } },
  ],
});
