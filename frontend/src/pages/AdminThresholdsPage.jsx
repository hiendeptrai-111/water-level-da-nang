import { useCallback, useEffect, useState } from 'react'
import { api, parseError } from '../api/client'
import { personName } from '../admin/adminFormat'
import { Badge, Drawer, Empty, Help, KV, PageHead, RowOpen, Section, rowProps } from '../admin/ui'
import Alert from '../components/Alert'
import Field from '../components/Field'
import Spinner from '../components/Spinner'
import { dateTime, num } from '../utils/format'

const RESERVOIRS = [['av', 'A Vương'], ['dm', 'Đăk Mi 4'], ['sb', 'Sông Bung 4'], ['st', 'Sông Tranh 2']]
const KINDS = [['max_before_flood', 'Cao nhất trước lũ'], ['min_flood_reception', 'Đón lũ thấp nhất']]

function periodLabel(start, end) {
  const f = (md) => `${md.slice(3)}/${Number(md.slice(0, 2))}`
  return `${f(start)} – ${f(end)}`
}
const value = (t) => (!t ? '—' : t.value_low === t.value_high ? num(t.value_low) : `${num(t.value_low)} – ${num(t.value_high)}`)

/** One threshold of the open row, editable (values and legal document). */
function ThresholdEdit({ t, label, onSaved }) {
  const [form, setForm] = useState({ value_low: t.value_low, value_high: t.value_high, document: t.document })
  const [error, setError] = useState('')
  const [ok, setOk] = useState(false)
  async function save(e) {
    e.preventDefault()
    try {
      await api.patch(`/admin/thresholds/${t.id}/`, form)
      setError(''); setOk(true); onSaved()
    } catch (err) {
      const p = parseError(err); setError(p.message || Object.values(p.fields).join(' ')); setOk(false)
    }
  }
  return (
    <form className="form" onSubmit={save}>
      <h3>{label} (m)</h3>
      <div className="grid-2">
        <Field id={`lo-${t.id}`} label="Thấp"><input id={`lo-${t.id}`} type="number" step="0.01" value={form.value_low} onChange={(e) => setForm({ ...form, value_low: e.target.value })} /></Field>
        <Field id={`hi-${t.id}`} label="Cao"><input id={`hi-${t.id}`} type="number" step="0.01" value={form.value_high} onChange={(e) => setForm({ ...form, value_high: e.target.value })} /></Field>
      </div>
      <Field id={`doc-${t.id}`} label="Văn bản"><input id={`doc-${t.id}`} value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} /></Field>
      {error && <p className="field__error">{error}</p>}
      <div className="row">
        <button className="btn btn--primary btn--sm" type="submit">Lưu</button>
        {ok && <span className="small" role="status">Đã lưu</span>}
      </div>
    </form>
  )
}

