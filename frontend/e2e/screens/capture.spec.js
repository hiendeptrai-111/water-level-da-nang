import { test } from '@playwright/test'

const OUT = new URL('../../../docs/anh-chup/', import.meta.url).pathname
const PASSWORD = 'Demo12345'                       // seed_demo_data (development database only)
const DEVICES = {
  'may-tinh': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, fullPage: true },
  'dien-thoai': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, fullPage: false },
}
const THEMES = { sang: 'light', toi: 'dark' }
const DAI_LOC = { latitude: 15.8991, longitude: 108.1032, accuracy: 15 }

// name -> { path, as (account), wait (text or selector), setup (page) }
const PAGES = {
  'trang-chu': { path: '/' },
  'chi-tiet-ho': { path: '/reservoirs/av' },
  'canh-bao': { path: '/alerts' },
  'thoi-tiet': { path: '/weather' },
  'sos': { path: '/sos' },
  'dang-ky': { path: '/register' },
  'diem-ngap': { path: '/flood-points' },
  'ban-do-mua': { path: '/weather/map' },
  'theo-doi-sos': { path: '/sos/track', after: trackDemoSos },
  'admin-tong-quan': { path: '/admin', as: 'admin' },
  'admin-menu': { path: '/admin', as: 'admin', after: openMenu, only: 'dien-thoai' },
  'admin-dieu-phoi-sos': { path: '/admin/sos', as: 'admin' },
  'admin-dieu-phoi-sos-chi-tiet': { path: '/admin/sos', as: 'admin', after: openFirstSos },
  'admin-canh-bao': { path: '/admin/alerts', as: 'admin' },
  'admin-canh-bao-khan-cap': { path: '/admin/emergency', as: 'admin', after: pickReservoir },
  'admin-diem-ngap': { path: '/admin/flood-points', as: 'admin' },
  'admin-ho-chua-nguong': { path: '/admin/thresholds', as: 'admin' },
  'admin-thong-ke': { path: '/admin/stats', as: 'admin', after: statsInclDemo },
  'admin-nguoi-dung': { path: '/admin/users', as: 'admin' },
  'admin-viec-dinh-ky': { path: '/admin/jobs', as: 'admin' },
  'admin-nhat-ky': { path: '/admin/logs', as: 'admin' },
  'doi-nhiem-vu': { path: '/rescue/tasks', as: 'doi1' },
  'che-do-trinh-dien': { path: '/', setup: fakeDemoMode },
  'bieu-ngu-khan-cap': { path: '/', as: 'dan1', setup: fakeEmergency },
}

// `after`: run once the page is loaded; only reads (opens panels, ticks boxes, never submits)
async function statsInclDemo(page) {
  // demo data only in the development database: include it so the charts are not empty
  await page.getByText('Thêm bộ lọc').click()
  await page.getByLabel('Gồm dữ liệu mô phỏng').check()
  await page.getByText('Thêm bộ lọc').click()
}

// the demo SOS of 0900000102 (seed_demo_data): look its code up as admin, then use the public lookup
async function trackDemoSos(page) {
  const auth = await (await page.request.post('http://localhost:8000/api/auth/login/', { data: { identifier: 'admin@demo.example.com', password: PASSWORD } })).json()
  const list = await (await page.request.get('http://localhost:8000/api/dispatch/sos/', { headers: { Authorization: `Bearer ${auth.access}` } })).json()
  const sos = list.sos.find((s) => s.phone === '0900000102')
  if (!sos) return
  await page.locator('#t-code').fill(sos.code)
  await page.locator('#t-phone').fill('0900000102')
  await page.getByRole('button', { name: 'Xem', exact: true }).click()
  await page.locator('.sos-status-pill').first().waitFor()
}

async function openMenu(page) {
  await page.getByRole('button', { name: 'Mở menu' }).click()
}

async function openFirstSos(page) {
  const row = page.locator('.sos-row').first()
  if (await row.count()) {
    await row.click()
    await page.locator('.a-drawer').waitFor()
  }
}

async function pickReservoir(page) {
  await page.getByLabel('Hồ A Vương').check()
  await page.locator('.ward-pick li').first().waitFor()
}

async function fakeDemoMode(page) {
  await page.route('**/api/site/', (r) => r.fulfill({ json: {
    demo_mode: true, demo_at: '2025-10-27T14:00:00+07:00',
    simulation: { available: true, from: '2025-10-01T00:00:00+07:00', to: '2025-10-31T23:00:00+07:00' } } }))
}

async function fakeEmergency(page) {
  const until = new Date(Date.now() + 6 * 3600 * 1000).toISOString()
  const alert = (id, mine, wards, text) => ({
    id, level: 'emergency', level_label: 'Khẩn cấp', source: 'manual', source_label: 'Admin phát', content: text,
    reservoirs: [{ code: 'av', name: 'A Vương' }], wards, starts_at: new Date().toISOString(), valid_until: until,
    ended_at: null, is_simulation: false, in_my_ward: mine })
  await page.route('**/api/alerts/banner/', (r) => r.fulfill({ json: { alerts: [
    alert(1, true, [{ id: 1, label: 'Xã Đại Lộc' }], '[ẢNH MẪU] KHẨN CẤP: Hồ A Vương đang xả lũ lớn, mực nước sông có thể lên nhanh.\n- Kê cao đồ đạc, chuẩn bị sơ tán; ưu tiên người già, trẻ nhỏ.\n- Cần cứu hộ: gọi 112 hoặc gửi SOS trên website.'),
    alert(2, false, [{ id: 2, label: 'Xã Bến Hiên' }], '[ẢNH MẪU] Xã Bến Hiên: sơ tán ngay khỏi khu vực ven sông.'),
  ] } }))
}

const tokens = {}
async function tokenFor(request, who) {
  if (!tokens[who]) {
    const r = await request.post('http://localhost:8000/api/auth/login/', { data: { identifier: `${who}@demo.example.com`, password: PASSWORD } })
    tokens[who] = await r.json()
  }
  return tokens[who]
}

for (const [device, d] of Object.entries(DEVICES)) {
  for (const [themeName, theme] of Object.entries(THEMES)) {
    for (const [name, p] of Object.entries(PAGES)) {
      if (p.only && p.only !== device) continue
      test(`${name}-${device}-${themeName}`, async ({ browser, request }) => {
        const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile,
          hasTouch: d.hasTouch, geolocation: DAI_LOC, permissions: ['geolocation'], locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })
        const auth = p.as ? await tokenFor(request, p.as) : null
        await ctx.addInitScript(([t, a]) => {
          localStorage.setItem('wl.theme', t)
          if (a) { localStorage.setItem('wl.access', a.access); localStorage.setItem('wl.refresh', a.refresh) }
        }, [theme, auth])
        const page = await ctx.newPage()
        if (p.setup) await p.setup(page)
        await page.goto(p.path)
        await page.waitForLoadState('networkidle')
        if (p.after) await p.after(page)
        await page.waitForTimeout(1500)           // map tiles, charts
        await page.screenshot({ path: `${OUT}${name}-${device}-${themeName}.png`, fullPage: d.fullPage })
        await ctx.close()
      })
    }
  }
}
