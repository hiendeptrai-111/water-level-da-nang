import { defineConfig } from '@playwright/test'

// Screenshots of the main pages into docs/anh-chup/ (light/dark, desktop/phone), taken against
// the DEVELOPMENT servers and database (data from the last update). The script only reads:
// it logs in with the demo accounts and never creates SOS, alerts or reports. Demo mode and
// the emergency banner are shown by answering /api/site/ and /api/alerts/banner/ in the browser.
// Run: npm run screenshots
export default defineConfig({
  testDir: './e2e/screens',
  timeout: 10 * 60 * 1000,
  workers: 1,
  reporter: [['list']],
  outputDir: './e2e/.out/screens',
  use: { baseURL: 'http://localhost:5173', channel: 'chrome', locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' },
  webServer: [
    { command: 'cd ../backend && .venv/bin/python manage.py runserver 8000', url: 'http://localhost:8000/api/site/', reuseExistingServer: true, timeout: 120 * 1000 },
    { command: 'npx vite --port 5173', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 60 * 1000 },
  ],
})
