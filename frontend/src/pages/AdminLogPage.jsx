import { useEffect, useState } from 'react'
import { api } from '../api/client'
import { personName } from '../admin/adminFormat'
import { Badge, Drawer, Empty, Help, KV, PageHead, RowOpen, Section, rowProps } from '../admin/ui'
import Alert from '../components/Alert'
import Spinner from '../components/Spinner'
import { dateTime } from '../utils/format'

// core.models.AuditLog.Action
const ACTIONS = [
  ['login', 'Đăng nhập'], ['user_created', 'Tạo tài khoản'], ['user_updated', 'Sửa tài khoản'],
  ['user_locked', 'Khoá tài khoản'], ['user_unlocked', 'Mở khoá tài khoản'], ['role_changed', 'Đổi vai trò'],
  ['password_reset_by_admin', 'Admin đặt lại mật khẩu'], ['config_changed', 'Sửa cấu hình'],
  ['threshold_changed', 'Sửa ngưỡng quy định'], ['directive_created', 'Thêm chỉ đạo điều hành'],
  ['directive_deactivated', 'Chỉ đạo hết hiệu lực'], ['ward_coords_changed', 'Sửa tọa độ phường/xã'],
  ['reservoir_ward_changed', 'Sửa liên kết hồ – phường/xã'], ['reservoir_coords_changed', 'Sửa tọa độ đập'],
  ['emergency_issued', 'Phát cảnh báo khẩn cấp'], ['emergency_updated', 'Sửa cảnh báo khẩn cấp'],
  ['emergency_ended', 'Kết thúc cảnh báo khẩn cấp'], ['template_changed', 'Sửa mẫu nội dung'],
  ['demo_mode_changed', 'Bật/tắt trình diễn'], ['manual_update', 'Chạy cập nhật ngay'],
]
const TONE = { emergency_issued: 'sos', emergency_ended: 'muted', user_locked: 'bad', role_changed: 'warn',
  password_reset_by_admin: 'warn', login: 'muted', demo_mode_changed: 'warn' }

const value = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : String(v))

/** System log (AuditLog), read only: who did what, when. */
export default function AdminLogPage() {
  const [action, setAction] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)
  useEffect(() => {
    api.get('/admin/audit-logs/', { params: { page, page_size: 25, ...(action ? { action } : {}) } })
      .then((r) => { setData(r.data); setError('') })
      .catch(() => setError('Không tải được nhật ký.'))
  }, [action, page])
  const rows = data?.results || []
  const log = rows.find((x) => x.id === open)

  return (
    <>
      <PageHead title="Nhật ký" sub={data && `${data.count} mục`}>
        <Help>Nhật ký chỉ xem được, không sửa hay xoá được.</Help>
      </PageHead>
      <div className="a-filters">
        <select aria-label="Lọc theo thao tác" value={action} onChange={(e) => { setPage(1); setAction(e.target.value) }}>
          <option value="">Mọi thao tác</option>
          {ACTIONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </div>
      <Alert type="error">{error}</Alert>
      <Section>
        {!data ? <Spinner /> : rows.length === 0 ? <Empty>Không có mục nhật ký</Empty> : (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Thao tác</th><th className="a-hide-sm">Đối tượng</th></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id} {...rowProps(open === x.id, () => setOpen(x.id))}>
                    <td className="a-time"><RowOpen onOpen={() => setOpen(x.id)} label={`Chi tiết nhật ký ${dateTime(x.created_at)}`}>{dateTime(x.created_at)}</RowOpen></td>
                    <td>{personName(x.actor_label)}</td>
                    <td><Badge tone={TONE[x.action] || 'info'}>{x.action_label}</Badge></td>
                    <td className="a-hide-sm">{x.target_label || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (data.next || data.previous) && (
          <div className="a-pager">
            <button type="button" className="btn btn--ghost btn--sm" disabled={!data.previous} onClick={() => setPage((p) => p - 1)}>Trước</button>
            <span>Trang {page}</span>
            <button type="button" className="btn btn--ghost btn--sm" disabled={!data.next} onClick={() => setPage((p) => p + 1)}>Sau</button>
          </div>
        )}
      </Section>
      {log && (
        <Drawer label="Chi tiết nhật ký" title={<Badge tone={TONE[log.action] || 'info'}>{log.action_label}</Badge>} onClose={() => setOpen(null)}>
          <KV rows={[
            ['Thời điểm', dateTime(log.created_at)],
            ['Người thực hiện', log.actor_label || 'Hệ thống'],
            ['Đối tượng', log.target_label],
            ['Loại', log.target_type && `${log.target_type} #${log.target_id}`],
            ['Địa chỉ IP', log.ip_address],
          ]} />
          {Object.keys(log.details || {}).length > 0 && (
            <>
              <h3>Chi tiết</h3>
              <KV rows={Object.entries(log.details).map(([k, v]) => [k, value(v)])} />
            </>
          )}
        </Drawer>
      )}
    </>
  )
}
