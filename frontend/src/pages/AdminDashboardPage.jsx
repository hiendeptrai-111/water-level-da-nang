import { Link } from 'react-router-dom'
import { usePolling } from '../api/reservoirs'
import { ago, clock, waitText } from '../admin/adminFormat'
import Icon from '../admin/Icon'
import RunUpdateButton from '../admin/RunUpdateButton'
import { useSummary } from '../admin/SummaryContext'
import { Badge, Empty, PageHead, Section } from '../admin/ui'
import Alert from '../components/Alert'
import Spinner from '../components/Spinner'
import { LEVEL_KEY } from '../theme/themes'
import { dateTime, num, signed } from '../utils/format'

const DOT = { binh_thuong: 'ok', theo_doi: 'warn', canh_bao: 'bad' }

/** One "Cần xử lý ngay" tile: big number, one line, one button. Dimmed at 0. */
function Tile({ label, count, sub, to, btn, tone, alarm }) {
  const zero = count === 0
  return (
    <div className={`a-tile${zero ? ' is-zero' : ''}${alarm && !zero ? ' a-tile--alarm' : ''}`}>
      <div className="a-tile__label"><span className={`a-tile__dot${zero ? '' : ` a-tile__dot--${tone}`}`} />{label}</div>
      <div className="a-tile__num">{count ?? '—'}</div>
      <div className="a-tile__sub">{sub}</div>
      <Link to={to} className={`btn btn--sm ${zero || tone === 'info' ? 'btn--ghost' : 'btn--primary'}`}>{btn}</Link>
    </div>
  )
}

function ActionTiles({ s }) {
  const al = s.alerts_active
  return (
    <section aria-label="Cần xử lý ngay" className="a-card--bare">
      <h2 className="a-h2">Cần xử lý ngay</h2>
      <div className="a-tiles" style={{ marginTop: 10 }}>
        <Tile label="SOS chờ tiếp nhận" count={s.sos_pending.count} tone="warn" to="/admin/sos" btn="Điều phối"
          sub={s.sos_pending.count ? `Lâu nhất ${waitText(s.sos_pending.longest_wait_minutes)}` : 'Không có SOS chờ'} />
        <Tile label={`SOS quá ${s.sos_overdue.minutes} phút`} count={s.sos_overdue.count} tone="bad" alarm to="/admin/sos" btn="Xem ngay"
          sub={s.sos_overdue.count ? 'Đã mở cho đội tự nhận' : 'Không có'} />
        <Tile label="Điểm ngập chờ duyệt" count={s.flood_pending.count} tone="warn" to="/admin/flood-points" btn="Duyệt"
          sub={s.flood_pending.count ? `Mới nhất ${ago(s.flood_pending.latest_at)}` : 'Không có báo mới'} />
        <Tile label="Cảnh báo đang hiệu lực" count={al.count} tone="info"
          to={al.count ? '/admin/alerts' : '/admin/emergency'} btn={al.count ? 'Xem cảnh báo' : 'Phát khẩn cấp'}
          sub={al.count ? (al.emergency ? `${al.emergency} khẩn cấp` : 'Không có khẩn cấp') : 'Không có'} />
      </div>
      {s.demo && (
        <p className="a-demo-note" style={{ marginTop: 8 }}>
          <Badge tone="warn">Mô phỏng</Badge> tính riêng: {s.demo.sos_pending + s.demo.sos_overdue} SOS, {s.demo.flood_pending} điểm ngập, {s.demo.alerts_active} cảnh báo
        </p>
      )}
    </section>
  )
}

function Reservoirs() {
  const { data, error } = usePolling('/reservoirs/', {}, (d) => d?.refresh_minutes || 10)
  return (
    <Section title={<>4 hồ chứa{data?.simulation && <Badge tone="warn">Mô phỏng</Badge>}</>} className="a-col--wide"
      action={<Link to="/" className="a-link">Xem bản đồ</Link>}>
      {!data ? (error ? <Alert type="error">{error}</Alert> : <Spinner />) : (
        <ul className="a-list">
          {data.reservoirs.map((r) => {
            const key = r.forecast_available ? LEVEL_KEY[r.alert_level] : null
            return (
              <li key={r.code}>
                <Link to={`/reservoirs/${r.code}`} className="a-list__link">
                  <span className={`a-list__dot a-list__dot--${DOT[key] || 'muted'}`} />
                  <span className="a-list__main">
                    <span className="a-list__name">{r.name}</span>
                    <span className="a-sub">{r.stale ? `Số liệu lúc ${dateTime(r.data_time)}` : (r.alert_level_label || 'Chưa có dự báo')}</span>
                  </span>
                  {(r.spillway_flow || 0) > 0 && <span className="a-spill">Xả tràn</span>}
                  <span className="a-list__nums">
                    <strong>{num(r.water_level)} m</strong>
                    <span className="a-sub">{signed(r.distance_to_normal_m)} m so với MNDBT</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

function Health({ rows }) {
  return (
    <Section title="Tình trạng hệ thống" action={<Link to="/admin/jobs" className="a-link">Chi tiết</Link>}>
      <ul className="a-list">
        {rows.map((h) => (
          <li key={h.key}>
            <span className={`a-health a-health--${h.ok ? 'ok' : 'warn'}`} aria-hidden="true">
              <Icon name={h.ok ? 'check' : 'alert'} size={14} strokeWidth={3} />
            </span>
            <span className="a-list__main">{h.label}</span>
            <span className={`a-health__status${h.ok ? '' : ' a-health__status--warn'}`}>
              {h.ok ? clock(h.last_at) : h.failed ? 'Lỗi' : 'Quá hạn'}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Activity({ items }) {
  return (
    <Section title="Hoạt động gần đây" action={<Link to="/admin/logs" className="a-link">Xem nhật ký</Link>}>
      {items.length === 0 ? <Empty>Chưa có hoạt động</Empty> : (
        <ul className="a-list">
          {items.map((f, i) => (
            <li key={i} style={{ minHeight: 40 }}>
              <span className="a-list__time" title={dateTime(f.time)}>{clock(f.time)}</span>
              <span className={`a-list__dot a-list__dot--sm a-list__dot--${f.tone}`} />
              <span className="a-list__main">{f.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/** /admin: what needs doing now, the 4 reservoirs, system health, recent activity. */
export default function AdminDashboardPage() {
  const { data: s, error, reload } = useSummary()
  return (
    <>
      <PageHead title="Tổng quan" sub={s && `Số liệu ${dateTime(s.generated_at)}`}>
        <RunUpdateButton onDone={reload} />
      </PageHead>
      <Alert type="error">{error && !s ? error : ''}</Alert>
      {!s ? <Spinner /> : (
        <>
          <ActionTiles s={s} />
          <div className="a-cols">
            <Reservoirs />
            <Health rows={s.health} />
          </div>
          <Activity items={s.activity} />
        </>
      )}
    </>
  )
}
