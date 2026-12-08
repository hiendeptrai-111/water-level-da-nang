import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, parseError } from '../api/client'
import { GROUPS, PEOPLE, PRIORITY_TEXT, WATER, minutesText } from '../api/sos'
import { waitText } from '../admin/adminFormat'
import { Badge, Drawer, Empty, Help, KV, PageHead } from '../admin/ui'
import Alert from '../components/Alert'
import OpsMap from '../components/OpsMap'
import Spinner from '../components/Spinner'
import { dateTime } from '../utils/format'

const label = (pairs, key) => Object.fromEntries(pairs)[key] || ''
const STATUS_FILTERS = [['', 'Đang mở + 24 giờ qua'], ['new', 'Mới gửi'], ['received', 'Đã tiếp nhận'],
  ['moving', 'Đang di chuyển'], ['rescued', 'Đã cứu'], ['unreachable', 'Không liên lạc được'],
  ['closed,cancelled', 'Đóng / huỷ']]

function PriorityBadge({ p }) {
  return <span className={`prio prio--${p.key}`}>{PRIORITY_TEXT[p.key]}</span>
}
const StatusPill = ({ s }) => <span className={`sos-status-pill sos-status-pill--${s.status}`}>{s.status_label}</span>

function Photo({ id }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let u = ''
    api.get(`/dispatch/sos/${id}/photo/`, { responseType: 'blob' }).then((r) => { u = URL.createObjectURL(r.data); setUrl(u) }).catch(() => {})
    return () => { if (u) URL.revokeObjectURL(u) }
  }, [id])
  return url ? <img src={url} alt="Ảnh người gửi đính kèm" className="sos-photo" /> : null
}

