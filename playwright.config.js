import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './qa/tests',
  timeout: 45000,
  retries: 1,
  workers: 1, // Sequential to avoid session conflicts
  reporter: [['list'], ['json', { outputFile: 'qa/playwright_results.json' }]],
  use: {
    headless: true,
    viewport: { width: 1280, height: 720 },
    screenshot: 'only-on-failure',
    video: 'off',
    trace: 'off',
    // Ignore geolocation permission errors
    ignoreHTTPSErrors: true,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Grant geolocation permission
        permissions: ['geolocation'],
        geolocation: { latitude: 32.0853, longitude: 34.7818 }, // Tel Aviv
      },
    },
  ],
})
