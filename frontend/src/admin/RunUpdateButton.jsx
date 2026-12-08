import { useState } from 'react'
import { api, parseError } from '../api/client'
import { usePolling } from '../api/reservoirs'
import Icon from './Icon'

/** "Cập nhật ngay": runs update_forecasts now (409 while running, 429 within the cool-down). */
export default function RunUpdateButton({ onDone }) {
  const { data, reload } = usePolling('/admin/jobs/', {}, 0.5, { skipAuth: false })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState({ tone: '', text: '' })
  const running = data?.jobs?.find((j) => j.name === 'update_forecasts')?.running

  async function run() {
    setBusy(true)
    setMsg({ tone: 'info', text: 'Đang cập nhật…' })
    try {
      const r = await api.post('/admin/jobs/update_forecasts/run/')
      if (r.status === 202) setMsg({ tone: 'info', text: 'Đã bắt đầu, mất 1–3 phút' })
      else setMsg(r.data.success ? { tone: 'ok', text: 'Đã cập nhật' } : { tone: 'bad', text: `Lỗi: ${r.data.error}` })
    } catch (e) { setMsg({ tone: 'bad', text: parseError(e).message }) }
    setBusy(false)
    reload()
    onDone?.()
  }
  return (
    <span className="a-run">
      {msg.text && <span className={`a-run__msg a-run__msg--${msg.tone}`} role="status">{msg.text}</span>}
      <button type="button" className="btn btn--ghost btn--sm" disabled={busy || running} onClick={run}>
        <Icon name="refresh" size={16} strokeWidth={2} />{busy || running ? 'Đang cập nhật…' : 'Cập nhật ngay'}
      </button>
    </span>
  )
}
