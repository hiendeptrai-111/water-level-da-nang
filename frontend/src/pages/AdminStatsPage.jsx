import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/client'
import Icon from '../admin/Icon'
import { Badge, Empty, Help, MoreFilters, PageHead, Section } from '../admin/ui'
import Alert from '../components/Alert'
import Spinner from '../components/Spinner'
import { useTheme } from '../theme/ThemeContext'
import { THEMES } from '../theme/themes'
import { num, toLocalDate } from '../utils/format'

const daysAgo = (n) => toLocalDate(new Date(Date.now() - n * 86400 * 1000).toISOString())
const minutes = (v) => (v === null || v === undefined ? '—' : num(v, 1))
const pct = (v) => (v === null || v === undefined ? '—' : num(v, 1))
const dayLabel = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

function Tile({ label, value, unit, sub, help }) {
  return (
    <div className="a-tile">
      <div className="a-tile__label">{label}{help && <Help>{help}</Help>}</div>
      <div className="a-tile__num">{value}{unit && value !== '—' && <span className="stat__unit">{unit}</span>}</div>
      {sub && <div className="a-tile__sub">{sub}</div>}
    </div>
  )
}

function ChartTooltip({ active, payload, label, unit, labelFormat = (x) => x }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tip">
      <div className="chart-tip__label">{labelFormat(label)}</div>
      <div><strong className="mono">{payload[0].value}</strong> {unit}</div>
    </div>
  )
}

