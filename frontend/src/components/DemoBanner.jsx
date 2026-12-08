import { useEffect, useState } from 'react'
import { useViewMode } from '../api/reservoirs'
import { useSite } from '../site/SiteContext'
import { dateTime, toLocalInput } from '../utils/format'
import { hourIndex, hourAt } from './demoTime'

/**
 * Demo mode (switched on by an admin): shown on every page, cannot be hidden. The slider picks
 * the replayed hour; the cross-section, the map dots and the alerts follow it (?at=).
 */
export default function DemoBanner() {
  const site = useSite()
  const { at, setMode } = useViewMode()
  if (!site.demo_mode) return null
  const from = site.simulation?.from
  const to = site.simulation?.to
  const total = from && to ? hourIndex(from, to) : 0
  const current = at ? Math.min(total, Math.max(0, hourIndex(from, at))) : total
  return (
    <div className="demo-banner" role="status">
      <div className="demo-banner__inner">
        <p className="demo-banner__title">DỮ LIỆU MÔ PHỎNG</p>
        <p className="demo-banner__text">Chế độ trình diễn: toàn bộ trang đang phát lại số liệu tháng 10/2025.
          Đây <strong>không phải</strong> tình hình hiện tại. Không có email nào được gửi.</p>
        {total > 0 && <HourSlider key={current} from={from} total={total} current={current}
          onPick={(i) => setMode(true, toLocalInput(hourAt(from, i)))} />}
      </div>
    </div>
  )
}

function HourSlider({ from, total, current, onPick }) {
  const [draft, setDraft] = useState(current)
  // commit a moment after the last move (one API call, not one per pixel)
  useEffect(() => {
    if (draft === current) return undefined
    const id = setTimeout(() => onPick(draft), 350)
    return () => clearTimeout(id)
  }, [draft, current, onPick])
  const step = (d) => setDraft((v) => Math.min(total, Math.max(0, v + d)))
  return (
    <div className="demo-banner__slider">
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => step(-1)} aria-label="Lùi 1 giờ">−1 giờ</button>
      <label htmlFor="demo-at" className="sr-only">Thời điểm mô phỏng</label>
      <input id="demo-at" type="range" min="0" max={total} step="1" value={draft}
        aria-valuetext={dateTime(hourAt(from, draft))} onChange={(e) => setDraft(Number(e.target.value))} />
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => step(1)} aria-label="Tiến 1 giờ">+1 giờ</button>
      <output htmlFor="demo-at" className="demo-banner__time mono">{dateTime(hourAt(from, draft))}</output>
    </div>
  )
}
