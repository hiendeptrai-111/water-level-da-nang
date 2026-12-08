import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, parseError } from '../api/client'
import { FLOOD_LEVELS, compressImage, currentPosition, withRetry } from '../api/sos'
import { useAuth } from '../auth/AuthContext'
import Alert from '../components/Alert'
import OptionButtons from '../components/OptionButtons'
import Spinner from '../components/Spinner'
import { ago, personName } from '../admin/adminFormat'
import { useSummary } from '../admin/SummaryContext'
import { Badge, Drawer, Empty, KV, PageHead, RowOpen, Section, rowProps } from '../admin/ui'
import { dateTime } from '../utils/format'

const HomeMap = lazy(() => import('../components/HomeMap'))
const OpsMap = lazy(() => import('../components/OpsMap'))
const levelText = (k) => Object.fromEntries(FLOOD_LEVELS)[k] || k

/** CN20: report a flooded road (residents: waits for approval; teams/admins: used at once). */
export function FloodReportPage() {
  const { user } = useAuth()
  const [loc, setLoc] = useState(null)
  const [level, setLevel] = useState('')
  const [photo, setPhoto] = useState(null)
  const [state, setState] = useState('')
  const [done, setDone] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    currentPosition().then((p) => setLoc([p.latitude, p.longitude])).catch(() => setState('Không lấy được GPS: chọn vị trí trên bản đồ.'))
  }, [])

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!loc) { setError('Chọn vị trí trên bản đồ.'); return }
    if (!level) { setError('Chọn mức ngập.'); return }
    const form = new FormData()
    form.append('latitude', loc[0].toFixed(6))
    form.append('longitude', loc[1].toFixed(6))
    form.append('level', level)
    if (photo) form.append('photo', await compressImage(photo))
    try {
      const res = await withRetry(() => api.post('/flood-points/', form), (n) => setState(`Đang gửi lại (lần ${n})…`))
      setDone(res.data)
    } catch (err) { setError(parseError(err).message || Object.values(parseError(err).fields).join(' ')) }
  }

  if (done) {
    return (
      <div className="page page--narrow">
        <Alert type="success">
          {done.status === 'pending' ? 'Đã gửi. Điểm ngập sẽ được admin duyệt trước khi dùng để tính đường cứu hộ.'
            : 'Đã ghi nhận. Điểm ngập được dùng ngay để tính đường cứu hộ.'} Điểm ngập tự hết hạn nếu không ai xác nhận lại.
        </Alert>
        <div className="row"><Link to="/flood-points" className="btn btn--secondary">Xem bản đồ điểm ngập</Link>
          <button type="button" className="btn btn--ghost" onClick={() => { setDone(null); setLevel(''); setPhoto(null) }}>Báo điểm khác</button></div>
      </div>
    )
  }
  return (
    <form className="page page--narrow form" onSubmit={submit}>
      <h1>Báo điểm ngập</h1>
      <p className="muted">Báo đoạn đường bị ngập để đội cứu hộ tránh khi đi cứu người.
        {user?.role === 'citizen' && ' Báo của người dân được admin duyệt trước khi dùng.'}</p>
      <p className="small" role="status">{loc ? `Vị trí: ${loc[0].toFixed(5)}, ${loc[1].toFixed(5)} (bấm vào bản đồ để chỉnh)` : state || 'Đang lấy vị trí…'}</p>
      <div className="map-picker__map">
        <Suspense fallback={<Spinner />}>
          <HomeMap position={loc} onPick={(lat, lng) => setLoc([lat, lng])} />
        </Suspense>
      </div>
      <OptionButtons label="Mức ngập" options={FLOOD_LEVELS} value={level} onChange={setLevel} />
      <div className="field">
        <label htmlFor="flood-photo" className="field__label">Ảnh <span className="field__opt">(1 ảnh, tự nén nhỏ)</span></label>
        <input id="flood-photo" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
      </div>
      <Alert type="error">{error}</Alert>
      <button type="submit" className="btn btn--primary btn--block">Gửi</button>
    </form>
  )
}

