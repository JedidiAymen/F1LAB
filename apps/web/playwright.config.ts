import { defineConfig, devices } from '@playwright/test'

const webPort = process.env.F1LAB_E2E_WEB_PORT ?? '5181'
const apiPort = process.env.F1LAB_E2E_API_PORT ?? '8011'
const webUrl = `http://127.0.0.1:${webPort}`
const apiUrl = `http://127.0.0.1:${apiPort}`

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 30_000,
  outputDir: '../../data/processed/browser_tests/results',
  reporter: [
    ['list'],
    [
      'html',
      {
        outputFolder: '../../data/processed/browser_tests/report',
        open: 'never',
      },
    ],
  ],
  use: {
    baseURL: process.env.F1LAB_E2E_BASE_URL ?? webUrl,
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
  webServer: process.env.F1LAB_E2E_BASE_URL ? [] : [
    {
      command:
        `../../.venv/bin/uvicorn f1_racelab.api:app --host 127.0.0.1 --port ${apiPort}`,
      url: `${apiUrl}/api/v1/replays`,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${webPort} --strictPort`,
      url: webUrl,
      env: { F1LAB_API_URL: apiUrl },
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
  ],
})
