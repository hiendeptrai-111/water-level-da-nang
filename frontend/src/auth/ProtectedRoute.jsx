import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { homePathFor } from './roles'
import Navbar from '../components/Navbar'
import Spinner from '../components/Spinner'
import ForbiddenPage from '../pages/ForbiddenPage'

/** The public frame, for a route that is not inside <Layout> (the admin pages). */
function Framed({ children }) {
  return <div className="app"><Navbar /><main id="main" className="main">{children}</main></div>
}

/** Requires login; with `roles`, only those roles may enter (others see 403).
 * `framed`: the route has its own layout, so the spinner and the 403 page get the public frame. */
export function ProtectedRoute({ roles, framed = false }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  const wrap = (el) => (framed ? <Framed>{el}</Framed> : el)
  if (loading) return wrap(<Spinner />)
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (roles && !roles.includes(user.role)) return wrap(<ForbiddenPage />)
  return <Outlet />
}

/** Login / register pages: already logged-in users go to their home page. */
export function GuestOnlyRoute() {
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (user) return <Navigate to={homePathFor(user.role)} replace />
  return <Outlet />
}
