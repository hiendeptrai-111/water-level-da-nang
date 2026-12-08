import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from '../api/client'

const POLL_MS = 60 * 1000
const SiteContext = createContext({ demo_mode: false, demo_at: null, simulation: { available: false }, reload: () => {} })

/**
 * Site-wide state from GET /api/site/: demo mode (the admin shows replayed October 2025 data
 * on every page) and the replayed period. Polled every minute so every open page follows
 * when the admin switches demo mode on or off.
 */
export function SiteProvider({ children }) {
  const [site, setSite] = useState({ demo_mode: false, demo_at: null, simulation: { available: false } })
  const reload = useCallback(() => api.get('/site/', { skipAuth: true }).then((r) => setSite(r.data)).catch(() => {}), [])
  useEffect(() => {
    reload()
    const id = setInterval(reload, POLL_MS)
    return () => clearInterval(id)
  }, [reload])
  return <SiteContext.Provider value={{ ...site, reload }}>{children}</SiteContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useSite = () => useContext(SiteContext)
