const HOUR = 3600 * 1000

/** Whole hours from `from` to `value` (ISO strings, or "YYYY-MM-DDTHH:MM" in Vietnam time). */
export function hourIndex(from, value) {
  return Math.round((parse(value) - parse(from)) / HOUR)
}

/** ISO time `index` hours after `from`. */
export function hourAt(from, index) {
  return new Date(parse(from) + index * HOUR).toISOString()
}

// A local "YYYY-MM-DDTHH:MM" (from the URL) has no offset: it is Vietnam time (UTC+7, no DST).
function parse(value) {
  const text = String(value)
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}+07:00`)
}
