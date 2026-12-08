import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, parseError } from '../api/client'
import { usePolling, useViewMode } from '../api/reservoirs'
import { useAuth } from '../auth/AuthContext'
import { homePathFor } from '../auth/roles'
import Alert from '../components/Alert'
import Field from '../components/Field'
import PasswordInput from '../components/PasswordInput'
import { fmt } from '../dam/crossSection'
import { LEVEL_KEY } from '../theme/themes'
import { dateTime } from '../utils/format'
import './LoginPage.css'

const LEVEL_TEXT = { normal: 'Bình thường', watch: 'Theo dõi', warning: 'Cảnh báo' }

/** The four reservoirs as they stand now: what an account follows, shown beside the form. */
function ReservoirLedger() {
  const { params, query } = useViewMode()
  const { data, error } = usePolling('/reservoirs/', params, (d) => d?.refresh_minutes)
  const rs = data?.reservoirs || []
  const latest = rs.map((r) => r.data_time).filter(Boolean).sort().at(-1)
  const allStale = rs.length > 0 && rs.every((r) => r.stale)
  return (
    <section className="signin__ledger" aria-labelledby="auth-live-title">
      <div className="signin__ledger-head">
        <h2 id="auth-live-title">Bốn hồ</h2>
        <p className="signin__ledger-time">{latest ? dateTime(latest) : '—'}{allStale ? ', số liệu cũ' : ''}</p>
      </div>
      {rs.length === 0 ? (
        error ? (
          <p className="signin__ledger-error" role="status">{error}</p>
        ) : (
          <div className="signin__skeleton" role="status">
            <span className="sr-only">Đang tải số liệu…</span>
            {[0, 1, 2, 3].map((i) => <span key={i} className="signin__skeleton-row" aria-hidden="true" />)}
          </div>
        )
      ) : (
        <table className="signin__table" aria-label="Mực nước và mức cảnh báo của bốn hồ">
          <tbody>
            {rs.map((r) => {
              const level = r.forecast_available ? r.alert_level : null
              return (
                <tr key={r.code}>
                  <th scope="row" className="signin__dam-name">{r.name}</th>
                  <td className="signin__num signin__figure">{fmt(r.water_level)} m</td>
                  <td className="signin__level">
                    <span className="signin__tags">
                      <span className={`signin__tag signin__tag--${LEVEL_KEY[level] || 'none'}`}>
                        {level ? LEVEL_TEXT[level] : 'Chưa có dự báo'}
                      </span>
                      {r.stale && !allStale && <span className="signin__tag signin__tag--stale">Số liệu cũ</span>}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <p className="signin__ledger-foot">
        <Link className="signin__link" to={`/${query}`}>Xem bản đồ và dự báo</Link>
      </p>
    </section>
  )
}

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(location.state?.notice || '')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [resent, setResent] = useState('')

  async function onSubmit(e) {
    e.preventDefault()
    const errs = {
      identifier: identifier.trim() ? '' : 'Vui lòng nhập số điện thoại hoặc email.',
      password: password ? '' : 'Vui lòng nhập mật khẩu.',
    }
    setErrors(errs)
    if (errs.identifier || errs.password) return
    setBusy(true); setError(null); setMessage(''); setResent('')
    try {
      const user = await login(identifier.trim(), password)
      const from = location.state?.from
      // Return to the protected page the user came from, if any; otherwise the role's home.
      navigate(from && from !== '/login' ? from : homePathFor(user.role), { replace: true })
    } catch (err) {
      setError(parseError(err))
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    setResent('')
    try {
      const res = await api.post('/auth/resend-verification/', { identifier: identifier.trim() }, { skipAuth: true })
      setResent(res.data.detail)
    } catch (err) {
      setResent(parseError(err).message)
    }
  }

  return (
    <div className="signin">
      <section className="signin__main" aria-labelledby="auth-title">
        <h1 id="auth-title">Đăng nhập</h1>
        <Alert type="success">{message}</Alert>
        {error && (
          <Alert type="error">
            {error.message}
            {error.code === 'email_not_verified' && (
              <div className="alert__actions">
                <button type="button" className="btn btn--secondary btn--sm" onClick={resend}>Gửi lại email xác thực</button>
              </div>
            )}
          </Alert>
        )}
        <Alert type="info">{resent}</Alert>
        <form onSubmit={onSubmit} noValidate className="form signin__form">
          <Field id="identifier" label="Số điện thoại hoặc email" required error={errors.identifier || error?.fields?.identifier}>
            <input id="identifier" value={identifier} onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username" inputMode="email" aria-invalid={Boolean(errors.identifier) || undefined} />
          </Field>
          <Field id="password" label="Mật khẩu" required error={errors.password || error?.fields?.password}>
            <PasswordInput id="password" value={password} onChange={(e) => setPassword(e.target.value)}
              invalid={Boolean(errors.password)} />
          </Field>
          <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
            {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
          </button>
        </form>
        <p className="signin__links">
          <Link className="signin__link" to="/forgot-password">Quên mật khẩu?</Link>
          <Link className="signin__link" to="/register">Tạo tài khoản</Link>
        </p>
        <Link to="/sos" className="signin__sos">
          <span className="signin__sos-mark" aria-hidden="true">SOS</span>
          <span className="signin__sos-text">
            <strong>Cần cứu hộ? Gửi SOS</strong>
            <span>Không cần đăng nhập</span>
          </span>
        </Link>
      </section>
      <ReservoirLedger />
    </div>
  )
}
