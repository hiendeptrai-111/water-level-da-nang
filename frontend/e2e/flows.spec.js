import { expect, test } from '@playwright/test'
import { DAI_LOC, emailsSince, login, logSize, waitForEmail } from './helpers.js'

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())             // confirmations ("Phân công…?", "Đã cứu?")
})

test('1. đăng ký → xác thực email → trang chủ, đổi sáng/tối', async ({ page }) => {
  const stamp = Date.now().toString().slice(-8)
  const email = `e2e${stamp}@example.com`
  const offset = logSize()

  await page.goto('/register')
  await page.locator('#full_name').fill('Người Thử E2E')
  await page.locator('#phone_number').fill(`09${stamp}`)
  await page.locator('#email').fill(email)
  await page.locator('#password').fill('Matkhau123')
  await page.locator('#password_confirm').fill('Matkhau123')
  await page.locator('#ward').fill('Đại Lộc')
  await page.getByRole('option', { name: /Đại Lộc/ }).first().click()
  await page.getByText('Tôi đồng ý cho hệ thống').click()
  await page.getByRole('button', { name: 'Đăng ký' }).click()
  await expect(page.getByText(/kiểm tra email|đã gửi email/i).first()).toBeVisible()

  // the verification e-mail (console backend) carries the link to the frontend
  const mail = await waitForEmail(offset, (m) => m.includes(email) && m.includes('/verify-email?token='))
  const link = mail.match(/http:\/\/localhost:5174\/verify-email\?token=\S+/)[0]
  await page.goto(link)
  await expect(page.getByText(/Xác thực email thành công/)).toBeVisible()

  await login(page, email, 'Matkhau123')
  await expect(page).toHaveURL('http://localhost:5174/')
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

  const html = page.locator('html')
  const toggle = page.getByRole('group', { name: 'Chế độ hiển thị' }).first()
  await toggle.getByRole('button', { name: /Tối/ }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await toggle.getByRole('button', { name: /Sáng/ }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'light')          // the choice is remembered
})

test('2. khách gửi SOS → admin tiếp nhận, phân công → đội đến nơi, đã cứu → người gửi thấy trạng thái', async ({ browser }) => {
  // the sender: not logged in, GPS near the centre of Xã Đại Lộc
  const guestCtx = await browser.newContext({ geolocation: { ...DAI_LOC, accuracy: 15 }, permissions: ['geolocation'] })
  const guest = await guestCtx.newPage()
  await guest.goto('/sos')
  await guest.getByLabel('Số điện thoại của bạn').fill('0987001122')
  await expect(guest.getByText(/Vị trí GPS: độ chính xác/)).toBeVisible()
  const hold = guest.getByRole('button', { name: /SOS: nhấn giữ 3 giây/ })
  await hold.focus()
  await guest.keyboard.down('Space')
  await guest.waitForTimeout(3400)
  await guest.keyboard.up('Space')
  await expect(guest.getByText('Đã gửi', { exact: true })).toBeVisible()
  const code = (await guest.locator('.sos-sent__code').textContent()).trim()
  expect(code).toMatch(/^[A-Z0-9]{6,8}$/)

  // admin: receive, then assign the Đại Lộc team
  const adminCtx = await browser.newContext()
  const admin = await adminCtx.newPage()
  admin.on('dialog', (d) => d.accept())
  await login(admin, 'admin@demo.example.com')
  await admin.goto('/admin/sos')
  await admin.locator('.sos-row', { hasText: code }).click()
  const detail = admin.getByRole('region', { name: `Chi tiết SOS ${code}` })
  await detail.getByRole('button', { name: 'Tiếp nhận' }).click()
  await expect(detail.getByText('Đã tiếp nhận').first()).toBeVisible()
  // the 3 suggested teams load by themselves in the side panel
  const row = detail.locator('li', { hasText: '[DEMO] Đội cứu hộ Đại Lộc' })
  await row.getByRole('button', { name: 'Phân công' }).click()
  await expect(detail.getByText(/Đang di chuyển/).first()).toBeVisible()

  // the team: arrived, rescued
  const teamCtx = await browser.newContext({ geolocation: { ...DAI_LOC, accuracy: 15 }, permissions: ['geolocation'] })
  const team = await teamCtx.newPage()
  team.on('dialog', (d) => d.accept())
  await login(team, 'doi1@demo.example.com')
  await team.goto('/rescue/tasks')
  const task = team.locator('article', { hasText: code })
  await task.getByRole('button', { name: 'Đã đến nơi' }).click()
  await expect(task.getByRole('button', { name: 'Đã đến nơi' })).toHaveCount(0)
  await task.getByRole('button', { name: 'Đã cứu' }).click()
  await expect(team.locator('article', { hasText: code })).toHaveCount(0)

  // the sender sees the new status
  await guest.goto(`/sos/track?code=${code}`)
  const field = guest.getByLabel('Số điện thoại đã gửi')
  if (await field.isVisible()) {
    await field.fill('0987001122')
    await guest.getByRole('button', { name: /Xem|Tra cứu/ }).click()
  }
  await expect(guest.locator('.sos-status-pill')).toHaveText('Đã cứu')
  await expect(guest.getByText(/Đội đã đến nơi lúc/)).toBeVisible()
  await Promise.all([guestCtx.close(), adminCtx.close(), teamCtx.close()])
})

test('3. admin phát cảnh báo khẩn cấp → người dân thấy biểu ngữ và nhận email', async ({ browser }) => {
  const offset = logSize()
  const adminCtx = await browser.newContext()
  const admin = await adminCtx.newPage()
  admin.on('dialog', (d) => d.accept())
  await login(admin, 'admin@demo.example.com')
  await admin.goto('/admin/emergency')
  await admin.getByLabel('Hồ A Vương').check()
  // "hạ du gần" communes come first and are ticked; the delta ones are left to the admin
  const wards = admin.locator('.ward-pick input[type="checkbox"]')
  await expect(admin.locator('.ward-pick li').first()).toContainText('Hạ du gần')
  await expect(wards.first()).toBeChecked()
  await expect(admin.getByLabel(/Xã Đại Lộc/)).not.toBeChecked()
  await admin.getByLabel(/Xã Đại Lộc/).check()
  await admin.getByRole('button', { name: 'Tiếp tục' }).click()             // step 2: content
  await admin.getByLabel('Mẫu soạn sẵn').selectOption({ index: 1 })
  const content = admin.locator('#content')
  await expect(content).toHaveValue(/A Vương/)
  await expect(content).toHaveValue(/112/)
  await content.fill(`${await content.inputValue()}\n[E2E] Kiểm thử tự động.`)
  await admin.getByRole('button', { name: 'Xem trước và xác nhận' }).click()
  const confirm = admin.getByRole('region', { name: 'Xác nhận phát cảnh báo khẩn cấp' })
  await expect(confirm.getByText('Người nhận trên website')).toBeVisible()
  await confirm.getByRole('button', { name: 'Phát cảnh báo ngay' }).click()
  await expect(admin.getByText(/Đã phát cảnh báo khẩn cấp/)).toBeVisible()

  // a resident of Đại Lộc: red banner marked "Khu vực của bạn"
  const ctx = await browser.newContext()
  const citizen = await ctx.newPage()
  await login(citizen, 'dan1@demo.example.com')
  await citizen.goto('/')
  const banner = citizen.getByRole('alert', { name: 'Cảnh báo khẩn cấp' })
  await expect(banner).toContainText('KHẨN CẤP')
  await expect(banner).toContainText('[E2E] Kiểm thử tự động.')
  await expect(banner.locator('.is-mine')).toContainText('Khu vực của bạn')

  // ... and an e-mail (printed by the console backend)
  const mail = await waitForEmail(offset, (m) => m.includes('To: dan1@demo.example.com') && m.includes('[E2E] Kiểm thử tự động.'))
  expect(mail).toContain('112')
  // residents of communes that were not chosen get nothing (dan3 lives in Phường Hội An, not ticked)
  expect(emailsSince(offset).some((m) => m.includes('To: dan3@demo.example.com'))).toBe(false)

  // the admin ends it on the alerts page: the banner goes away
  await admin.getByRole('link', { name: 'Xem cảnh báo đang hiệu lực' }).click()
  await admin.getByRole('button', { name: 'Kết thúc' }).first().click()
  await expect(admin.getByText('Đã kết thúc').first()).toBeVisible()
  await citizen.reload()
  await expect(citizen.getByRole('alert', { name: 'Cảnh báo khẩn cấp' })).toHaveCount(0)
  await Promise.all([adminCtx.close(), ctx.close()])
})