/** CN22: statistics for admins, with a date filter, a demo-data switch and CSV / Excel export. */
export default function AdminStatsPage() {
  const { theme } = useTheme()
  const T = THEMES[theme]
  const [filters, setFilters] = useState({ from: daysAgo(29), to: daysAgo(0), include_demo: false })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const params = { from: filters.from, to: filters.to, include_demo: filters.include_demo ? 1 : 0 }

  useEffect(() => {
    api.get('/admin/stats/', { params: { from: filters.from, to: filters.to, include_demo: filters.include_demo ? 1 : 0 } })
      .then((r) => { setData(r.data); setError('') })
      .catch((e) => setError(Object.values(e?.response?.data || {})[0] || 'Không tải được thống kê.'))
  }, [filters])

  async function download(file) {
    setBusy(file)
    try {
      const r = await api.get('/admin/stats/export/', { params: { ...params, file }, responseType: 'blob' })
      const url = URL.createObjectURL(r.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `thong_ke_${filters.from}_${filters.to}.${file}`
      a.click()
      URL.revokeObjectURL(url)
    } catch { setError('Không xuất được tệp.') }
    setBusy('')
  }

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const o = data?.outcomes
  const axis = { stroke: T.tick, fontSize: 12 }
  const wards = (data?.sos_by_ward || []).slice(0, 10)
  const byReservoir = {}
  for (const r of data?.alerts_by_reservoir || []) {
    byReservoir[r.reservoir] = { ...(byReservoir[r.reservoir] || {}), [r.level]: r.count }
  }

  return (
    <>
      <PageHead title="Thống kê" sub={data && `${dayLabel(data.from)} – ${dayLabel(data.to)}${filters.include_demo ? ' · gồm dữ liệu mô phỏng' : ''}`}>
        <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => download('csv')}><Icon name="download" size={16} />{busy === 'csv' ? 'Đang xuất…' : 'CSV'}</button>
        <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => download('xlsx')}><Icon name="download" size={16} />{busy === 'xlsx' ? 'Đang xuất…' : 'Excel'}</button>
      </PageHead>
      <div className="a-filters" role="search">
        <label className="small" htmlFor="st-from">Từ</label>
        <input id="st-from" type="date" value={filters.from} max={filters.to} onChange={set('from')} />
        <label className="small" htmlFor="st-to">Đến</label>
        <input id="st-to" type="date" value={filters.to} min={filters.from} onChange={set('to')} />
        <MoreFilters active={filters.include_demo ? 1 : 0}>
          <label className="check"><input type="checkbox" checked={filters.include_demo} onChange={set('include_demo')} />Gồm dữ liệu mô phỏng</label>
        </MoreFilters>
        {filters.include_demo && <Badge tone="warn">Có mô phỏng</Badge>}
      </div>
      <Alert type="error">{error}</Alert>
      {!data ? <Spinner /> : (
        <>
          <div className="a-tiles">
            <Tile label="Tổng SOS" value={o.total} sub={`${o.open} đang mở`} />
            <Tile label="Đã cứu" value={pct(o.rescued_pct)} unit="%" sub={`${o.rescued} SOS`} />
            <Tile label="Tiếp nhận trung bình" value={minutes(data.time_to_received_min.mean)} unit="phút"
              sub={`Trung vị ${minutes(data.time_to_received_min.median)} phút`}
              help="Từ lúc gửi tới lần đầu được xử lý (admin tiếp nhận, phân công hoặc đội nhận), theo lịch sử SOS." />
            <Tile label="Đến nơi trung bình" value={minutes(data.time_to_arrived_min.mean)} unit="phút"
              sub={`Trung vị ${minutes(data.time_to_arrived_min.median)} phút`}
              help={'Từ lúc gửi tới lần đầu đội báo "Đã đến nơi".'} />
          </div>

          <div className="a-cols">
            <Section title="SOS theo ngày">
              <div className="a-chart" role="img" aria-label={`Biểu đồ số SOS mỗi ngày từ ${data.from} đến ${data.to}`}>
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={data.sos_by_day} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={T.grid} />
                    <XAxis dataKey="date" tickFormatter={dayLabel} tick={axis} stroke={T.grid} minTickGap={12} />
                    <YAxis allowDecimals={false} tick={axis} stroke={T.grid} />
                    <Tooltip cursor={{ fill: T.grid }} content={<ChartTooltip unit="SOS" labelFormat={dayLabel} />} />
                    <Bar dataKey="count" fill={T.river} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Section>
            <Section title={<>SOS theo phường/xã{data.sos_by_ward.length > wards.length && <span className="a-sub">{wards.length} nơi nhiều nhất</span>}</>}>
              {wards.length === 0 ? <Empty>Không có SOS trong khoảng này</Empty> : (
                <div className="a-chart" role="img" aria-label="Biểu đồ số SOS theo phường/xã">
                  <ResponsiveContainer width="100%" height={Math.max(140, wards.length * 34)}>
                    <BarChart data={wards} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }}>
                      <CartesianGrid horizontal={false} stroke={T.grid} />
                      <XAxis type="number" allowDecimals={false} tick={axis} stroke={T.grid} />
                      <YAxis type="category" dataKey="ward" width={170} interval={0} tick={axis} stroke={T.grid} />
                      <Tooltip cursor={{ fill: T.grid }} content={<ChartTooltip unit="SOS" />} />
                      <Bar dataKey="count" fill={T.river} radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Section>
          </div>

          <Section>
            <details className="a-details">
              <summary>Số liệu chi tiết (bảng)</summary>
              <div className="a-cols" style={{ marginTop: 8 }}>
                <div className="a-table-wrap">
                  <table className="a-table">
                    <thead><tr><th>Kết quả SOS</th><th className="a-num">Số</th><th className="a-num">%</th></tr></thead>
                    <tbody>
                      <tr><td>Đã cứu</td><td className="a-num">{o.rescued}</td><td className="a-num">{pct(o.rescued_pct)}</td></tr>
                      <tr><td>Huỷ</td><td className="a-num">{o.cancelled}</td><td className="a-num">{pct(o.cancelled_pct)}</td></tr>
                      <tr><td>Trùng lặp (gộp)</td><td className="a-num">{o.duplicate}</td><td className="a-num">{pct(o.duplicate_pct)}</td></tr>
                      <tr><td>Không liên lạc được</td><td className="a-num">{o.unreachable}</td><td className="a-num">—</td></tr>
                      <tr><td>Đang mở</td><td className="a-num">{o.open}</td><td className="a-num">—</td></tr>
                    </tbody>
                  </table>
                </div>
                <div className="a-table-wrap">
                  <table className="a-table">
                    <thead><tr><th>Cảnh báo theo hồ</th><th className="a-num">Theo dõi</th><th className="a-num">Cảnh báo</th><th className="a-num">Khẩn cấp</th></tr></thead>
                    <tbody>
                      {Object.keys(byReservoir).length === 0 && <tr><td colSpan={4}><Empty>Không có cảnh báo</Empty></td></tr>}
                      {Object.entries(byReservoir).map(([name, c]) => (
                        <tr key={name}><td>{name}</td><td className="a-num">{c.watch || 0}</td><td className="a-num">{c.warning || 0}</td><td className="a-num">{c.emergency || 0}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="a-table-wrap">
                  <table className="a-table">
                    <thead><tr><th>Phường/xã</th><th className="a-num">Số SOS</th></tr></thead>
                    <tbody>{data.sos_by_ward.map((w) => <tr key={w.ward}><td>{w.ward}</td><td className="a-num">{w.count}</td></tr>)}</tbody>
                  </table>
                </div>
              </div>
            </details>
          </Section>
        </>
      )}
    </>
  )
}
