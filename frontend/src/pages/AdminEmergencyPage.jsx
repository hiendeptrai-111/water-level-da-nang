import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, parseError } from '../api/client'
import { useWards } from '../api/wards'
import { Badge, Drawer, Empty, Help, PageHead, Section } from '../admin/ui'
import Alert from '../components/Alert'
import WardSelect from '../components/WardSelect'
import { useSite } from '../site/SiteContext'
import { dateTime, toLocalInput } from '../utils/format'
import { MAX_CONTENT, defaultTicked, fillTemplate, vnInputToIso } from './emergencyForm'

const RESERVOIRS = [['av', 'A Vương'], ['dm', 'Đăk Mi 4'], ['sb', 'Sông Bung 4'], ['st', 'Sông Tranh 2']]
const STEPS = ['Hồ và phường/xã', 'Nội dung', 'Xác nhận và gửi']
const inHours = (h) => toLocalInput(new Date(Date.now() + h * 3600 * 1000).toISOString())

function Stepper({ step }) {
  return (
    <ol className="a-steps" aria-label="Các bước">
      {STEPS.map((t, i) => (
        <li key={t} className={i === step ? 'is-current' : i < step ? 'is-done' : ''} aria-current={i === step ? 'step' : undefined}>
          <span className="a-steps__n">{i + 1}</span>{t}
        </li>
      ))}
    </ol>
  )
}

