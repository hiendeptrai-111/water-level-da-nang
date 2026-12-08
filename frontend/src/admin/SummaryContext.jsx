import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from '../api/client'

const SummaryContext = createContext({ data: null, error: '', reload: () => {} })

/**
 * GET /api/admin/summary/ for the menu counters and the overview, reloaded every
 * refresh_seconds (dispatch_refresh_seconds, the dispatch screen's cycle; 30 s until known).
 */
export function SummaryProvider({ children }) {
  const [state, setState] = useState({ data: null, error: '' })
  const load = useCallback(() => api.get('/admin/summary/')
    .then((r) => setState({ data: r.data, error: '' }))
    .catch(() => setState((s) => ({ ...s, error: 'Không tải được số liệu tổng quan.' }))), [])
  const seconds = state.data?.refresh_seconds || 30
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const id = setInterval(load, seconds * 1000)
    return () => clearInterval(id)
  }, [load, seconds])
  return <SummaryContext.Provider value={{ ...state, reload: load }}>{children}</SummaryContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSummary() {
  return useContext(SummaryContext)
}
