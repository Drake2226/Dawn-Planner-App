import { addDays, diffDays, isValidISO, startOfWeek, toISO } from '../dates.js'

// All gamification periods use the user's local calendar date and local noon
// instances from dates.js, never UTC string slicing of timestamps.

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

export function localDateOf(value) {
  if (value === null || value === undefined || value === '') return ''
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : toISO(value)
  }
  const text = String(value)
  if (DATE_ONLY.test(text) && isValidISO(text)) return text
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) {
    const head = text.slice(0, 10)
    return DATE_ONLY.test(head) && isValidISO(head) ? head : ''
  }
  return toISO(parsed)
}

export function dayKey(date = new Date()) {
  return localDateOf(date)
}

export function dayBounds(date) {
  const day = localDateOf(date)
  return { start: day, end: day }
}

export function weekBounds(date, weekStart = 1) {
  const day = localDateOf(date)
  const startDay = isValidISO(day) ? day : toISO(new Date())
  const start = startOfWeek(startDay, Number(weekStart) || 0)
  return { start, end: addDays(start, 6) }
}

export function weekKey(date, weekStart = 1) {
  return weekBounds(date, weekStart).start
}

export function previousWeekKey(date, weekStart = 1) {
  return addDays(weekKey(date, weekStart), -7)
}

export function isInPeriod(date, start, end) {
  const day = localDateOf(date)
  if (!isValidISO(day) || !isValidISO(start) || !isValidISO(end)) return false
  return day >= start && day <= end
}

export function daysLeftInWeek(date, weekStart = 1) {
  const day = localDateOf(date)
  const { end } = weekBounds(day, weekStart)
  return Math.max(0, diffDays(day, end))
}

export function isPastPeriod(end, today) {
  const endDay = localDateOf(end)
  const todayDay = localDateOf(today)
  return isValidISO(endDay) && isValidISO(todayDay) && endDay < todayDay
}

export function previousDay(date) {
  return addDays(localDateOf(date), -1)
}