/** Public map: approved flood points only, without who reported them. */
export function FloodMapPage() {
  const { user } = useAuth()
  const [points, setPoints] = useState(null)
  useEffect(() => { api.get('/flood-points/', { skipAuth: true }).then((r) => setPoints(r.data)).catch(() => setPoints([])) }, [])
  return (
    <div className="page">
      <div className="page__head">
        <h1>Điểm ngập đã xác nhận</h1>
        {user && <Link to="/flood-points/report" className="btn btn--primary btn--sm">Báo điểm ngập</Link>}
      </div>
      {!points ? <Spinner /> : (
        <>
          <div className="panel ops-map-frame">
            <Suspense fallback={<Spinner />}><OpsMap floods={points} sos={[]} teams={[]} fit={false} /></Suspense>
          </div>
          <div className="legend small">
            {FLOOD_LEVELS.map(([k, t]) => <span key={k} className="legend__item"><span className={`legend__dot pin--flood-${k}`} />{t}</span>)}
          </div>
          <p className="muted small">{points.length} điểm ngập đang có hiệu lực. Điểm ngập tự hết hạn nếu không được xác nhận lại.</p>
        </>
      )}
    </div>
  )
}

function FloodPhoto({ id }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let u = ''
    api.get(`/admin/flood-points/${id}/photo/`, { responseType: 'blob' }).then((r) => { u = URL.createObjectURL(r.data); setUrl(u) }).catch(() => {})
    return () => { if (u) URL.revokeObjectURL(u) }
  }, [id])
  return url ? <img src={url} alt="Ảnh điểm ngập" className="sos-photo" /> : null
}

const FLOOD_TONE = { pending: 'warn', approved: 'ok', rejected: 'muted', expired: 'muted' }

