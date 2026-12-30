// Detects likely recurring payments from recorded expense history.
// Pure function: no database or Vue imports.

import { addDays, addMonths, addYears, diffDays, isValidISO, todayISO } from './dates.js'
import { clamp, roundMoney } from './format.js'

const FREQUENCY_WINDOWS = [
  { frequency: 'daily', min: 1, max: 2, minOccurrences: 5 },
  { frequency: 'weekly', min: 6, max: 8, minOccurrences: 3 },
  { frequency: 'monthly', min: 27, max: 34, minOccurrences: 3 },
  { frequency: 'quarterly', min: 80, max: 100, minOccurrences: 3 },
  { frequency: 'yearly', min: 350, max: 380, minOccurrences: 3 }
]

export function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function median(values) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function advancePrediction(isoDate, frequency) {
  switch (frequency) {
    case 'daily': return addDays(isoDate, 1)
    case 'weekly': return addDays(isoDate, 7)
    case 'quarterly': return addMonths(isoDate, 3)
    case 'yearly': return addYears(isoDate, 1)
    case 'monthly':
    default: return addMonths(isoDate, 1)
  }
}

function matchesFrequency(medianInterval) {
  return FREQUENCY_WINDOWS.find(
    window => medianInterval >= window.min && medianInterval <= window.max
  ) || null
}

export function detectRecurringCandidates({
  transactions = [],
  existingBills = [],
  minOccurrences = 3,
  today = todayISO()
} = {}) {
  const expenses = transactions
    .filter(tx => tx.type === 'expense')
    .filter(tx => !tx.parent_id && Number(tx.is_recurring) !== 1)
    .filter(tx => isValidISO(tx.transaction_date))
    .filter(tx => Number(tx.amount) > 0)
    .sort((a, b) => String(a.transaction_date).localeCompare(String(b.transaction_date)))

  const groups = new Map()
  for (const tx of expenses) {
    const note = normalizeText(tx.note)
    const category = tx.category || 'Other'
    const label = note || `amount:${roundMoney(Number(tx.amount) || 0).toFixed(2)}`
    const key = `${category}|${label}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(tx)
  }

  const bills = (existingBills || []).filter(bill => Number(bill.active ?? 1) === 1)
  const candidates = []

  for (const [key, items] of groups.entries()) {
    if (items.length < minOccurrences) continue

    // Collapse same-day entries so a duplicated record does not look like its own occurrence.
    const uniqueByDate = new Map()
    for (const item of items) {
      const date = String(item.transaction_date).slice(0, 10)
      if (!uniqueByDate.has(date)) uniqueByDate.set(date, item)
    }
    const occurrences = [...uniqueByDate.values()].sort((a, b) => String(a.transaction_date).localeCompare(String(b.transaction_date)))
    if (occurrences.length < minOccurrences) continue

    const dates = occurrences.map(item => String(item.transaction_date).slice(0, 10))
    const intervals = []
    for (let index = 1; index < dates.length; index += 1) {
      intervals.push(diffDays(dates[index - 1], dates[index]))
    }
    const medianInterval = median(intervals)
    const frequencyWindow = matchesFrequency(medianInterval)
    if (!frequencyWindow || occurrences.length < frequencyWindow.minOccurrences) continue

    const consistentIntervals = intervals.filter(
      interval => interval >= medianInterval * 0.65 && interval <= medianInterval * 1.35
    ).length / intervals.length
    if (consistentIntervals < 0.6) continue

    const amounts = occurrences.map(item => Number(item.amount) || 0)
    const medianAmount = roundMoney(median(amounts))
    const consistentAmounts = amounts.filter(
      amount => Math.abs(amount - medianAmount) <= Math.max(medianAmount * 0.25, 1)
    ).length / amounts.length
    if (consistentAmounts < 0.6) continue

    const lastItem = occurrences[occurrences.length - 1]
    const lastDate = dates[dates.length - 1]
    const category = lastItem.category || 'Other'
    const note = String(lastItem.note || '').trim()
    const normalizedNote = normalizeText(note)
    const name = note || `${category} payment`
    const nextPredictedDate = advancePrediction(lastDate, frequencyWindow.frequency)

    const duplicateOfBill = bills.some(bill => {
      if ((bill.category || 'Other') !== category) return false
      if (bill.frequency !== frequencyWindow.frequency) return false
      const billAmount = Number(bill.amount) || 0
      if (Math.abs(billAmount - medianAmount) > Math.max(medianAmount * 0.15, 1)) return false
      if (!normalizedNote) return true
      const billName = normalizeText(bill.name)
      return billName && (billName.includes(normalizedNote) || normalizedNote.includes(billName))
    })
    if (duplicateOfBill) continue

    const occurrenceFactor = occurrences.length >= 5 ? 0.82 : occurrences.length === 4 ? 0.72 : 0.6
    const confidence = clamp(
      Math.round(occurrenceFactor * (0.6 + 0.4 * consistentIntervals) * (0.7 + 0.3 * consistentAmounts) * 100) / 100,
      0,
      0.95
    )

    candidates.push({
      key,
      name,
      category,
      amount: medianAmount,
      frequency: frequencyWindow.frequency,
      occurrences: occurrences.length,
      intervalDays: Math.round(medianInterval),
      consistency: Math.round(consistentIntervals * 100) / 100,
      lastDate,
      nextPredictedDate,
      totalRecorded: roundMoney(amounts.reduce((sum, value) => sum + value, 0)),
      confidence,
      isDueSoon: nextPredictedDate <= addDays(today, 7)
    })
  }

  return candidates.sort((a, b) => b.confidence - a.confidence || b.occurrences - a.occurrences)
}
