import { defineConfig } from '@playwright/test'
import base from './playwright.config.js'

// Test scenarios of chapter 4 (report): the three E2E flows run step by step, one screenshot per
// step into docs/anh-chup/kich-ban/. Same throw-away database and servers as the E2E tests
// (water_level_e2e, ports 8001/5174): the scenarios create SOS and alerts, never in water_level.
// Run: npm run kich-ban
export default defineConfig({
  ...base,
  testDir: './e2e/kich-ban',
  testIgnore: undefined,
  timeout: 3 * 60 * 1000,
  outputDir: './e2e/.out/kich-ban',
})
