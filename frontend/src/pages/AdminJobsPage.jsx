import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, parseError } from '../api/client'
import { usePolling } from '../api/reservoirs'
import { useSummary } from '../admin/SummaryContext'
import RunUpdateButton from '../admin/RunUpdateButton'
import { Badge, Drawer, Empty, Help, KV, PageHead, RowOpen, Section, Tabs, rowProps } from '../admin/ui'
import Alert from '../components/Alert'
import Spinner from '../components/Spinner'
import { useSite } from '../site/SiteContext'
import { dateTime, toLocalInput } from '../utils/format'

function everyText(m) {
  if (m >= 1440) return `${m / 1440} ngày/lần`
  if (m >= 60) return `${m / 60} giờ/lần`
  return `${m} phút/lần`
}

function jobBadge(j) {
  if (j.running) return <Badge tone="info">Đang chạy</Badge>
  if (j.overdue) return <Badge tone="warn">Quá hạn</Badge>
  if (j.last_success === false) return <Badge tone="bad">Lỗi</Badge>
  if (j.last_success) return <Badge tone="ok">Ổn</Badge>
  return <Badge>Chưa chạy</Badge>
}
const detailsText = (d) => Object.entries(d || {}).filter(([k]) => !['manual_by', 'run_id', 'failed_steps'].includes(k))
  .map(([k, v]) => `${k}: ${v}`).join(' · ')

