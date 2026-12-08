import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { dateTime } from '../utils/format'

const POLL_MS = 60 * 1000

/**
 * CN11: red banner on every page while an emergency alert is in force. The alerts of the
 * viewer's own commune come first and stand out ("Khu vực của bạn").
 */
export default function EmergencyBanner() {
  const { user } = useAuth()
  const [alerts, setAlerts] = useState([])
  const load = useCallback(() => {
    api.get('/alerts/banner/').then((r) => setAlerts(r.data.alerts)).catch(() => {})
  }, [])
  useEffect(() => {
    load()
    const id = setInterval(load, POLL_MS)
    return () => clearInterval(id)
  }, [load, user?.id])

  if (alerts.length === 0) return null
  return (
    <section className="emergency-banner" aria-label="Cảnh báo khẩn cấp" role="alert">
      {alerts.map((a) => (
        <article key={a.id} className={`emergency-banner__item${a.in_my_ward ? ' is-mine' : ''}`}>
          <p className="emergency-banner__head">
            <span className="emergency-banner__label">KHẨN CẤP</span>
            {a.in_my_ward && <span className="emergency-banner__mine">Khu vực của bạn</span>}
            {a.is_simulation && <span className="emergency-banner__mine">Mô phỏng</span>}
            <span className="emergency-banner__where">
              {a.reservoirs.map((r) => `Hồ ${r.name}`).join(', ')}
              {a.wards.length > 0 && ` · ${a.wards.length > 4 ? `${a.wards.length} phường/xã` : a.wards.map((w) => w.label || w.name).join(', ')}`}
            </span>
          </p>
          <p className="emergency-banner__content">{a.content}</p>
          <p className="emergency-banner__meta">Hiệu lực đến {dateTime(a.valid_until)} ·{' '}
            Gọi <a href="tel:112">112</a> · <a href="tel:114">114</a> · <a href="tel:115">115</a></p>
        </article>
      ))}
    </section>
  )
}
