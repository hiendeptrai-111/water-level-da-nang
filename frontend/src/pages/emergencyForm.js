export const MAX_CONTENT = 1000

/** Template text with {ho} (reservoir names) and {gio} ("14:00 28/10/2025") filled in. */
export function fillTemplate(text, { reservoirs = [], until = '' } = {}) {
  const ho = reservoirs.length ? reservoirs.join(', ') : '…'
  return text.replaceAll('{ho}', ho).replaceAll('{gio}', until || '…')
}

/** A datetime-local value ("YYYY-MM-DDTHH:MM", Vietnam time) as an ISO string with offset. */
export function vnInputToIso(value) {
  return value ? `${value}:00+07:00` : null
}

/** Suggested communes: "hạ du gần" and dam area ticked, "hạ du đồng bằng" left for the admin. */
export function defaultTicked(suggestions) {
  return suggestions.filter((w) => w.zone !== 'delta_downstream').map((w) => w.id)
}
