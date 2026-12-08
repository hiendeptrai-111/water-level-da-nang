import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import NotificationBell from '../components/NotificationBell'
import { useSite } from '../site/SiteContext'
import ThemeToggle from '../theme/ThemeToggle'
import { menuBadges } from './adminFormat'
import Icon from './Icon'
import { SummaryProvider, useSummary } from './SummaryContext'
import './admin.css'

// The admin menu: three groups (docs/thiet_ke_admin.html). `also`: other pages under the same item.
const NAV = [
  ['Điều hành', [
    { to: '/admin', label: 'Tổng quan', icon: 'home', end: true },
    { to: '/admin/sos', label: 'Điều phối SOS', icon: 'sos', badge: 'sos' },
    { to: '/admin/alerts', label: 'Cảnh báo', icon: 'bell', also: ['/admin/emergency'] },
    { to: '/admin/flood-points', label: 'Điểm ngập', icon: 'drop', badge: 'flood' },
  ]],
  ['Dữ liệu', [
    { to: '/admin/thresholds', label: 'Hồ chứa và ngưỡng', icon: 'dam' },
    { to: '/admin/stats', label: 'Thống kê', icon: 'chart' },
  ]],
  ['Hệ thống', [
    { to: '/admin/users', label: 'Người dùng và đội', icon: 'users' },
    { to: '/admin/jobs', label: 'Việc định kỳ', icon: 'clock', badge: 'jobs' },
    { to: '/admin/logs', label: 'Nhật ký', icon: 'list' },
  ]],
]
const BADGE_TEXT = { sos: 'SOS cần xử lý', flood: 'chờ duyệt', jobs: 'quá hạn' }

function SideNav({ onPick }) {
  const { data } = useSummary()
  const badges = menuBadges(data)
  const { pathname } = useLocation()
  return (
    <nav className="a-nav" aria-label="Điều hướng admin" onClick={(e) => { if (e.target.closest('a')) onPick() }}>
      <Link to="/admin" className="a-brand">
        <span className="a-brand__logo" aria-hidden="true"><Icon name="dam" size={20} /></span>
        <span className="a-brand__text"><strong>Cảnh báo lũ Đà Nẵng</strong><span>Quản trị</span></span>
      </Link>
      {NAV.map(([group, items]) => (
        <div key={group} className="a-nav__group">
          <div className="a-nav__title">{group}</div>
          {items.map((it) => {
            const b = it.badge && badges[it.badge]
            const also = it.also?.some((p) => pathname.startsWith(p))
            return (
              <NavLink key={it.to} to={it.to} end={it.end} className={({ isActive }) => `a-nav__item${isActive || also ? ' active' : ''}`}
                aria-current={also ? 'page' : undefined}>
                <Icon name={it.icon} />
                <span className="a-nav__label">{it.label}</span>
                {b && <span className={`a-nav__badge a-nav__badge--${b.tone}`}>{b.count}<span className="sr-only"> {BADGE_TEXT[it.badge]}</span></span>}
              </NavLink>
            )
          })}
        </div>
      ))}
      <Link to="/" className="a-nav__public"><Icon name="map" size={16} />Trang người dân</Link>
    </nav>
  )
}

function TopBar({ open, onToggle }) {
  const { user, logout } = useAuth()
  const site = useSite()
  const navigate = useNavigate()
  return (
    <header className="a-top">
      <button type="button" className="a-icon-btn a-top__menu" aria-expanded={open} aria-controls="admin-nav"
        onClick={onToggle} aria-label={open ? 'Đóng menu' : 'Mở menu'}>
        <Icon name={open ? 'close' : 'menu'} />
      </button>
      <span className="a-top__brand">Quản trị</span>
      <div className="a-top__right">
        {site.demo_mode && <Link to="/admin/jobs?tab=demo" className="a-badge a-badge--warn">Đang trình diễn</Link>}
        <ThemeToggle />
        <NotificationBell />
        <Link to="/account" className="a-top__who" title="Tài khoản">
          <span className="a-top__avatar" aria-hidden="true">{(user?.full_name || '?').replace(/^\[DEMO\]\s*/, '').slice(0, 1)}</span>
          <span className="a-top__name">{user?.full_name}</span>
        </Link>
        <button type="button" className="a-icon-btn" aria-label="Đăng xuất" title="Đăng xuất"
          onClick={async () => { await logout(); navigate('/login') }}>
          <Icon name="out" />
        </button>
      </div>
    </header>
  )
}

/** Frame of every /admin page: grouped side menu with counters, slim top bar, no public navbar. */
export default function AdminLayout() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <SummaryProvider>
      <div className={`a-shell${open ? ' is-nav-open' : ''}`}>
        <a href="#main" className="skip-link">Bỏ qua đến nội dung</a>
        <div id="admin-nav" className="a-shell__nav"><SideNav onPick={() => setOpen(false)} /></div>
        {open && <div className="a-shell__scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
        <div className="a-shell__main">
          <TopBar open={open} onToggle={() => setOpen((o) => !o)} />
          <main id="main" className="a-main">
            <Outlet />
          </main>
        </div>
      </div>
    </SummaryProvider>
  )
}