function Jobs() {
  const { data, error } = usePolling('/admin/jobs/', {}, 0.5, { skipAuth: false })
  const [open, setOpen] = useState(null)
  const jobs = data?.jobs || []
  const j = jobs.find((x) => x.name === open)
  return (
    <>
      <Alert type="error">{error && !data ? error : ''}</Alert>
      {!data ? <Spinner /> : (
        <Section title={<>Các việc <Help>Chạy bởi lệnh <code>python manage.py run_scheduler</code> (xem README). Quá hạn: một việc không chạy quá 2 chu kỳ.</Help></>}
          action={<span className="a-sub">Email chờ gửi: <span className="a-num">{data.email_pending}</span></span>}>
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Việc</th><th className="a-hide-sm">Chu kỳ</th><th>Lần gần nhất</th><th>Trạng thái</th></tr></thead>
              <tbody>
                {jobs.map((x) => (
                  <tr key={x.name} {...rowProps(open === x.name, () => setOpen(x.name))}>
                    <td><RowOpen onOpen={() => setOpen(x.name)}>{x.label}</RowOpen></td>
                    <td className="a-hide-sm">{everyText(x.every_minutes)}</td>
                    <td className="a-time">{x.last_started_at ? dateTime(x.last_started_at) : '—'}</td>
                    <td>{jobBadge(x)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {j && (
        <Drawer label={`Chi tiết việc ${j.label}`} title={<>{j.label} {jobBadge(j)}</>} onClose={() => setOpen(null)}>
          <KV rows={[
            ['Mã', <code key="c">{j.name}</code>],
            ['Chu kỳ', everyText(j.every_minutes)],
            ['Bắt đầu', dateTime(j.last_started_at)],
            ['Kết thúc', j.last_finished_at && dateTime(j.last_finished_at)],
            ['Thành công gần nhất', dateTime(j.last_success_at)],
            ['Chạy thủ công', j.details?.manual_by],
            ['Kết quả', detailsText(j.details)],
          ]} />
          {j.last_error && <><h3>Lỗi</h3><p className="a-pre">{j.last_error}</p></>}
          {j.name === 'update_forecasts' && <p className="a-sub">Nút "Cập nhật ngay" khoá {data.cooldown_minutes} phút sau mỗi lần bấm.</p>}
        </Drawer>
      )}
    </>
  )
}

function stepBadge(s) {
  if (s.error_is_latest) return <Badge tone="bad">Lỗi</Badge>
  if (s.last_success_at) return <Badge tone="ok">Ổn</Badge>
  return <Badge>Chưa có</Badge>
}

function DataSteps() {
  const { data, error } = usePolling('/admin/data-status/', {}, 5, { skipAuth: false })
  const [open, setOpen] = useState(null)
  if (!data) return error ? <Alert type="error">{error}</Alert> : <Spinner />
  const step = data.steps.find((s) => s.step === open)
  const res = data.reservoirs.find((r) => `r-${r.code}` === open)
  return (
    <>
      <Section title="Các bước cập nhật mỗi giờ">
        <div className="a-table-wrap">
          <table className="a-table">
            <thead><tr><th>Bước</th><th>Thành công gần nhất</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {data.steps.map((s) => (
                <tr key={s.step} {...rowProps(open === s.step, () => setOpen(s.step))}>
                  <td><RowOpen onOpen={() => setOpen(s.step)}>{s.label}</RowOpen></td>
                  <td className="a-time">{s.last_success_at ? dateTime(s.last_success_at) : '—'}</td>
                  <td>{stepBadge(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Số liệu 7 ngày qua">
        <div className="a-table-wrap">
          <table className="a-table">
            <thead><tr><th>Hồ</th><th>Mới nhất</th><th className="a-num">Giờ thiếu</th><th className="a-num">Nghi ngờ</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {data.reservoirs.map((r) => (
                <tr key={r.code} {...rowProps(open === `r-${r.code}`, () => setOpen(`r-${r.code}`))}>
                  <td><RowOpen onOpen={() => setOpen(`r-${r.code}`)}>{r.name}</RowOpen></td>
                  <td className="a-time">{dateTime(r.latest_data_time)}</td>
                  <td className="a-num">{r.missing_hours_week}/{r.hours_in_week}</td>
                  <td className="a-num">{r.suspicious_hours_week.length}</td>
                  <td>{r.stale ? <Badge tone="warn">Chưa cập nhật</Badge> : <Badge tone="ok">Mới</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      {step && (
        <Drawer label={`Chi tiết bước ${step.label}`} title={<>{step.label} {stepBadge(step)}</>} onClose={() => setOpen(null)}>
          <KV rows={[
            ['Thành công gần nhất', dateTime(step.last_success_at)],
            ['Ghi chú', step.last_note],
            ['Lỗi gần nhất', step.last_error_at && `${dateTime(step.last_error_at)}${step.last_error_reservoir ? ` · ${step.last_error_reservoir}` : ''}`],
          ]} />
          {step.last_error && <><h3>Nội dung lỗi</h3><p className="a-pre">{step.last_error}</p>
            {!step.error_is_latest && <p className="a-sub">Đã chạy lại thành công sau đó.</p>}</>}
        </Drawer>
      )}
      {res && (
        <Drawer label={`Số liệu hồ ${res.name}`} title={res.name} onClose={() => setOpen(null)}>
          <KV rows={[
            ['Số liệu mới nhất', dateTime(res.latest_data_time)],
            ['Mưa mới nhất', `${dateTime(res.latest_rain_time)} (${res.latest_rain_source === 'historical' ? 'Historical' : 'Forecast'})`],
            ['Dự báo gần nhất', dateTime(res.latest_forecast_at)],
            ['Giờ thiếu mực nước', `${res.missing_hours_week} / ${res.hours_in_week}`],
          ]} />
          <h3>Giờ nghi ngờ ({res.suspicious_hours_week.length})</h3>
          {res.suspicious_hours_week.length === 0 ? <Empty>Không có giờ nghi ngờ</Empty> : (
            <ul className="plain-list small">
              {res.suspicious_hours_week.map((s) => <li key={s.time} className="a-num">{dateTime(s.time)}: {s.water_level ?? '—'} m</li>)}
            </ul>
          )}
        </Drawer>
      )}
    </>
  )
}

function Model() {
  const { data } = usePolling('/admin/data-status/', {}, 5, { skipAuth: false })
  const { data: config } = usePolling('/admin/config/', {}, 0, { skipAuth: false })
  if (!data) return <Spinner />
  const m = data.model
  return (
    <div className="a-cols">
      <Section title="Mô hình dự báo">
        <KV rows={[
          ['Phiên bản', m.version],
          ['Huấn luyện', m.trained_at],
          ['Dữ liệu', `${m.training_from} → ${m.training_to}`],
          ['Thư viện', `scikit-learn ${m.library_versions['scikit-learn']}, xgboost ${m.library_versions.xgboost}`],
          ['Mô phỏng', data.simulation.available && `${dateTime(data.simulation.from)} → ${dateTime(data.simulation.to)}`],
        ]} />
      </Section>
      <Section title={<>Tham số hệ thống <Help>Chỉ xem. Tham số gắn với mô hình đã huấn luyện không đổi được.</Help></>}>
        {!config ? <Spinner /> : (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Tham số</th><th className="a-num">Giá trị</th></tr></thead>
              <tbody>
                {config.map((c) => (
                  <tr key={c.key}>
                    <td><code className="small">{c.key}</code> <Help label={`Giải thích ${c.key}`}>{c.description}</Help></td>
                    <td className="a-num">{c.value} {c.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  )
}

/** Demo mode: the whole site shows the replayed October 2025 data (no e-mail is sent). */
function DemoMode() {
  const site = useSite()
  const [at, setAt] = useState('')
  const [msg, setMsg] = useState('')
  async function save(enabled) {
    if (enabled && !window.confirm('Bật chế độ trình diễn? Toàn bộ site sẽ hiện dữ liệu mô phỏng tháng 10/2025 cho mọi người xem.')) return
    try {
      await api.post('/admin/demo-mode/', { enabled, ...(at ? { at: `${at}:00+07:00` } : {}) })
      setMsg(enabled ? 'Đã bật chế độ trình diễn.' : 'Đã tắt chế độ trình diễn.')
      site.reload()
    } catch (e) { setMsg(parseError(e).message) }
  }
  const sim = site.simulation || {}
  return (
    <Section title={<>Chế độ trình diễn <Help>Mọi trang hiện dữ liệu mô phỏng kèm biểu ngữ và thanh trượt giờ. Không gửi email; SOS và báo ngập lúc này được đánh dấu demo, không tính vào số liệu thật.</Help></>}
      action={site.demo_mode ? <Badge tone="warn">Đang bật</Badge> : <Badge>Đang tắt</Badge>}>
      <KV rows={[
        ['Dữ liệu', sim.available ? `${dateTime(sim.from)} → ${dateTime(sim.to)}` : 'Chưa có'],
        ['Giờ mặc định', site.demo_mode && dateTime(site.demo_at)],
      ]} />
      <div className="a-filters">
        <label className="small" htmlFor="demo-at">Giờ bắt đầu</label>
        <input id="demo-at" type="datetime-local" step="3600" min={toLocalInput(sim.from)} max={toLocalInput(sim.to)} value={at} onChange={(e) => setAt(e.target.value)} />
        <Help>Bỏ trống: giờ có nhiều hồ báo động nhất.</Help>
        {site.demo_mode
          ? <><button type="button" className="btn btn--secondary btn--sm" onClick={() => save(true)} disabled={!at}>Đổi giờ</button>
            <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => save(false)}>Tắt trình diễn</button></>
          : <button type="button" className="btn btn--primary btn--sm" onClick={() => save(true)} disabled={!sim.available}>Bật trình diễn</button>}
      </div>
      {msg && <p className="small" role="status">{msg}</p>}
      {sim.available && <Link to="/?simulation=1" className="a-link">Xem trang người dân với dữ liệu mô phỏng</Link>}
    </Section>
  )
}

const TABS = [['jobs', 'Việc'], ['data', 'Cập nhật dữ liệu'], ['model', 'Mô hình, tham số'], ['demo', 'Trình diễn']]

/** Periodic jobs, hourly update steps, model and parameters, demo mode (moved from /admin). */
export default function AdminJobsPage() {
  const [search, setSearch] = useSearchParams()
  const tab = TABS.some(([k]) => k === search.get('tab')) ? search.get('tab') : 'jobs'
  const { data: s, reload } = useSummary()
  const overdue = s?.jobs_overdue || 0
  return (
    <>
      <PageHead title="Việc định kỳ" sub={s && (overdue ? `${overdue} việc quá hạn` : 'Tất cả đúng hạn')}>
        <RunUpdateButton onDone={reload} />
      </PageHead>
      <Tabs label="Phần" tabs={TABS.map(([k, t]) => [k, t, k === 'jobs' ? overdue : 0])} value={tab}
        onChange={(k) => setSearch(k === 'jobs' ? {} : { tab: k }, { replace: true })} />
      {tab === 'jobs' && <Jobs />}
      {tab === 'data' && <DataSteps />}
      {tab === 'model' && <Model />}
      {tab === 'demo' && <DemoMode />}
    </>
  )
}
