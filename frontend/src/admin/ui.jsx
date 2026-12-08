import { useEffect, useId, useRef, useState } from 'react'
import Icon from './Icon'

/** Page title, at most one line under it, main actions on the right. */
export function PageHead({ title, sub, children }) {
  return (
    <header className="a-head">
      <div className="a-head__text">
        <h1>{title}</h1>
        {sub && <p className="a-head__sub">{sub}</p>}
      </div>
      {children && <div className="a-head__actions">{children}</div>}
    </header>
  )
}

/** Status: always colour + short text. tone: ok | warn | bad | info | muted | sos. */
export function Badge({ tone = 'muted', children }) {
  return <span className={`a-badge a-badge--${tone}`}>{children}</span>
}

/** (?) button: the explanation opens as a tooltip on hover, focus or tap. */
export function Help({ children, label = 'Giải thích' }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <span className={`a-help${open ? ' is-open' : ''}`} onMouseLeave={() => setOpen(false)}>
      <button type="button" className="a-help__btn" aria-label={label} aria-describedby={id}
        aria-expanded={open} onClick={() => setOpen((o) => !o)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}>?</button>
      <span role="tooltip" id={id} className="a-help__tip">{children}</span>
    </span>
  )
}

export function Empty({ children }) {
  return <p className="a-empty">{children}</p>
}

/** A card with a small heading row (title + link or button on the right). */
export function Section({ title, action, children, className = '', id }) {
  const hid = useId()
  return (
    <section className={`a-card ${className}`} aria-labelledby={title ? hid : undefined} id={id}>
      {(title || action) && (
        <div className="a-card__head">
          {title && <h2 id={hid}>{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

/** Side panel with the details of the row that was clicked (full screen on a phone). */
export function Drawer({ label, title, onClose, children }) {
  const ref = useRef(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    ref.current?.focus()
    const esc = (e) => { if (e.key === 'Escape' && !e.target.closest?.('.a-help')) close.current() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [])
  return (
    <section className="a-drawer" aria-label={label} ref={ref} tabIndex={-1}>
      <div className="a-drawer__head">
        <div className="a-drawer__title">{title}</div>
        <button type="button" className="a-icon-btn" onClick={onClose} aria-label="Đóng khung chi tiết">
          <Icon name="close" />
        </button>
      </div>
      <div className="a-drawer__body">{children}</div>
    </section>
  )
}

/** Rarely used filters behind one "Thêm bộ lọc" button, in the filter row. */
export function MoreFilters({ active = 0, children }) {
  return (
    <details className="a-more">
      <summary className="btn btn--ghost btn--sm">Thêm bộ lọc{active > 0 && <span className="a-count">{active}</span>}</summary>
      <div className="a-more__panel">{children}</div>
    </details>
  )
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div className="a-tabs" role="tablist" aria-label={label}>
      {tabs.map(([key, text, count]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} className="a-tabs__btn"
          onClick={() => onChange(key)}>
          {text}{count > 0 && <span className="a-count">{count}</span>}
        </button>
      ))}
    </div>
  )
}

/** Key/value list of a drawer. rows: [[label, value], ...]; empty values are skipped. */
export function KV({ rows }) {
  return (
    <dl className="a-kv">
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false).map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  )
}

/** A table row that opens the drawer: click anywhere, or the button in the first cell (keyboard). */
// eslint-disable-next-line react-refresh/only-export-components
export function rowProps(selected, onOpen, muted = false) {
  return {
    className: `a-row${selected ? ' is-selected' : ''}${muted ? ' is-muted' : ''}`,
    onClick: (e) => { if (!e.target.closest('button:not(.a-row__open), a, select, input')) onOpen() },
  }
}

export function RowOpen({ children, onOpen, label }) {
  return <button type="button" className="a-row__open" onClick={onOpen} aria-label={label}>{children}</button>
}
