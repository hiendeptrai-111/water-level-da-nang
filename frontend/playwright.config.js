import { defineConfig } from '@playwright/test'

// E2E: three main flows against a real Django (fresh database water_level_e2e, port 8001) and
// the Vite dev server (port 5174), in the installed Google Chrome (no browser download).
// Run: npm run e2e   (needs Postgres.app running and the backend virtualenv)
export default defineConfig({
  testDir: './e2e',
  testIgnore: ['screens/**', 'kich-ban/**'],   // screenshots: npm run screenshots / npm run kich-ban
  timeout: 90 * 1000,
  expect: { timeout: 15 * 1000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5174',
    channel: 'chrome',
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
  },
  outputDir: './e2e/.out/results',
  webServer: [
    {
      command: './e2e/start-backend.sh',
      url: 'http://localhost:8001/api/site/',
      timeout: 180 * 1000,
      reuseExistingServer: false,
    },
    {
      command: 'npx vite --port 5174 --strictPort',
      url: 'http://localhost:5174',
      env: { VITE_BACKEND_URL: 'http://localhost:8001' },
      timeout: 60 * 1000,
      reuseExistingServer: false,
    },
  ],
})