/** (1) reservoirs and communes → (2) text and validity → (3) confirmation → issue. */
function Wizard({ templates, onIssued }) {
  const site = useSite()
  const { wards: allWards } = useWards()
  const [step, setStep] = useState(0)
  const [codes, setCodes] = useState([])
  const [fetched, setSuggested] = useState([])
  const [tickedRaw, setTicked] = useState([])     // chosen among the suggestions
  const [manual, setManual] = useState([])        // communes added by hand
  const [content, setContent] = useState('')
  const [until, setUntil] = useState(inHours(6))
  const [preview, setPreview] = useState(null)
  const [msg, setMsg] = useState({ type: '', text: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (codes.length === 0) return
    api.get('/admin/emergency/suggest/', { params: { reservoirs: codes.join(',') } }).then((r) => {
      setSuggested(r.data.wards)
      setTicked(defaultTicked(r.data.wards))
    })
  }, [codes])

  const suggested = codes.length ? fetched : []
  const ticked = codes.length ? tickedRaw : []
  const names = RESERVOIRS.filter(([c]) => codes.includes(c)).map(([, n]) => n)
  const toggle = (list, setList, v) => setList(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const added = manual.filter((id) => !suggested.some((w) => w.id === id))
  const picked = [...new Set([...ticked, ...added])]
  const body = () => ({ reservoirs: codes, wards: picked, content, valid_until: vnInputToIso(until) })

  function applyTemplate(id) {
    const t = templates.find((x) => String(x.id) === id)
    if (t) setContent(fillTemplate(t.content, { reservoirs: names, until: dateTime(vnInputToIso(until)) }))
  }
  async function showPreview(e) {
    e.preventDefault()
    setMsg({ type: '', text: '' })
    try {
      const r = await api.post('/admin/emergency/preview/', body())
      setPreview(r.data)
      setStep(2)
    } catch (err) { setMsg({ type: 'error', text: Object.values(parseError(err).fields)[0] || parseError(err).message }) }
  }
  async function issue() {
    setBusy(true)
    try {
      const r = await api.post('/admin/emergency/', body())
      setMsg({ type: 'success', text: `Đã phát cảnh báo khẩn cấp: ${r.data.recipients.web} người nhận trên website, ${r.data.recipients.email_queued} email đang gửi.` })
      setPreview(null); setCodes([]); setManual([]); setContent(''); setUntil(inHours(6)); setStep(0)
      onIssued()
    } catch (err) { setMsg({ type: 'error', text: parseError(err).message }); setPreview(null); setStep(1) }
    setBusy(false)
  }

  return (
    <>
      <Stepper step={step} />
      {msg.text && <Alert type={msg.type}>{msg.text}{msg.type === 'success' && <> <Link to="/admin/alerts">Xem cảnh báo đang hiệu lực</Link></>}</Alert>}
      {site.demo_mode && <Alert type="warning">Đang trình diễn: cảnh báo là mô phỏng, không gửi email.</Alert>}

      {step === 0 && (
        <Section title="1. Hồ và phường/xã">
          <div className="a-chips" role="group" aria-label="Hồ liên quan">
            {RESERVOIRS.map(([c, n]) => (
              <label key={c} className="a-chip"><input type="checkbox" checked={codes.includes(c)} onChange={() => toggle(codes, setCodes, c)} /> Hồ {n}</label>
            ))}
          </div>
          <h3 className="a-h2" style={{ marginTop: 8 }}>Phường/xã nhận ({picked.length}) <Help>Gợi ý theo hồ: hạ du gần và vùng lòng hồ được chọn sẵn; hạ du đồng bằng để admin tự chọn.</Help></h3>
          {codes.length === 0 && added.length === 0 ? <Empty>Chọn hồ để xem gợi ý</Empty> : (
            <ul className="ward-pick">
              {suggested.map((w) => (
                <li key={w.id}>
                  <label className="check">
                    <input type="checkbox" checked={ticked.includes(w.id)} onChange={() => toggle(ticked, setTicked, w.id)} />
                    <span>{w.label} <span className={`zone-tag zone-tag--${w.zone}`}>{w.zone_label}</span>
                      {w.needs_verification && <span className="tag">cần kiểm chứng</span>}</span>
                  </label>
                </li>
              ))}
              {added.map((id) => (
                <li key={id}>
                  <label className="check">
                    <input type="checkbox" checked onChange={() => setManual(manual.filter((x) => x !== id))} />
                    <span>{allWards.find((w) => w.id === id)?.label || id} <span className="zone-tag">thêm tay</span></span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="ward-add">
            <label htmlFor="ward-add" className="small">Thêm phường/xã khác</label>
            <WardSelect id="ward-add" value={null} onChange={(id) => {
              if (suggested.some((w) => w.id === id)) { if (!ticked.includes(id)) setTicked([...ticked, id]) } else if (!manual.includes(id)) setManual([...manual, id])
            }} />
          </div>
          <div className="a-wizard__foot">
            <span />
            <button type="button" className="btn btn--primary" disabled={!codes.length || !picked.length} onClick={() => setStep(1)}>Tiếp tục</button>
          </div>
        </Section>
      )}

      {step === 1 && (
        <form className="a-card form" onSubmit={showPreview} aria-label="2. Nội dung">
          <h2 className="a-h2">2. Nội dung</h2>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="tpl" className="field__label">Mẫu soạn sẵn</label>
              <select id="tpl" defaultValue="" onChange={(e) => { applyTemplate(e.target.value); e.target.value = '' }}>
                <option value="">— Chọn mẫu —</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="until" className="field__label">Hiệu lực đến</label>
              <input id="until" type="datetime-local" value={until} min={inHours(0)} onChange={(e) => setUntil(e.target.value)} required />
            </div>
          </div>
          <div className="field">
            <label htmlFor="content" className="field__label">Nội dung <Help>Ghi rõ việc cần làm và số 112 · 114 · 115.</Help></label>
            <textarea id="content" rows="7" maxLength={MAX_CONTENT} value={content} onChange={(e) => setContent(e.target.value)} required
              aria-describedby="content-count" />
            <p id="content-count" className={`field__hint${content.length > MAX_CONTENT - 50 ? ' is-near' : ''}`}>{content.length}/{MAX_CONTENT} ký tự</p>
          </div>
          <div className="a-wizard__foot">
            <button type="button" className="btn btn--ghost" onClick={() => setStep(0)}>Quay lại</button>
            <button type="submit" className="btn btn--primary" disabled={!content.trim()}>Xem trước và xác nhận</button>
          </div>
        </form>
      )}

      {step === 2 && preview && (
        <section className="a-card emergency-confirm" aria-label="Xác nhận phát cảnh báo khẩn cấp">
          <h2 className="a-h2">3. Xác nhận và gửi</h2>
          {preview.demo_mode && <Alert type="warning">Mô phỏng: không gửi email.</Alert>}
          <div className="a-tiles">
            <div className="a-tile a-tile--sm"><div className="a-tile__label">Người nhận trên website</div><div className="a-tile__num">{preview.recipients.web}</div></div>
            <div className="a-tile a-tile--sm"><div className="a-tile__label">Người nhận email</div><div className="a-tile__num">{preview.demo_mode ? 0 : preview.recipients.email}</div></div>
            <div className="a-tile a-tile--sm"><div className="a-tile__label">Hiệu lực đến</div><div className="a-tile__num" style={{ fontSize: 20 }}>{dateTime(preview.valid_until)}</div></div>
          </div>
          <p className="small"><strong>Hồ:</strong> {preview.reservoirs.join(', ')} · <strong>{preview.wards.length} phường/xã:</strong> {preview.wards.join(', ')}</p>
          <div className="emergency-banner emergency-banner--preview">
            <article className="emergency-banner__item is-mine">
              <p className="emergency-banner__head"><span className="emergency-banner__label">KHẨN CẤP</span>
                <span className="emergency-banner__mine">Khu vực của bạn</span>
                <span className="emergency-banner__where">{preview.reservoirs.map((n) => `Hồ ${n}`).join(', ')}</span></p>
              <p className="emergency-banner__content">{preview.content}</p>
            </article>
          </div>
          <p className="a-sub">Người nhận: người dân đã xác thực email, đang hoạt động, ở các phường/xã đã chọn.</p>
          <div className="a-wizard__foot">
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => { setPreview(null); setStep(1) }}>Quay lại sửa</button>
            <button type="button" className="btn btn--emergency" disabled={busy} onClick={issue}>{busy ? 'Đang phát…' : 'Phát cảnh báo ngay'}</button>
          </div>
        </section>
      )}
    </>
  )
}

function Templates({ templates, onChanged }) {
  const [draft, setDraft] = useState(null)
  const [err, setErr] = useState('')
  async function save() {
    try {
      if (draft.id) await api.patch(`/admin/alert-templates/${draft.id}/`, draft)
      else await api.post('/admin/alert-templates/', draft)
      setDraft(null); setErr(''); onChanged()
    } catch (e) { const p = parseError(e); setErr(Object.values(p.fields)[0] || p.message) }
  }
  async function remove(t) {
    if (!window.confirm(`Xoá mẫu "${t.name}"?`)) return
    await api.delete(`/admin/alert-templates/${t.id}/`); onChanged()
  }
  return (
    <>
      <div className="row">
        <Help>Dùng {'{ho}'} cho tên hồ và {'{gio}'} cho giờ hết hiệu lực; được điền khi chọn mẫu. Mọi thay đổi được ghi nhật ký.</Help>
        {!draft && <button type="button" className="btn btn--secondary btn--sm" onClick={() => setDraft({ name: '', content: '', display_order: templates.length + 1 })}>Thêm mẫu</button>}
      </div>
      {draft && (
        <div className="form tpl-edit">
          <input type="text" aria-label="Tên mẫu" placeholder="Tên mẫu" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <textarea rows="7" aria-label="Nội dung mẫu" maxLength={MAX_CONTENT} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
          <p className="field__hint">{draft.content.length}/{MAX_CONTENT} ký tự</p>
          {err && <p className="field__error">{err}</p>}
          <div className="row">
            <button type="button" className="btn btn--primary btn--sm" onClick={save}>Lưu mẫu</button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setDraft(null); setErr('') }}>Huỷ</button>
          </div>
        </div>
      )}
      <ul className="plain-list tpl-list">
        {templates.map((t) => (
          <li key={t.id}>
            <details>
              <summary><strong>{t.name}</strong></summary>
              <p className="a-pre small">{t.content}</p>
              <div className="row" style={{ marginTop: 8 }}>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setDraft(t)}>Sửa</button>
                <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => remove(t)}>Xoá</button>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </>
  )
}

/** CN11: issue an emergency alert in 3 steps; templates in a side panel. */
export default function AdminEmergencyPage() {
  const [templates, setTemplates] = useState([])
  const [showTpl, setShowTpl] = useState(false)
  const [activeCount, setActiveCount] = useState(null)
  const loadTemplates = () => api.get('/admin/alert-templates/').then((r) => setTemplates(r.data)).catch(() => {})
  const loadActive = () => api.get('/admin/emergency/').then((r) => setActiveCount(r.data.filter((a) => a.active).length)).catch(() => {})
  useEffect(() => { loadTemplates(); loadActive() }, [])

  return (
    <>
      <PageHead title="Phát cảnh báo khẩn cấp" sub="Website, email và biểu ngữ đỏ cho các phường/xã chọn">
        {activeCount > 0 && <Link to="/admin/alerts" className="a-link"><Badge tone="sos">{activeCount} đang hiệu lực</Badge></Link>}
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowTpl(true)}>Mẫu nội dung</button>
      </PageHead>
      <Wizard templates={templates} onIssued={loadActive} />
      {showTpl && (
        <Drawer label="Mẫu nội dung" title="Mẫu nội dung" onClose={() => setShowTpl(false)}>
          <Templates templates={templates} onChanged={loadTemplates} />
        </Drawer>
      )}
    </>
  )
}