/** Up to 3 teams by travel time; the admin decides with "Phân công". */
function Suggestions({ id, code, onAssign, onRoute }) {
  const [sugg, setSugg] = useState(null)
  useEffect(() => {
    api.get(`/dispatch/sos/${id}/suggestions/`).then((r) => setSugg(r.data))
      .catch((e) => setSugg({ suggestions: [], error: parseError(e).message }))
  }, [id])
  if (!sugg) return <Spinner label="Đang tính tuyến đường…" />
  return (
    <>
      {sugg.error && <Alert type="warning">{sugg.error}</Alert>}
      {sugg.suggestions.length === 0 && !sugg.error && <Empty>Không có đội nào đang rảnh</Empty>}
      <ol className="a-suggest">
        {sugg.suggestions.slice(0, 3).map((s, i) => (
          <li key={s.team.id}>
            <div>
              <span className="a-suggest__rank">{i + 1}</span><strong>{s.team.name}</strong>
              <div className="a-sub">{s.seconds === null ? s.note : `${minutesText(s.seconds)} · ${s.mode === 'boat' ? 'ca nô' : 'đường bộ'}`}</div>
            </div>
            <div className="row">
              {s.path && <button type="button" className="btn btn--ghost btn--sm" onClick={() => onRoute(s.path)}>Xem tuyến</button>}
              <button type="button" className="btn btn--primary btn--sm"
                onClick={() => window.confirm(`Phân công ${s.team.name} cho SOS ${code}?`) && onAssign(s.team.id)}>Phân công</button>
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}

function Detail({ id, onChanged, onRoute, onClose }) {
  const [d, setD] = useState(null)
  const [msg, setMsg] = useState('')
  const [mergeInto, setMergeInto] = useState('')
  const [reassign, setReassign] = useState(false)
  const load = useCallback(() => api.get(`/dispatch/sos/${id}/`).then((r) => setD(r.data)), [id])
  useEffect(() => { load() }, [load])

  async function act(action, body) {
    setMsg('')
    try {
      await api.post(`/dispatch/sos/${id}/${action}/`, body)
      await load()
      setReassign(false)
      onChanged()
    } catch (e) { setMsg(parseError(e).message) }
  }
  if (!d) return <Drawer label="Chi tiết SOS" title="SOS" onClose={onClose}><Spinner /></Drawer>
  const open = ['new', 'received', 'moving'].includes(d.status)
  const needsTeam = ['new', 'received'].includes(d.status)
  return (
    <Drawer label={`Chi tiết SOS ${d.code}`} onClose={onClose}
      title={<><span className="mono">{d.code}</span><PriorityBadge p={d.priority} /><StatusPill s={d} />{d.is_demo && <Badge tone="warn">Demo</Badge>}</>}>
      <h3>Người gửi</h3>
      <KV rows={[
        ['Tên', d.sender_name || 'Chưa đăng nhập'],
        ['Điện thoại', d.phone && <a key="tel" className="mono" href={`tel:${d.phone}`}>{d.phone}</a>],
        ['Phường/xã', d.ward_label || 'Chưa rõ'],
        ['Chờ', waitText(d.wait_minutes)],
        ['Số người', label(PEOPLE, d.people_count)],
        ['Ưu tiên', d.vulnerable_groups.map((g) => label(GROUPS, g)).join(', ')],
        ['Mức nước', label(WATER, d.water_level)],
        ['Ghi chú', d.note],
        ['Đội', d.team && `${d.team.name}${d.eta_seconds ? ` · ${minutesText(d.eta_seconds)}` : ''}`],
      ]} />
      {d.has_photo && <Photo id={d.id} />}
      <Alert type="error">{msg}</Alert>
      {open && (
        <div className="row">
          {d.status === 'new' && <button type="button" className="btn btn--primary" onClick={() => act('receive')}>Tiếp nhận</button>}
          {d.status === 'moving' && !reassign && <button type="button" className="btn btn--secondary" onClick={() => setReassign(true)}>Đổi đội</button>}
          <button type="button" className="btn btn--ghost" onClick={() => window.confirm(`Đóng SOS ${d.code}?`) && act('close')}>Đóng</button>
        </div>
      )}
      {['rescued', 'unreachable'].includes(d.status) && (
        <button type="button" className="btn btn--secondary" onClick={() => act('close')}>Đóng SOS</button>
      )}
      {(needsTeam || reassign) && (
        <>
          <h3>Gợi ý đội <Help>Xếp theo thời gian tiếp cận ước tính. Chỉ là gợi ý: admin bấm Phân công.</Help></h3>
          <Suggestions id={d.id} code={d.code} onRoute={onRoute} onAssign={(team) => act('assign', { team })} />
        </>
      )}
      <details className="a-details">
        <summary>Vị trí, lịch sử, gộp trùng</summary>
        <KV rows={[
          ['Vị trí', <span key="p" className="mono">{Number(d.latitude).toFixed(5)}, {Number(d.longitude).toFixed(5)}</span>],
          ['Nguồn', d.location_source === 'map' ? 'Chọn trên bản đồ' : `GPS ±${Math.round(d.accuracy_m || 0)} m`],
          ['Điểm ưu tiên', <span key="s" className="mono">{d.priority_score}</span>],
          ['Admin tiếp nhận', d.handled_by],
          ['Gộp vào', d.merged_into_code],
        ]} />
        {open && (
          <form className="inline-form" onSubmit={(e) => { e.preventDefault(); if (mergeInto) act('merge', { into: mergeInto }) }}>
            <label htmlFor="merge-into">Gộp vào mã</label>
            <input id="merge-into" className="mono" size={8} value={mergeInto} onChange={(e) => setMergeInto(e.target.value.toUpperCase())} />
            <button type="submit" className="btn btn--ghost btn--sm">Gộp</button>
          </form>
        )}
        <ol className="history">
          {d.history.map((h, i) => (
            <li key={i}><span className="mono small">{dateTime(h.time)}</span> · {h.to_label}{h.note ? ` – ${h.note}` : ''}{h.actor ? <span className="muted"> ({h.actor})</span> : null}</li>
          ))}
        </ol>
      </details>
    </Drawer>
  )
}

/** CN17, CN18: dispatch screen (admin only). Reloads every dispatch_refresh_seconds. */
export default function DispatchPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [wardFilter, setWardFilter] = useState('')
  const [selected, setSelected] = useState(null)
  const [route, setRoute] = useState(null)
  const select = useCallback((id) => { setSelected(id); setRoute(null) }, [])

  const load = useCallback(() => {
    api.get('/dispatch/sos/', { params: statusFilter ? { status: statusFilter } : {} })
      .then((r) => { setData(r.data); setError('') }).catch((e) => setError(parseError(e).message))
  }, [statusFilter])
  useEffect(() => { load() }, [load])
  const refresh = data?.refresh_seconds
  useEffect(() => {
    if (!refresh) return undefined
    const id = setInterval(load, refresh * 1000)
    return () => clearInterval(id)
  }, [load, refresh])

  const wards = useMemo(() => [...new Map((data?.sos || []).filter((s) => s.ward).map((s) => [s.ward, s.ward_label])).entries()], [data])
  const list = (data?.sos || []).filter((s) => !wardFilter || String(s.ward) === wardFilter)
  const focus = useMemo(() => {
    const s = list.find((x) => x.id === selected)
    return s ? [Number(s.latitude), Number(s.longitude)] : null
  }, [list, selected])
  const openCount = list.filter((s) => ['new', 'received', 'moving', 'unreachable'].includes(s.status)).length

  return (
    <div className="a-page--wide" style={{ display: 'contents' }}>
      <PageHead title="Điều phối SOS" sub={data && `${openCount} SOS đang mở · tự tải lại mỗi ${data.refresh_seconds} giây`} />
      <Alert type="error">{error}</Alert>
      {!data ? <Spinner /> : (
        <div className="a-dispatch">
          <div className="a-card a-dispatch__map">
            <OpsMap sos={list} teams={data.teams} floods={data.flood_points} route={route} selected={selected}
              onSelect={select} focus={focus} fit={!selected} />
            <div className="legend small">
              {Object.entries(PRIORITY_TEXT).map(([k, t]) => <span key={k} className="legend__item"><span className={`legend__dot pin--p-${k}`} />{t}</span>)}
              <span className="legend__item"><span className="legend__dot pin--team-available" />Đội rảnh</span>
              <span className="legend__item"><span className="legend__dot pin--flood-no_car" />Điểm ngập</span>
            </div>
          </div>
          <div className="a-card">
            <div className="a-filters">
              <select aria-label="Lọc theo trạng thái" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                {STATUS_FILTERS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
              <select aria-label="Lọc theo phường/xã" value={wardFilter} onChange={(e) => setWardFilter(e.target.value)}>
                <option value="">Mọi phường/xã</option>
                {wards.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
              </select>
            </div>
            <ul className="a-sos-list" aria-label="Danh sách SOS theo mức ưu tiên">
              {list.length === 0 && <li><Empty>Không có SOS chờ xử lý</Empty></li>}
              {list.map((s) => (
                <li key={s.id}>
                  <button type="button" className="sos-row" aria-pressed={s.id === selected} onClick={() => select(s.id)}>
                    <span className="mono sos-row__code">{s.code}</span>
                    <span className="sos-row__where">{s.ward_label || 'Chưa rõ phường/xã'}</span>
                    <span className="sos-row__prio"><PriorityBadge p={s.priority} /></span>
                    <span className="sos-row__wait">{waitText(s.wait_minutes)}</span>
                    <span className="sos-row__status"><StatusPill s={s} /></span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {selected && <Detail key={selected} id={selected} onChanged={load} onRoute={setRoute} onClose={() => select(null)} />}
    </div>
  )
}