/** CN21: pending reports first (approve / reject in the row), then the others; details in a side panel. */
export function AdminFloodPage() {
  const [filter, setFilter] = useState('approved')
  const [pending, setPending] = useState(null)
  const [others, setOthers] = useState(null)
  const [open, setOpen] = useState(null)
  const [msg, setMsg] = useState('')
  const { reload: reloadSummary } = useSummary()
  const load = useCallback(() => Promise.all([
    api.get('/admin/flood-points/', { params: { status: 'pending' } }),
    api.get('/admin/flood-points/', { params: { status: filter } }),
  ]).then(([p, o]) => { setPending(p.data); setOthers(o.data) }).catch((e) => setMsg(parseError(e).message)), [filter])
  useEffect(() => { load() }, [load])

  async function act(p, action, body) {
    setMsg('')
    try { await api.post(`/admin/flood-points/${p.id}/${action}/`, body); load(); reloadSummary() } catch (e) { setMsg(parseError(e).message) }
  }
  const all = [...(pending || []), ...(others || [])]
  const approved = all.filter((q) => q.status === 'approved')
  const near = (p) => approved.filter((q) => q.id !== p.id
    && Math.hypot(q.latitude - p.latitude, (q.longitude - p.longitude) * Math.cos(p.latitude * Math.PI / 180)) * 111320 < 300)
  const sel = all.find((p) => p.id === open)
  const mapPoints = [...new Map(all.filter((p) => ['pending', 'approved'].includes(p.status)).map((p) => [p.id, p])).values()]

  const row = (p, withActions) => (
    <tr key={p.id} {...rowProps(open === p.id, () => setOpen(p.id))}>
      <td><RowOpen onOpen={() => setOpen(p.id)}>{levelText(p.level)}</RowOpen>{p.is_demo && <> <Badge tone="warn">Demo</Badge></>}</td>
      <td className="a-hide-sm">{personName(p.reporter)}</td>
      <td className="a-time" title={dateTime(p.created_at)}>{ago(p.created_at)}</td>
      {withActions ? (
        <td><div className="a-actions">
          <button type="button" className="btn btn--primary btn--sm" onClick={() => act(p, 'approve')}>Duyệt</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => act(p, 'reject')}>Từ chối</button>
        </div></td>
      ) : <td><Badge tone={FLOOD_TONE[p.status]}>{p.status_label}</Badge></td>}
    </tr>
  )
  const table = (items, withActions) => (
    <div className="a-table-wrap">
      <table className="a-table">
        <thead><tr><th>Mức ngập</th><th className="a-hide-sm">Người báo</th><th>Báo lúc</th><th>{withActions ? '' : 'Trạng thái'}</th></tr></thead>
        <tbody>{items.map((p) => row(p, withActions))}</tbody>
      </table>
    </div>
  )

  return (
    <div className="a-page--wide" style={{ display: 'contents' }}>
      <PageHead title="Điểm ngập" sub={pending && `${pending.length} chờ duyệt · tự hết hạn nếu không xác nhận lại`} />
      <Alert type="error">{msg}</Alert>
      <div className="a-dispatch">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <Section title={<>Chờ duyệt{pending?.length > 0 && <Badge tone="warn">{pending.length}</Badge>}</>}>
            {!pending ? <Spinner /> : pending.length === 0 ? <Empty>Không có điểm ngập chờ duyệt</Empty> : table(pending, true)}
          </Section>
          <Section title="Các điểm khác" action={
            <select aria-label="Lọc trạng thái" value={filter} onChange={(e) => setFilter(e.target.value)} className="select--auto">
              <option value="approved">Đã duyệt</option><option value="rejected">Từ chối</option><option value="expired">Hết hạn</option>
            </select>}>
            {!others ? <Spinner /> : others.length === 0 ? <Empty>Không có điểm ngập</Empty> : table(others, false)}
          </Section>
        </div>
        <div className="a-card a-dispatch__map">
          <Suspense fallback={<Spinner />}><OpsMap floods={mapPoints} sos={[]} teams={[]} fit={false} /></Suspense>
          <div className="legend small">
            {FLOOD_LEVELS.map(([k, t]) => <span key={k} className="legend__item"><span className={`legend__dot pin--flood-${k}`} />{t}</span>)}
          </div>
        </div>
      </div>
      {sel && (
        <Drawer label={`Chi tiết điểm ngập #${sel.id}`} onClose={() => setOpen(null)}
          title={<>Điểm ngập #{sel.id} <Badge tone={FLOOD_TONE[sel.status]}>{sel.status_label}</Badge>{sel.is_demo && <Badge tone="warn">Demo</Badge>}</>}>
          <KV rows={[
            ['Mức ngập', levelText(sel.level)],
            ['Người báo', sel.reporter],
            ['Báo lúc', dateTime(sel.created_at)],
            ['Hết hạn', dateTime(sel.expires_at)],
            ['Vị trí', <span key="p" className="mono">{Number(sel.latitude).toFixed(5)}, {Number(sel.longitude).toFixed(5)}</span>],
          ]} />
          {sel.has_photo && <FloodPhoto id={sel.id} />}
          {['pending', 'approved'].includes(sel.status) && (
            <>
              <div className="row">
                {sel.status === 'pending' && <button type="button" className="btn btn--primary btn--sm" onClick={() => act(sel, 'approve')}>Duyệt</button>}
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => act(sel, 'reject')}>Từ chối</button>
                {near(sel).length > 0 && (
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => act(sel, 'merge', { into: near(sel)[0].id })}>
                    Gộp vào #{near(sel)[0].id}
                  </button>
                )}
              </div>
              <label htmlFor={`lvl-${sel.id}`} className="small">Sửa mức ngập</label>
              <select id={`lvl-${sel.id}`} value={sel.level} onChange={(e) => act(sel, 'level', { level: e.target.value })}>
                {FLOOD_LEVELS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
            </>
          )}
        </Drawer>
      )}
    </div>
  )
}
