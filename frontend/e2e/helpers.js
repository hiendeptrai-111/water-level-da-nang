import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'

const LOG = new URL('./.out/backend.log', import.meta.url)
export const DEMO_PASSWORD = 'Demo12345'          // seed_demo_data, E2E database only
export const DAI_LOC = { latitude: 15.8991, longitude: 108.1032 }

/** Console e-mails printed by Django since the given log offset. */
export function emailsSince(offset = 0) {
  const text = readFileSync(LOG, 'utf8').slice(offset)
  return text.split(/^Content-Type: text\/plain/m).slice(1)
}
export const logSize = () => readFileSync(LOG, 'utf8').length

/** Wait until an e-mail matching `test` (to + body) shows up in the backend log. */
export async function waitForEmail(offset, test) {
  let found = null
  await expect.poll(() => {
    found = emailsSince(offset).find(test) || null
    return Boolean(found)
  }, { timeout: 20 * 1000, message: 'e-mail not printed by the backend' }).toBe(true)
  return found
}

export async function login(page, identifier, password = DEMO_PASSWORD) {
  await page.goto('/login')
  await page.locator('#identifier').fill(identifier)
  await page.locator('#password').fill(password)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}
