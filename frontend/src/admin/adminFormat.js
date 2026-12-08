// Small pure helpers of the admin screens (tested with node --test).
const TZ = 'Asia/Ho_Chi_Minh'

function vnParts(value) {
  const f = new Intl.DateTimeFormat('vi-VN', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(value))
  return Object.fromEntries(f.map((p) => [p.type, p.value]))
}

/** "5 phút trước", "2 giờ trước", "3 ngày trước"; "vừa xong" under a minute. */
export function ago(value, now = Date.now()) {
  if (!value) return ''
  const min = Math.floor((now - new Date(value).getTime()) / 60000)
  if (min < 1) return 'vừa xong'
  if (min < 60) return `${min} phút trước`
  if (min < 24 * 60) return `${Math.floor(min / 60)} giờ trước`
  return `${Math.floor(min / 1440)} ngày trước`
}

/** "HH:MM" for today (Vietnam time), "dd/mm" for another day. */
export function clock(value, now = Date.now()) {
  if (!value) return '—'
  const p = vnParts(value)
  const t = vnParts(now)
  const sameDay = p.day === t.day && p.month === t.month && p.year === t.year
  return sameDay ? `${p.hour}:${p.minute}` : `${p.day}/${p.month}`
}

/** "12 phút", "1 giờ 5 phút", "14 ngày 8 giờ". */
export function waitText(minutes) {
  if (minutes === null || minutes === undefined) return '—'
  if (minutes < 60) return `${minutes} phút`
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} ngày ${Math.floor((minutes % 1440) / 60)} giờ`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} giờ ${m} phút` : `${h} giờ`
}

/** Menu counters from /api/admin/summary/: { sos, flood, jobs } -> { count, tone } or null. */
export function menuBadges(summary) {
  if (!summary) return {}
  const sos = summary.sos_pending.count + summary.sos_overdue.count
  const badge = (count, tone) => (count > 0 ? { count, tone } : null)
  return {
    sos: badge(sos, summary.sos_overdue.count > 0 ? 'bad' : 'warn'),
    flood: badge(summary.flood_pending.count, 'warn'),
    jobs: badge(summary.jobs_overdue, 'warn'),
  }
}

/** "[DEMO] Quản trị viên <admin@demo.example.com>" -> "[DEMO] Quản trị viên". */
export function personName(label) {
  if (!label) return '—'
  return label.replace(/\s*<[^>]*>\s*$/, '') || label
}
