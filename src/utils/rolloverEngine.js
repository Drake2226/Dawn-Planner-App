// Pure budget rollover math in integer minor units.
import { addMonths, isValidISO } from './dates.js'

export const ROLLOVER_MODES = [
  { value: 'none', label: 'No rollover' },
  { value: 'unused', label: 'Carry unused budget' },
  { value: 'overspend', label: 'Carry overspending' },
  { value: 'both', label: 'Carry both' },
  { value: 'custom', label: 'Custom caps' }
]
export const ROLLOVER_MODE_VALUES = ROLLOVER_MODES.map(item => item.value)

function isPeriodKey(monthKey) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthKey || ''))
}

export function periodKeyOf(isoDate) {
  return isValidISO(isoDate) ? isoDate.slice(0, 7) : ''
}

export function nextPeriodKey(monthKey) {
  if (!isPeriodKey(monthKey)) return ''
  return addMonths(`${monthKey}-01`, 1).slice(0, 7)
}

export function previousPeriodKey(monthKey) {
  if (!isPeriodKey(monthKey)) return ''
  return addMonths(`${monthKey}-01`, -1).slice(0, 7)
}

export function periodLabel(monthKey) {
  if (!isPeriodKey(monthKey)) return String(monthKey || '')
  const [year, month] = monthKey.split('-').map(Number)
  return new Date(year, month - 1, 1, 12).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export function periodBounds(monthKey) {
  if (!isPeriodKey(monthKey)) return { start: '', end: '' }
  const [year, month] = monthKey.split('-').map(Number)
  const lastDay = new Date(year, month, 0, 12).getDate()
  return { start: `${monthKey}-01`, end: `${monthKey}-${String(lastDay).padStart(2, '0')}` }
}

// Number of periods a lot remains eligible (including its first available period).
export function expiryPeriodFor(destinationPeriod, expiryPeriods) {
  const count = Number(expiryPeriods)
  if (!Number.isFinite(count) || count < 1 || !destinationPeriod) return null
  return addMonths(`${destinationPeriod}-01`, count - 1).slice(0, 7)
}

export function computeRollover({
  budgetMinor = 0,
  spentMinor = 0,
  mode = 'none',
  maxCarryMinor = null,
  maxOverspendMinor = null
}) {
  const budget = Math.max(0, Number(budgetMinor) || 0)
  const spent = Math.max(0, Number(spentMinor) || 0)
  const unused = Math.max(0, budget - spent)
  const overspend = Math.max(0, spent - budget)
  const normalizedMode = ROLLOVER_MODE_VALUES.includes(mode) ? mode : 'none'
  const carryUnused = normalizedMode === 'unused' || normalizedMode === 'both' || normalizedMode === 'custom'
  const carryOverspend = normalizedMode === 'overspend' || normalizedMode === 'both' || normalizedMode === 'custom'
  const capUnused = maxCarryMinor === null || maxCarryMinor === undefined
    ? Infinity
    : Math.max(0, Number(maxCarryMinor) || 0)
  const capOverspend = maxOverspendMinor === null || maxOverspendMinor === undefined
    ? Infinity
    : Math.max(0, Number(maxOverspendMinor) || 0)
  const usedUnused = carryUnused ? Math.min(unused, capUnused) : 0
  const usedOverspend = carryOverspend ? Math.min(overspend, capOverspend) : 0
  const capped = (carryUnused && usedUnused < unused) || (carryOverspend && usedOverspend < overspend)
  const rolloverMinor = usedUnused - usedOverspend
  return {
    mode: normalizedMode,
    unusedMinor: unused,
    overspendMinor: overspend,
    carryUnusedMinor: usedUnused,
    carryOverspendMinor: usedOverspend,
    rolloverMinor,
    capped
  }
}

// Active lots whose availability window includes `period`.
export function lotsAvailableInPeriod(lots = [], period) {
  return (lots || []).filter(lot => {
    const remaining = Number(lot.remaining_minor) || 0
    if (remaining <= 0) return false
    if (lot.available_period > period) return false
    if (lot.expires_period && lot.expires_period < period) return false
    return true
  })
}

// Computes the rollover-aware budget available in a period. Incoming overspend
// carry is a negative rollover row; adjustments are signed manual corrections.
export function rolloverAvailability({
  baseBudgetMinor = 0,
  lots = [],
  overspendCarryMinor = 0,
  adjustmentsMinor = 0,
  period
}) {
  const eligibleLots = lotsAvailableInPeriod(lots, period)
  const lotsMinor = eligibleLots.reduce((sum, lot) => sum + (Number(lot.remaining_minor) || 0), 0)
  const base = Math.max(0, Number(baseBudgetMinor) || 0)
  const carry = Math.min(0, Number(overspendCarryMinor) || 0)
  const adjustments = Number(adjustmentsMinor) || 0
  const availableMinor = Math.max(0, base + lotsMinor + carry + adjustments)
  return {
    period,
    baseMinor: base,
    lotsMinor,
    overspendCarryMinor: carry,
    adjustmentsMinor: adjustments,
    availableMinor,
    eligibleLots
  }
}

// Applies spending against eligible lots after the base budget and signed
// adjustments are consumed. Returns updated remaining values for touched lots.
export function consumeLotsForSpending({ lots = [], baseBudgetMinor = 0, adjustmentsMinor = 0, spentMinor = 0, period }) {
  const eligible = lotsAvailableInPeriod(lots, period)
  const baseCover = Math.max(0, (Number(baseBudgetMinor) || 0) + (Number(adjustmentsMinor) || 0))
  let remainingSpend = Math.max(0, Number(spentMinor) || 0) - baseCover
  const updates = []
  for (const lot of eligible) {
    if (remainingSpend <= 0) break
    const remaining = Number(lot.remaining_minor) || 0
    const used = Math.min(remaining, remainingSpend)
    if (used > 0) {
      updates.push({ id: lot.id, remaining_minor: remaining - used })
      remainingSpend -= used
    }
  }
  return updates
}

export function rolloverStatusTone(amountMinor) {
  if (amountMinor > 0) return 'mint'
  if (amountMinor < 0) return 'rose'
  return 'lavender'
}
