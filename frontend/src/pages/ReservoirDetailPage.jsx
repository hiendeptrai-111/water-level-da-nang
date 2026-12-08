import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { api } from '../api/client'
import { usePolling, useViewMode } from '../api/reservoirs'
import { useAuth } from '../auth/AuthContext'
import Alert from '../components/Alert'
import LevelBadge from '../components/LevelBadge'
import SimulationBar from '../components/SimulationBar'
import { useTheme } from '../theme/ThemeContext'
import { THEMES } from '../theme/themes'
import DamCrossSection from '../dam/DamCrossSection'
import { plainSentence } from '../dam/plainSentence'
import { RESERVOIR_INFO } from '../dam/reservoirInfo'
import Spinner from '../components/Spinner'
import { dateTime, num, shortDateTime, signed, toLocalDate } from '../utils/format'
import './ReservoirDetailPage.css'

const MAX_DAYS = 90
const TABS = [['level', 'Mực nước'], ['flow', 'Lưu lượng'], ['rain', 'Lượng mưa']]

function comparisonText(c) {
  if (!c) return '—'
  if (c.position === 'above') return `cao hơn ${num(c.diff_m)} m`
  if (c.position === 'below') return `thấp hơn ${num(Math.abs(c.diff_m))} m`
  if (c.position === 'equal') return 'bằng'
  return 'trong khoảng'
}

function rangeText(low, high) {
  return low === high ? `${num(low)} m` : `${num(low)} – ${num(high)} m`
}

function reasons(f) {
  const out = []
  if (f.baseline_alert) out.push('Baseline')
  if (f.a_alert) out.push('Phương án A')
  if (f.b_alert) out.push('Phương án B')
  return out.length ? out.join(', ') : 'Không mô hình nào báo'
}

function useHistory(code, params, range) {
  const query = { ...params, ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}) }
  return usePolling(`/reservoirs/${code}/history/`, query, null)
}