/** Regulatory thresholds, one row per reservoir and period, the two kinds as columns. */
function Thresholds() {
  const [rows, setRows] = useState(null)
  const [open, setOpen] = useState(null)
  const load = useCallback(() => api.get('/admin/thresholds/').then((r) => setRows(r.data)), [])
  useEffect(() => { load() }, [load])
  const groups = []
  for (const t of rows || []) {
    const key = `${t.reservoir_name}|${t.start_day}|${t.end_day}`
    let g = groups.find((x) => x.key === key)
    if (!g) { g = { key, reservoir: t.reservoir_name, period: periodLabel(t.start_day, t.end_day), items: {} }; groups.push(g) }
    g.items[t.kind] = t
  }
  const sel = groups.find((g) => g.key === open)
  return (
    <Section title={<>Ngưỡng quy định <Help>Theo Quyết định 1865/QĐ-TTg. Là ngưỡng phục vụ vận hành và đón lũ, không phải ngưỡng mất an toàn của đập. Mọi thay đổi được ghi nhật ký.</Help></>}>
      {!rows ? <Spinner /> : (
        <div className="a-table-wrap">
          <table className="a-table">
            <thead><tr><th>Hồ</th><th>Thời kỳ</th>{KINDS.map(([k, l]) => <th key={k} className="a-num">{l}</th>)}</tr></thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key} {...rowProps(open === g.key, () => setOpen(g.key))}>
                  <td><RowOpen onOpen={() => setOpen(g.key)} label={`Sửa ngưỡng ${g.reservoir} ${g.period}`}>{g.reservoir}</RowOpen></td>
                  <td>{g.period}</td>
                  {KINDS.map(([k]) => <td key={k} className="a-num">{value(g.items[k])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sel && (
        <Drawer label={`Ngưỡng ${sel.reservoir}`} title={<>{sel.reservoir} · {sel.period}</>} onClose={() => setOpen(null)}>
          {KINDS.filter(([k]) => sel.items[k]).map(([k, l]) => <ThresholdEdit key={sel.items[k].id} t={sel.items[k]} label={l} onSaved={load} />)}
        </Drawer>
      )}
    </Section>
  )
}

const EMPTY = { reservoir: 'av', requirement: 'not_exceed', target_level: '', starts_at: '', deadline: '', document: '' }

function DirectiveForm({ onCreated }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  async function submit(e) {
    e.preventDefault()
    const payload = { ...form, starts_at: form.starts_at || null, deadline: form.deadline || null }
    try {
      await api.post('/admin/directives/', payload)
      setForm(EMPTY); setErrors({}); setError(''); onCreated()
    } catch (err) {
      const p = parseError(err); setErrors(p.fields); setError(p.message)
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      <Alert type="error">{error}</Alert>
      <Field id="d-reservoir" label="Hồ" required error={errors.reservoir}>
        <select id="d-reservoir" value={form.reservoir} onChange={set('reservoir')}>{RESERVOIRS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
      </Field>
      <div className="grid-2">
        <Field id="d-requirement" label="Yêu cầu" required error={errors.requirement}>
          <select id="d-requirement" value={form.requirement} onChange={set('requirement')}>
            <option value="not_exceed">Không vượt</option>
            <option value="lower_to">Hạ về</option>
          </select>
        </Field>
        <Field id="d-target" label="Mục tiêu (m)" required error={errors.target_level}>
          <input id="d-target" type="number" step="0.01" required value={form.target_level} onChange={set('target_level')} />
        </Field>
        <Field id="d-start" label="Bắt đầu" error={errors.starts_at}>
          <input id="d-start" type="datetime-local" value={form.starts_at} onChange={set('starts_at')} />
        </Field>
        <Field id="d-deadline" label="Hạn hoàn thành" error={errors.deadline}>
          <input id="d-deadline" type="datetime-local" value={form.deadline} onChange={set('deadline')} />
        </Field>
      </div>
      <Field id="d-document" label="Văn bản" required error={errors.document} hint="Số, ngày, cơ quan ban hành">
        <input id="d-document" required value={form.document} onChange={set('document')} />
      </Field>
      <div><button className="btn btn--primary" type="submit">Thêm chỉ đạo</button></div>
    </form>
  )
}

/** City directives: never deleted, only marked as no longer in force (history kept). */
function Directives({ adding, onCloseAdd }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)
  const load = useCallback(() => api.get('/admin/directives/').then((r) => setRows(r.data)), [])
  useEffect(() => { load() }, [load])
  async function deactivate(d) {
    if (!window.confirm(`Đánh dấu hết hiệu lực chỉ đạo "${d.document}" cho hồ ${d.reservoir_name}? Chỉ đạo vẫn được lưu trong lịch sử.`)) return
    try { await api.post(`/admin/directives/${d.id}/deactivate/`); load() } catch (e) { setError(parseError(e).message) }
  }
  const sel = rows?.find((d) => d.id === open)
  return (
    <Section title={<>Chỉ đạo điều hành <Help>Chỉ đạo không bị xoá; khi hết hiệu lực chỉ đánh dấu, để giữ lịch sử điều hành.</Help></>}>
      <Alert type="error">{error}</Alert>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>Chưa có chỉ đạo</Empty> : (
        <div className="a-table-wrap">
          <table className="a-table">
            <thead><tr><th>Hồ</th><th>Yêu cầu</th><th className="a-num">Mục tiêu</th><th>Hạn</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} {...rowProps(open === d.id, () => setOpen(d.id), !d.is_active)}>
                  <td><RowOpen onOpen={() => setOpen(d.id)} label={`Chi tiết chỉ đạo ${d.reservoir_name} ${d.document}`}>{d.reservoir_name}</RowOpen></td>
                  <td>{d.requirement_label}</td>
                  <td className="a-num">{num(d.target_level)} m</td>
                  <td className="a-time">{dateTime(d.deadline)}</td>
                  <td>{d.is_active ? <Badge tone="ok">Hiệu lực</Badge> : <Badge>Hết hiệu lực</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sel && (
        <Drawer label="Chi tiết chỉ đạo" title={<>{sel.reservoir_name} {sel.is_active ? <Badge tone="ok">Hiệu lực</Badge> : <Badge>Hết hiệu lực</Badge>}</>} onClose={() => setOpen(null)}>
          <KV rows={[
            ['Yêu cầu', `${sel.requirement_label} ${num(sel.target_level)} m`],
            ['Văn bản', sel.document],
            ['Bắt đầu', dateTime(sel.starts_at)],
            ['Hạn', dateTime(sel.deadline)],
            ['Người nhập', sel.entered_by ? personName(sel.entered_by) : 'Dữ liệu mẫu'],
            ['Hết hiệu lực lúc', sel.deactivated_at && dateTime(sel.deactivated_at)],
          ]} />
          {sel.is_active && <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => deactivate(sel)}>Đánh dấu hết hiệu lực</button>}
        </Drawer>
      )}
      {adding && (
        <Drawer label="Thêm chỉ đạo" title="Thêm chỉ đạo" onClose={onCloseAdd}>
          <DirectiveForm onCreated={() => { load(); onCloseAdd() }} />
        </Drawer>
      )}
    </Section>
  )
}

/** CN24: regulatory thresholds and city directives, two separate tables that never overwrite each other. */
export default function AdminThresholdsPage() {
  const [adding, setAdding] = useState(false)
  return (
    <>
      <PageHead title="Hồ chứa và ngưỡng" sub="Ngưỡng quy định và chỉ đạo của thành phố là hai bảng riêng">
        <button type="button" className="btn btn--primary btn--sm" onClick={() => setAdding(true)}>Thêm chỉ đạo</button>
      </PageHead>
      <Thresholds />
      <Directives adding={adding} onCloseAdd={() => setAdding(false)} />
    </>
  )
}
