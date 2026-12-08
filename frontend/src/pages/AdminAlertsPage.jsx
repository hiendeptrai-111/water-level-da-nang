import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, parseError } from '../api/client'
import { Badge, Drawer, Empty, KV, MoreFilters, PageHead, RowOpen, Section, rowProps } from '../admin/ui'
import Alert from '../components/Alert'
import LevelBadge from '../components/LevelBadge'
import Spinner from '../components/Spinner'
import { dateTime, num, toLocalInput } from '../utils/format'
import { MAX_CONTENT, vnInputToIso } from './emergencyForm'

const RESERVOIRS = [['', 'Tất cả hồ'], ['av', 'A Vương'], ['dm', 'Đăk Mi 4'], ['sb', 'Sông Bung 4'], ['st', 'Sông Tranh 2']]
const names = (a) => a.reservoirs.map((r) => r.name).join(', ')

function stateBadge(a) {
  const now = Date.now()
  if (a.ended_at && new Date(a.ended_at) <= now) return <Badge>Đã kết thúc</Badge>
  if (new Date(a.valid_until) <= now) return <Badge>Hết hiệu lực</Badge>
  return <Badge tone="ok">Đang hiệu lực</Badge>
}

/** Forecast behind an automatic alert, and who was notified. */
function AlertDetail({ id }) {
  const [d, setD] = useState(null)
  useEffect(() => { api.get(`/admin/alerts/${id}/`).then((r) => setD(r.data)) }, [id])
  if (!d) return <Spinner />
  return (
    <>
      {d.forecast && (
        <>
          <h3>Dự báo lúc {dateTime(d.forecast.issued_at)}</h3>
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Tầm</th><th className="a-num">Mực nước</th><th>Mức</th><th>Mô hình báo</th></tr></thead>
              <tbody>
                {d.forecast.horizons.map((h) => (
                  <tr key={h.horizon}>
                    <td>{h.horizon} giờ</td>
                    <td className="a-num">{h.expected_level === null ? '—' : `${num(h.expected_level)} m`}</td>
                    <td><LevelBadge level={h.alert_level} /></td>
                    <td className="small">{[h.baseline_alert && 'Baseline', h.a_alert && 'A',
                      h.b_alert && `B${h.xgb_probability !== null ? ` ${num(h.xgb_probability * 100, 0)}%` : ''}`].filter(Boolean).join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="a-sub">Mô hình {d.forecast.model_version}</p>
        </>
      )}
      <h3>Người nhận ({d.notifications.length})</h3>
      {d.notifications.length === 0 ? <Empty>Không gửi thông báo</Empty> : (
        <ul className="plain-list small">
          {d.notifications.map((n) => (
            <li key={`${n.recipient}-${n.channel}-${n.created_at}`}>
              {n.recipient} · {n.channel === 'web' ? 'website' : 'email'}{n.is_reminder ? ' (nhắc lại)' : ''} ·{' '}
              {n.channel === 'web' ? (n.seen_at ? `đã xem ${dateTime(n.seen_at)}` : 'chưa xem') : (n.sent ? 'đã gửi' : 'gửi lỗi')}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Edit the text / validity of an emergency alert, or end it. */
function EmergencyActions({ e, onChanged }) {
  const [edit, setEdit] = useState(false)
  const [content, setContent] = useState(e.content)
  const [until, setUntil] = useState(toLocalInput(e.valid_until))
  const [err, setErr] = useState('')
  async function save() {
    try { await api.patch(`/admin/emergency/${e.id}/`, { content, valid_until: vnInputToIso(until) }); setEdit(false); setErr(''); onChanged() } catch (x) { setErr(parseError(x).message) }
  }
  if (!e.active) return null
  return edit ? (
    <div className="form">
      <textarea rows="6" maxLength={MAX_CONTENT} value={content} onChange={(x) => setContent(x.target.value)} aria-label="Nội dung" />
      <label className="small" htmlFor={`until-${e.id}`}>Hiệu lực đến</label>
      <input id={`until-${e.id}`} type="datetime-local" value={until} onChange={(x) => setUntil(x.target.value)} />
      {err && <p className="field__error">{err}</p>}
      <div className="row">
        <button type="button" className="btn btn--primary btn--sm" onClick={save}>Lưu</button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEdit(false)}>Huỷ</button>
      </div>
    </div>
  ) : <button type="button" className="btn btn--secondary btn--sm" onClick={() => setEdit(true)}>Sửa nội dung</button>
}

/** CN11 + CN12: alerts in force (with "Kết thúc" for emergencies) and the history with filters. */
export default function AdminAlertsPage() {
  const [active, setActive] = useState(null)
  const [emergencies, setEmergencies] = useState([])
  const [filters, setFilters] = useState({ reservoir: '', level: '', from: '', to: '', simulation: '' })
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState(null)
  const set = (k) => (e) => { setPage(1); setFilters((f) => ({ ...f, [k]: e.target.value })) }

  const loadActive = useCallback(() => Promise.all([api.get('/admin/alerts/', { params: { active: 1 } }), api.get('/admin/emergency/')])
    .then(([a, e]) => { setActive(a.data.results); setEmergencies(e.data); setError('') })
    .catch(() => setError('Không tải được cảnh báo.')), [])
  const loadHistory = useCallback(() => {
    const params = Object.fromEntries(Object.entries({ ...filters, page }).filter(([, v]) => v))
    api.get('/admin/alerts/', { params }).then((r) => setHistory(r.data)).catch(() => setError('Không tải được lịch sử cảnh báo.'))
  }, [filters, page])
  useEffect(() => { loadActive() }, [loadActive])
  useEffect(() => { loadHistory() }, [loadHistory])
  useEffect(() => {
    const id = setInterval(loadActive, 30 * 1000)          // e-mail progress, validity
    return () => clearInterval(id)
  }, [loadActive])
  const reloadAll = () => { loadActive(); loadHistory() }

  // emergencies (demo ones included) carry the e-mail progress; merge them into the active list by id
  const byId = Object.fromEntries(emergencies.map((e) => [e.id, e]))
  const current = [...(active || []), ...emergencies.filter((e) => e.active && !(active || []).some((a) => a.id === e.id))
    .map((e) => ({ ...e, level: 'emergency' }))]
  const all = [...current, ...(history?.results || [])]
  const sel = all.find((a) => a.id === open)
  const em = sel && byId[sel.id]

  async function end(a) {
    if (!window.confirm('Kết thúc cảnh báo khẩn cấp này? Biểu ngữ sẽ tắt trên toàn site.')) return
    try { await api.post(`/admin/emergency/${a.id}/end/`); setMsg('Đã kết thúc cảnh báo khẩn cấp.'); reloadAll() } catch (e) { setError(parseError(e).message) }
  }
  const more = ['from', 'to', 'simulation'].filter((k) => filters[k]).length

  return (
    <>
      <PageHead title="Cảnh báo" sub={active && `${current.length} đang hiệu lực`}>
        <Link to="/admin/emergency" className="btn btn--emergency btn--sm">Phát khẩn cấp</Link>
      </PageHead>
      <Alert type="error">{error}</Alert>
      <Alert type="success">{msg}</Alert>

      <Section title="Đang hiệu lực">
        {!active ? <Spinner /> : current.length === 0 ? <Empty>Không có cảnh báo đang hiệu lực</Empty> : (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Mức</th><th>Hồ</th><th>Từ</th><th className="a-hide-sm">Đến</th><th className="a-num a-hide-sm">Đã xem</th><th /></tr></thead>
              <tbody>
                {current.map((a) => (
                  <tr key={a.id} {...rowProps(open === a.id, () => setOpen(a.id))}>
                    <td><LevelBadge level={a.level} />{a.is_simulation && <> <Badge tone="warn">Mô phỏng</Badge></>}</td>
                    <td><RowOpen onOpen={() => setOpen(a.id)}>{names(a)}</RowOpen></td>
                    <td className="a-time">{dateTime(a.starts_at)}</td>
                    <td className="a-time a-hide-sm">{dateTime(a.valid_until)}</td>
                    <td className="a-num a-hide-sm">{a.seen_count ?? 0}/{a.notification_count ?? 0}</td>
                    <td><div className="a-actions">
                      {byId[a.id]?.active && <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => end(a)}>Kết thúc</button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Lịch sử">
        <div className="a-filters">
          <select aria-label="Hồ" value={filters.reservoir} onChange={set('reservoir')}>{RESERVOIRS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
          <select aria-label="Mức" value={filters.level} onChange={set('level')}>
            <option value="">Mọi mức</option><option value="watch">Theo dõi</option><option value="warning">Cảnh báo</option><option value="emergency">Khẩn cấp</option>
          </select>
          <MoreFilters active={more}>
            <label>Từ ngày <input type="date" value={filters.from} onChange={set('from')} /></label>
            <label>Đến ngày <input type="date" value={filters.to} onChange={set('to')} /></label>
            <label>Nguồn dữ liệu
              <select value={filters.simulation} onChange={set('simulation')}>
                <option value="">Dữ liệu thật</option><option value="1">Dữ liệu mô phỏng</option>
              </select>
            </label>
          </MoreFilters>
          {filters.simulation && <Badge tone="warn">Mô phỏng</Badge>}
        </div>
        {!history ? <Spinner /> : history.results.length === 0 ? <Empty>Không có cảnh báo</Empty> : (
          <>
            <div className="a-table-wrap">
              <table className="a-table">
                <thead><tr><th>Mức</th><th>Hồ</th><th>Bắt đầu</th><th className="a-hide-sm">Nguồn</th><th>Trạng thái</th></tr></thead>
                <tbody>
                  {history.results.map((a) => (
                    <tr key={a.id} {...rowProps(open === a.id, () => setOpen(a.id))}>
                      <td><LevelBadge level={a.level} /></td>
                      <td><RowOpen onOpen={() => setOpen(a.id)}>{names(a)}</RowOpen></td>
                      <td className="a-time">{dateTime(a.starts_at)}</td>
                      <td className="a-hide-sm">{a.source_label}</td>
                      <td>{stateBadge(a)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="a-pager">
              <span>{history.count} cảnh báo</span>
              <button type="button" className="btn btn--ghost btn--sm" disabled={!history.previous} onClick={() => setPage((p) => p - 1)}>Trước</button>
              <span>Trang {page}</span>
              <button type="button" className="btn btn--ghost btn--sm" disabled={!history.next} onClick={() => setPage((p) => p + 1)}>Sau</button>
            </div>
          </>
        )}
      </Section>

      {sel && (
        <Drawer label="Chi tiết cảnh báo" title={<><LevelBadge level={sel.level} />{names(sel)}</>} onClose={() => setOpen(null)}>
          <div className="row">{stateBadge(sel)}{sel.is_simulation && <Badge tone="warn">Mô phỏng</Badge>}</div>
          <p className="a-pre">{sel.content}</p>
          <KV rows={[
            ['Nguồn', sel.source_label],
            ['Phát bởi', sel.issued_by],
            ['Bắt đầu', dateTime(sel.starts_at)],
            ['Hiệu lực đến', dateTime(sel.valid_until)],
            ['Kết thúc', sel.ended_at && dateTime(sel.ended_at)],
            ['Phường/xã', sel.wards?.length ? `${sel.wards.length} nơi` : ''],
            ['Đã xem', `${sel.seen_count ?? 0}/${sel.notification_count ?? 0}`],
            ['Email', em && `đã gửi ${em.email_sent}${em.email_pending ? `, chờ ${em.email_pending}` : ''}`],
          ]} />
          {em && <EmergencyActions key={em.id} e={em} onChanged={reloadAll} />}
          {em?.active && <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => end(sel)}>Kết thúc</button>}
          {sel.source !== 'manual' && <AlertDetail id={sel.id} />}
        </Drawer>
      )}
    </>
  )
}