function ExportButton({ code, range, simulation }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download() {
    setBusy(true); setError('')
    try {
      const res = await api.get(`/admin/reservoirs/${code}/export/`, {
        params: { from: range.from, to: range.to, ...(simulation ? { simulation: 1 } : {}) }, responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `${code}_${range.from}_${range.to}${simulation ? '_mo_phong' : ''}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setError('Không tải được file CSV.')
    } finally { setBusy(false) }
  }
  return (
    <span>
      <button type="button" className="btn btn--ghost btn--sm" onClick={download} disabled={busy || !range.from}>
        {busy ? 'Đang tạo file…' : 'Tải CSV (Excel)'}
      </button>
      {error && <span className="field__error"> {error}</span>}
    </span>
  )
}

export default function ReservoirDetailPage() {
  const { code } = useParams()
  const { user } = useAuth()
  const { params, simulation, at } = useViewMode()
  const T = THEMES[useTheme().theme]
  // reference lines in the cross-section colours: never the alert red (a threshold is not danger)
  const REF_COLORS = [T.lineTruoc, T.lineDon, T.riverLabel, T.text2]
  const detail = usePolling(`/reservoirs/${code}/`, params, 5)
  const d = detail.data
  const [range, setRange] = useState({ from: '', to: '' })
  const [edited, setEdited] = useState(null)
  const [rangeError, setRangeError] = useState('')
  const [tab, setTab] = useState('level')
  const history = useHistory(code, params, range)
  const points = useMemo(() => history.data?.points || [], [history.data])
  // the date inputs show the loaded period until the user edits them
  const draft = edited || { from: toLocalDate(history.data?.from), to: toLocalDate(history.data?.to) }
  const setDraft = (fn) => setEdited(fn(draft))

  function applyRange(e) {
    e.preventDefault()
    const from = new Date(draft.from); const to = new Date(draft.to)
    if (!draft.from || !draft.to || to < from) { setRangeError('Chọn ngày bắt đầu và ngày kết thúc hợp lệ.'); return }
    if ((to - from) / 86400000 > MAX_DAYS) { setRangeError(`Tối đa ${MAX_DAYS} ngày mỗi lần xem.`); return }
    setRangeError(''); setRange(draft)
  }

  const levelData = useMemo(() => {
    const rows = points.map((p) => ({ t: new Date(p.time).getTime(), wl: p.water_level }))
    if (d?.forecast_available && d.forecast?.length && !range.from) {
      const last = rows.filter((r) => r.wl !== null).at(-1)
      if (last) last.fc = last.wl
      d.forecast.filter((f) => f.expected_level !== null).forEach((f) => {
        rows.push({ t: new Date(f.time).getTime(), fc: f.expected_level })
      })
    }
    return rows
  }, [points, d, range.from])
  const flowData = points.map((p) => ({
    t: new Date(p.time).getTime(), inflow: p.inflow, turbine: p.turbine_flow, spillway: p.spillway_flow,
  }))
  const rainData = points.map((p) => ({ t: new Date(p.time).getTime(), rain: p.rain_mm }))

  if (detail.loading && !d) return <Spinner />
  if (!d) return <Alert type="error">{detail.error || 'Không tìm thấy hồ chứa.'}</Alert>

  const refLines = [
    ...d.thresholds.items.flatMap((t) => (t.value_low === t.value_high
      ? [{ y: t.value_low, label: t.kind_label }]
      : [{ y: t.value_low, label: `${t.kind_label} (cận dưới)` }, { y: t.value_high, label: `${t.kind_label} (cận trên)` }])),
    ...d.directives.map((x) => ({ y: x.target_level, label: `Mục tiêu điều hành: ${x.requirement_label.toLowerCase()} (${x.document})` })),
  ]
  const mndbtLine = { y: d.normal_water_level, label: 'MNDBT' }
  const xAxis = (
    <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={shortDateTime} minTickGap={40} />
  )
  const tooltipTime = (v) => dateTime(v)

  const info = RESERVOIR_INFO[d.code] || { river: d.name, basin: '' }
  const level = d.forecast_available ? d.alert_level : null
  const docs = [...new Set(d.thresholds.items.map((t) => t.document))]
  const refKeys = [{ ...mndbtLine, color: T.lineMain, solid: true },
    ...refLines.map((r, i) => ({ ...r, color: REF_COLORS[i % REF_COLORS.length] }))]

  return (
    <div className="page page--wide rd">
      <SimulationBar />
      <Link to={simulation ? `/?${new URLSearchParams(params)}` : '/'} className="rd-back">← Tổng quan</Link>

      <header className="rd-head panel">
        <div className="rd-head__main">
          <div className="rd-head__river">{info.river} · nhánh {info.basin}</div>
          <h1 className="rd-head__title">Hồ {d.name}</h1>
          <p className="rd-head__plain">{plainSentence(d)}</p>
        </div>
        <div className="rd-head__side">
          <LevelBadge level={level} size="lg" />
          <span className="chip chip--strong"><span className="chip__dot" />Số liệu {dateTime(d.data_time)}</span>
        </div>
      </header>

      {d.stale && <Alert type="warning">Dữ liệu chưa được cập nhật (số liệu cũ hơn 2 giờ).</Alert>}
      {d.needs_confirmation && <Alert type="warning"><strong>Cần xác nhận dữ liệu:</strong> {d.confirmation_reason || 'số liệu giờ mới nhất bất thường, chờ xác nhận ở giờ sau.'}</Alert>}

      <div className="rd-grid">
        <div className="rd-grid__main">
          <DamCrossSection r={d} viewDate={simulation && at ? new Date(at) : undefined} showDetailLink={false} compact />
        </div>

        <div className="rd-grid__side">
          <section className="panel rd-card" aria-labelledby="rd-fc">
            <div className="rd-card__head">
              <h2 id="rd-fc">Dự báo</h2>
              {d.forecast_available && <span className="rd-card__meta">lúc {dateTime(d.forecast_issued_at)}</span>}
            </div>
            {d.forecast_available ? (
              <ul className="rd-fc">
                {d.forecast.map((f) => (
                  <li key={f.horizon} className="rd-fc__row">
                    <div className="rd-fc__when">
                      <strong>Sau {f.horizon} giờ</strong>
                      <span>{dateTime(f.time)}</span>
                    </div>
                    <div className="rd-fc__value">
                      {f.expected_level === null ? <span className="rd-fc__only">chỉ báo mức</span> : (
                        <><span className="mono">{num(f.expected_level)} m</span>
                          <span className="rd-fc__delta mono">{signed(f.expected_change_m)} m</span></>
                      )}
                    </div>
                    <div className="rd-fc__level">
                      <LevelBadge level={f.alert_level} />
                      {f.needs_confirmation && <span className="tag">Cần xác nhận</span>}
                    </div>
                    <div className="rd-fc__why">Mô hình báo: {reasons(f)}</div>
                    {f.expected_level !== null && (
                      <details className="rd-more rd-fc__cmp">
                        <summary>So với ngưỡng</summary>
                        <ul className="plain-list">
                          {f.thresholds.map((t) => <li key={t.kind}>{t.kind_label} ({rangeText(t.value_low, t.value_high)}): {comparisonText(t.comparison)}</li>)}
                          {f.directives.map((x) => <li key={x.id}>Mục tiêu điều hành {num(x.target_level)} m: {comparisonText(x.comparison)}</li>)}
                          {!f.thresholds.length && !f.directives.length && <li>Ngoài mùa lũ, không có chỉ đạo</li>}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="rd-empty">Chưa đủ dữ liệu để dự báo.</p>}
            {d.forecast_available && (
              <details className="rd-more">
                <summary>Baseline, phương án A, B là gì?</summary>
                <p>Baseline: mực nước đã dâng hơn 0,3 m trong khoảng thời gian bằng tầm dự báo. Phương án A: hồi quy
                  tuyến tính dự kiến dâng hơn 0,3 m. Phương án B: XGBoost dự đoán khả năng dâng hơn 0,3 m.</p>
              </details>
            )}
            <p className="rd-note">Kết quả dự báo mang tính tham khảo, hỗ trợ ra quyết định. Mô hình phiên bản <strong>{d.model.version}</strong>,
              huấn luyện ngày {d.model.trained_at.slice(8, 10)}/{d.model.trained_at.slice(5, 7)}/{d.model.trained_at.slice(0, 4)} trên
              dữ liệu {d.model.training_from.slice(0, 10)} → {d.model.training_to.slice(0, 10)}.</p>
          </section>

          <section className="panel rd-card" aria-labelledby="rd-th">
            <div className="rd-card__head">
              <h2 id="rd-th">Ngưỡng quy định</h2>
              <span className="rd-card__meta">{d.thresholds.in_season ? d.thresholds.label.toLowerCase() : 'ngoài mùa lũ'}</span>
            </div>
            {d.thresholds.in_season ? (
              <>
                <dl className="rd-kv">
                  {d.thresholds.items.map((t) => (
                    <div key={t.id}><dt>{t.kind_label}</dt><dd className="mono">{rangeText(t.value_low, t.value_high)}</dd></div>
                  ))}
                </dl>
                {docs.length > 0 && <p className="rd-card__src">Theo {docs.join('; ')}</p>}
              </>
            ) : <p className="rd-empty">Ngoài mùa lũ (01/9 – 15/12): không áp dụng ngưỡng quy định.</p>}

            <h3 className="rd-card__sub">Chỉ đạo điều hành đang hiệu lực</h3>
            {d.directives.length ? (
              <dl className="rd-kv">
                {d.directives.map((x) => (
                  <div key={x.id}>
                    <dt>{x.requirement_label}{x.deadline && <span className="rd-kv__extra">hạn {dateTime(x.deadline)}</span>}
                      <span className="rd-kv__extra">{x.document}</span></dt>
                    <dd className="mono">{num(x.target_level)} m</dd>
                  </div>
                ))}
              </dl>
            ) : <p className="rd-empty">Không có chỉ đạo nào đang hiệu lực.</p>}
            <p className="rd-note">Đây là ngưỡng phục vụ vận hành và đón lũ, không phải ngưỡng mất an toàn của đập.
              Mức cảnh báo chỉ do mô hình dự báo quyết định, không phải do mực nước vượt ngưỡng.</p>
          </section>
        </div>
      </div>

      <section className="panel rd-card rd-history" aria-labelledby="rd-hist">
        <div className="rd-history__head">
          <h2 id="rd-hist">Diễn biến</h2>
          <form className="range-form" onSubmit={applyRange}>
            <label>Từ <input type="date" value={draft.from} onChange={(e) => setDraft((x) => ({ ...x, from: e.target.value }))} /></label>
            <label>Đến <input type="date" value={draft.to} onChange={(e) => setDraft((x) => ({ ...x, to: e.target.value }))} /></label>
            <button type="submit" className="btn btn--secondary btn--sm">Xem</button>
            {range.from && <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setRange({ from: '', to: '' }); setEdited(null) }}>7 ngày qua</button>}
            {user?.role === 'admin' && <ExportButton code={code} range={draft} simulation={simulation} />}
          </form>
        </div>
        {rangeError && <p className="field__error">{rangeError}</p>}
        <Alert type="warning">{history.error}</Alert>

        <div role="group" aria-label="Chọn biểu đồ" className="seg rd-tabs">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" className="seg__btn" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>

        {history.loading && !points.length ? <Spinner /> : (
          <>
            {tab === 'level' && (
              <>
                <p className="rd-chart-title">Mực nước (m){!range.from && d.forecast_available ? ' và dự báo (nét đứt)' : ''}</p>
                <div className="chart">
                  <ResponsiveContainer width="100%" height={340}>
                    <LineChart data={levelData} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      {xAxis}
                      <YAxis domain={['auto', 'auto']} width={56} tickFormatter={(v) => num(v, 1)} />
                      <Tooltip labelFormatter={tooltipTime} formatter={(v, n) => [`${num(v)} m`, n]} />
                      <Legend />
                      {refKeys.map((r) => (
                        <ReferenceLine key={r.label} y={r.y} stroke={r.color} strokeDasharray={r.solid ? undefined : '6 3'} ifOverflow="extendDomain" />
                      ))}
                      <Line type="monotone" dataKey="wl" name="Mực nước đo" stroke={T.river} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                      <Line type="linear" dataKey="fc" name="Dự báo" stroke={T.text} strokeDasharray="5 5" dot={{ r: 4 }} connectNulls isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <ul className="rd-refs" aria-label="Các đường ngưỡng trên biểu đồ">
                  {refKeys.map((r) => (
                    <li key={r.label}>
                      <span className={`rd-refs__key${r.solid ? ' rd-refs__key--solid' : ''}`} style={{ borderColor: r.color }} />
                      {r.label} <span className="mono">{num(r.y)} m</span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {tab === 'flow' && (
              <>
                <p className="rd-chart-title">Lưu lượng (m³/s)</p>
                <div className="chart">
                  <ResponsiveContainer width="100%" height={340}>
                    <LineChart data={flowData} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      {xAxis}
                      <YAxis width={56} />
                      <Tooltip labelFormatter={tooltipTime} formatter={(v, n) => [`${num(v, 1)} m³/s`, n]} />
                      <Legend />
                      <Line type="monotone" dataKey="inflow" name="Lưu lượng đến" stroke={T.river} strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey="turbine" name="Qua máy" stroke={T.lineDon} dot={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey="spillway" name="Qua tràn" stroke={T.lineTruoc} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}

            {tab === 'rain' && (
              <>
                <p className="rd-chart-title">Lượng mưa lưu vực theo giờ (mm)</p>
                <div className="chart">
                  <ResponsiveContainer width="100%" height={340}>
                    <BarChart data={rainData} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      {xAxis}
                      <YAxis width={56} />
                      <Tooltip labelFormatter={tooltipTime} formatter={(v) => [`${num(v, 1)} mm`, 'Mưa']} />
                      <Bar dataKey="rain" name="Mưa" fill={T.river} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
            <p className="rd-card__src">Mưa: Open-Meteo (trung bình các điểm trên lưu vực). Số liệu vận hành: cổng PCTT Đà Nẵng.</p>
          </>
        )}
      </section>
    </div>
  )
}
