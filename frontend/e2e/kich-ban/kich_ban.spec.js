import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { DAI_LOC, login, logSize, waitForEmail } from '../helpers.js'

// Test scenarios of the report (chapter 4): each step is checked, then photographed into
// docs/anh-chup/kich-ban/kbX-bY-<name>.png. Runs on the throw-away E2E database only.
const OUT = new URL('../../../docs/anh-chup/kich-ban/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }
const GPS = { geolocation: { ...DAI_LOC, accuracy: 15 }, permissions: ['geolocation'] }

async function context(browser, device, extra = {}) {
  const ctx = await browser.newContext({ ...device, ...extra })
  await ctx.addInitScript(() => localStorage.setItem('wl.theme', 'light'))
  return ctx
}

async function shot(page, name) {
  await page.waitForTimeout(600)                  // fonts, map tiles
  await page.screenshot({ path: `${OUT}${name}.png` })
}

test('KB1. đăng ký tài khoản người dân và đăng nhập', async ({ browser }) => {
  const stamp = Date.now().toString().slice(-8)
  const email = `kichban${stamp}@example.com`
  const offset = logSize()
  const ctx = await context(browser, PHONE)
  const page = await ctx.newPage()

  // B1: fill in the form
  await page.goto('/register')
  await page.locator('#full_name').fill('Nguyễn Văn Thử')
  await page.locator('#phone_number').fill(`09${stamp}`)
  await page.locator('#email').fill(email)
  await page.locator('#password').fill('Matkhau123')
  await page.locator('#password_confirm').fill('Matkhau123')
  await page.locator('#ward').fill('Đại Lộc')
  await page.getByRole('option', { name: /Đại Lộc/ }).first().click()
  await page.getByText('Tôi đồng ý cho hệ thống').click()
  await page.locator('#full_name').scrollIntoViewIfNeeded()
  await shot(page, 'kb1-b1-dien-form-dang-ky')

  // B2: the system asks to check the mailbox
  await page.getByRole('button', { name: 'Đăng ký' }).click()
  await expect(page.getByRole('heading', { name: 'Kiểm tra email của bạn' })).toBeVisible()
  await shot(page, 'kb1-b2-kiem-tra-email')

  // B3: the link in the e-mail verifies the address
  const mail = await waitForEmail(offset, (m) => m.includes(email) && m.includes('/verify-email?token='))
  await page.goto(mail.match(/http:\/\/localhost:5174\/verify-email\?token=\S+/)[0])
  await expect(page.getByText(/Xác thực email thành công/)).toBeVisible()
  await shot(page, 'kb1-b3-xac-thuc-thanh-cong')

  // B4: log in, land on the home page with the "SOS của tôi" menu
  await login(page, email, 'Matkhau123')
  await expect(page).toHaveURL('http://localhost:5174/')
  await page.getByRole('button', { name: 'Mở menu' }).click()
  await expect(page.getByRole('link', { name: 'SOS của tôi' })).toBeVisible()
  await shot(page, 'kb1-b4-dang-nhap-thanh-cong')
  await ctx.close()
})

test('KB2. gửi SOS → admin tiếp nhận, phân công → đội cứu hộ → người gửi theo dõi', async ({ browser }) => {
  // B1–B2: a guest sends an SOS from a phone
  const guestCtx = await context(browser, PHONE, GPS)
  const guest = await guestCtx.newPage()
  await guest.goto('/sos')
  await guest.getByLabel('Số điện thoại của bạn').fill('0987001122')
  await expect(guest.getByText(/Vị trí GPS: độ chính xác/)).toBeVisible()
  await guest.getByRole('button', { name: /SOS: nhấn giữ 3 giây/ }).scrollIntoViewIfNeeded()
  await shot(guest, 'kb2-b1-nhap-so-dien-thoai')
  const hold = guest.getByRole('button', { name: /SOS: nhấn giữ 3 giây/ })
  await hold.focus()
  await guest.keyboard.down('Space')
  await guest.waitForTimeout(3400)
  await guest.keyboard.up('Space')
  await expect(guest.getByText('Đã gửi', { exact: true })).toBeVisible()
  const code = (await guest.locator('.sos-sent__code').textContent()).trim()
  await guest.evaluate(() => window.scrollTo(0, 0))
  await shot(guest, 'kb2-b2-da-gui-sos')

  // B3: the admin sees it on the overview
  const adminCtx = await context(browser, DESKTOP)
  const admin = await adminCtx.newPage()
  admin.on('dialog', (d) => d.accept())
  await login(admin, 'admin@demo.example.com')
  await admin.goto('/admin')
  await expect(admin.getByText('SOS chờ tiếp nhận')).toBeVisible()
  await shot(admin, 'kb2-b3-admin-tong-quan')

  // B4: receive it, the suggested teams appear with their travel time
  await admin.goto('/admin/sos')
  await admin.locator('.sos-row', { hasText: code }).click()
  const detail = admin.getByRole('region', { name: `Chi tiết SOS ${code}` })
  await detail.getByRole('button', { name: 'Tiếp nhận' }).click()
  await expect(detail.getByText('Đã tiếp nhận').first()).toBeVisible()
  const row = detail.locator('li', { hasText: '[DEMO] Đội cứu hộ Đại Lộc' })
  await expect(row.getByRole('button', { name: 'Phân công' })).toBeVisible()
  await shot(admin, 'kb2-b4-tiep-nhan-goi-y-doi')

  // B5: assign the Đại Lộc team
  await row.getByRole('button', { name: 'Phân công' }).click()
  await expect(detail.getByText(/Đang di chuyển/).first()).toBeVisible()
  await shot(admin, 'kb2-b5-phan-cong-doi')

  // B6: the team sees the task on its phone, then reports arrival and rescue
  const teamCtx = await context(browser, PHONE, GPS)
  const team = await teamCtx.newPage()
  team.on('dialog', (d) => d.accept())
  await login(team, 'doi1@demo.example.com')
  await team.goto('/rescue/tasks')
  const task = team.locator('article', { hasText: code })
  await expect(task).toBeVisible()
  await team.getByRole('heading', { name: /Được giao/ }).scrollIntoViewIfNeeded()
  await shot(team, 'kb2-b6-doi-nhan-nhiem-vu')
  await task.getByRole('button', { name: 'Đã đến nơi' }).click()
  await expect(task.getByRole('button', { name: 'Đã đến nơi' })).toHaveCount(0)
  await task.getByRole('button', { name: 'Đã cứu' }).click()
  await expect(team.locator('article', { hasText: code })).toHaveCount(0)

  // B7: the sender looks the SOS up and sees "Đã cứu"
  await guest.goto(`/sos/track?code=${code}`)
  const field = guest.getByLabel('Số điện thoại đã gửi')
  if (await field.isVisible()) {
    await field.fill('0987001122')
    await guest.getByRole('button', { name: 'Xem', exact: true }).click()
  }
  await expect(guest.locator('.sos-status-pill')).toHaveText('Đã cứu')
  await expect(guest.getByText(/Đội đã đến nơi lúc/)).toBeVisible()
  await shot(guest, 'kb2-b7-nguoi-gui-thay-da-cuu')
  await Promise.all([guestCtx.close(), adminCtx.close(), teamCtx.close()])
})

test('KB3. admin phát cảnh báo khẩn cấp → người dân nhận biểu ngữ và email', async ({ browser }) => {
  const offset = logSize()
  const adminCtx = await context(browser, DESKTOP)
  const admin = await adminCtx.newPage()
  admin.on('dialog', (d) => d.accept())
  await login(admin, 'admin@demo.example.com')

  // B1: reservoir and communes
  await admin.goto('/admin/emergency')
  await admin.getByLabel('Hồ A Vương').check()
  await expect(admin.locator('.ward-pick li').first()).toContainText('Hạ du gần')
  await admin.getByLabel(/Xã Đại Lộc/).check()
  await shot(admin, 'kb3-b1-chon-ho-phuong-xa')

  // B2: content from a template
  await admin.getByRole('button', { name: 'Tiếp tục' }).click()
  await admin.getByLabel('Mẫu soạn sẵn').selectOption({ index: 1 })
  const content = admin.locator('#content')
  await expect(content).toHaveValue(/A Vương/)
  await content.fill(`${await content.inputValue()}\n[Kịch bản thử nghiệm]`)
  await shot(admin, 'kb3-b2-soan-noi-dung')

  // B3: preview and confirm
  await admin.getByRole('button', { name: 'Xem trước và xác nhận' }).click()
  const confirm = admin.getByRole('region', { name: 'Xác nhận phát cảnh báo khẩn cấp' })
  await expect(confirm.getByText('Người nhận trên website')).toBeVisible()
  await shot(admin, 'kb3-b3-xac-nhan')
  await confirm.getByRole('button', { name: 'Phát cảnh báo ngay' }).click()
  await expect(admin.getByText(/Đã phát cảnh báo khẩn cấp/)).toBeVisible()

  // B4: a resident of Đại Lộc sees the red banner marked "Khu vực của bạn"; the e-mail is sent
  const ctx = await context(browser, PHONE)
  const citizen = await ctx.newPage()
  await login(citizen, 'dan1@demo.example.com')
  await citizen.goto('/')
  const banner = citizen.getByRole('alert', { name: 'Cảnh báo khẩn cấp' })
  await expect(banner).toContainText('[Kịch bản thử nghiệm]')
  await expect(banner.locator('.is-mine')).toContainText('Khu vực của bạn')
  await shot(citizen, 'kb3-b4-nguoi-dan-thay-bieu-ngu')
  await waitForEmail(offset, (m) => m.includes('To: dan1@demo.example.com') && m.includes('[Kịch bản thử nghiệm]'))

  // B5: the admin ends the alert, the banner goes away
  await admin.getByRole('link', { name: 'Xem cảnh báo đang hiệu lực' }).click()
  await admin.getByRole('button', { name: 'Kết thúc' }).first().click()
  await expect(admin.getByText('Đã kết thúc').first()).toBeVisible()
  await citizen.reload()
  await expect(citizen.getByRole('alert', { name: 'Cảnh báo khẩn cấp' })).toHaveCount(0)
  await Promise.all([adminCtx.close(), ctx.close()])
})
