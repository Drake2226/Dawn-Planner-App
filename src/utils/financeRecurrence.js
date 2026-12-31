import { addDays, addMonths, addYears, isValidISO } from './dates.js'

export const FINANCE_FREQUENCIES = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'semiannual', label: 'Every 6 months' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'custom', label: 'Custom' }
]
export const FINANCE_FREQUENCY_VALUES = FINANCE_FREQUENCIES.map(item => item.value)
export const INTERVAL_UNITS = ['day', 'week', 'month', 'year']

function stepFromAnchor(anchor, frequency, intervalCount, intervalUnit, index) {
  const count = Math.max(1, Number(intervalCount) || 1)
  const n = Math.max(0, Number(index) || 0)
  switch (frequency) {
    case 'daily': return addDays(anchor, n)
    case 'weekly': return addDays(anchor, 7 * n)
    case 'monthly': return addMonths(anchor, n)
    case 'quarterly': return addMonths(anchor, 3 * n)
    case 'semiannual': return addMonths(anchor, 6 * n)
    case 'yearly': return addYears(anchor, n)
    case 'custom': {
      const unit = INTERVAL_UNITS.includes(intervalUnit) ? intervalUnit : 'month'
      if (unit === 'day') return addDays(anchor, count * n)
      if (unit === 'week') return addDays(anchor, 7 * count * n)
      if (unit === 'year') return addYears(anchor, count * n)
      return addMonths(anchor, count * n)
    }
    default: return addMonths(anchor, n)
  }
}

// Returns the nth occurrence anchored on the original date (no month-end drift).
export function occurrenceAt(anchorIso, frequency, index, intervalCount = 1, intervalUnit = 'month') {
  const anchor = isValidISO(anchorIso) ? anchorIso : null
  if (!anchor) return null
  return stepFromAnchor(anchor, frequency, intervalCount, intervalUnit, index)
}

// First occurrence strictly after `afterIso` (or on/after when inclusive).
export function nextOccurrence(anchorIso, frequency, afterIso, { intervalCount = 1, intervalUnit = 'month', inclusive = false } = {}) {
  const anchor = isValidISO(anchorIso) ? anchorIso : null
  if (!anchor) return null
  for (let i = 0; i < 5000; i += 1) {
    const date = stepFromAnchor(anchor, frequency, intervalCount, intervalUnit, i)
    if (inclusive ? date >= afterIso : date > afterIso) return date
  }
  return null
}

// Returns the occurrence index of the first schedule date on/after `date`.
export function indexOnOrAfter(anchorIso, frequency, date, { intervalCount = 1, intervalUnit = 'month' } = {}) {
  for (let i = 0; i < 5000; i += 1) {
    const next = stepFromAnchor(anchorIso, frequency, intervalCount, intervalUnit, i)
    if (next >= date) return i
  }
  return -1
}

export function advanceRecurrence(anchorIso, frequency, { intervalCount = 1, intervalUnit = 'month', fromIso = null } = {}) {
  const from = fromIso || anchorIso
  if (!isValidISO(anchorIso) || !isValidISO(from)) return null
  return nextOccurrence(anchorIso, frequency, from, { intervalCount, intervalUnit })
}

// Lists materialized occurrence dates in [fromIso, toIso]. `anchorIso` is the
// schedule anchor (for bills this is due_date, or the first due date if absent).
export function generateOccurrences(anchorIso, frequency, fromIso, toIso, { intervalCount = 1, intervalUnit = 'month', endDate = null, limit = 400 } = {}) {
  const out = []
  if (!isValidISO(anchorIso) || !isValidISO(fromIso) || !isValidISO(toIso)) return out
  const stop = isValidISO(endDate) && endDate < toIso ? endDate : toIso
  const startIndex = indexOnOrAfter(anchorIso, frequency, fromIso, { intervalCount, intervalUnit })
  if (startIndex < 0) return out
  for (let i = startIndex; i < startIndex + limit; i += 1) {
    const date = stepFromAnchor(anchorIso, frequency, intervalCount, intervalUnit, i)
    if (date > stop) break
    out.push(date)
  }
  return out
}
