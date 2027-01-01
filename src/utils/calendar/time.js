// Time helpers shared by the calendar conflict, sync and reminder modules.
// Everything stored in Dawn Planner's calendar tables is local wall-clock time
// (`YYYY-MM-DDTHH:mm`). Values that carry an explicit UTC offset or `Z` are
// converted into the device's local wall-clock representation on parse.
import { addDays, diffDays, isValidISO, toISO } from '../dates.js'

const pad = value => String(value).padStart(2, '0')
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/
const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2})$/i

export function parseDateTime(value) {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime())
  }
  const text = String(value).trim()
  if (!text) return null
  if (DATE_ONLY.test(text)) {
    if (!isValidISO(text)) return null
    const [year, month, day] = text.split('-').map(Number)
    return new Date(year, month - 1, day, 0, 0, 0, 0)
  }
  if (HAS_ZONE.test(text)) {
    const parsed = new Date(text)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  const match = text.match(LOCAL_DATE_TIME)
  if (match) {
    const date = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      Number(match[6] || 0),
      0
    )
    return Number.isNaN(date.getTime()) ? null : date
  }
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function formatLocalDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''
  return `${toISO(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatLocalDateTimeSeconds(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''
  return `${toISO(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function localDateOf(value) {
  const date = parseDateTime(value)
  return date ? toISO(date) : ''
}

export function addMinutes(value, minutes) {
  const date = parseDateTime(value)
  if (!date) return null
  return new Date(date.getTime() + Math.round(Number(minutes) || 0) * 60000)
}

export function minutesBetween(from, to) {
  const a = parseDateTime(from)
  const b = parseDateTime(to)
  if (!a || !b) return 0
  return Math.round((b.getTime() - a.getTime()) / 60000)
}

export function overlapMinutes(aStart, aEnd, bStart, bEnd) {
  const start = Math.max(parseDateTime(aStart)?.getTime() ?? 0, parseDateTime(bStart)?.getTime() ?? 0)
  const end = Math.min(parseDateTime(aEnd)?.getTime() ?? 0, parseDateTime(bEnd)?.getTime() ?? 0)
  if (end <= start) return 0
  return Math.round((end - start) / 60000)
}

export function isValidRange(startAt, endAt) {
  const start = parseDateTime(startAt)
  const end = parseDateTime(endAt)
  return Boolean(start && end && end.getTime() > start.getTime())
}

export function timeToMinutes(value) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

export function minutesToTime(minutes) {
  const total = Math.max(0, Math.min(24 * 60 - 1, Math.round(Number(minutes) || 0)))
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
}

export function dayStart(value) {
  const date = parseDateTime(value)
  if (!date) return null
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
}

export function dayEnd(value) {
  const date = parseDateTime(value)
  if (!date) return null
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 0)
}

export function dateRangeDates(start, end) {
  const startDate = parseDateTime(start)
  const endDate = parseDateTime(end)
  if (!startDate || !endDate) return []
  const first = toISO(startDate)
  const last = toISO(endDate)
  const total = diffDays(first, last)
  if (total < 0) return []
  return Array.from({ length: total + 1 }, (_, index) => addDays(first, index))
}

export function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  const aS = parseDateTime(aStart)?.getTime()
  const aE = parseDateTime(aEnd)?.getTime()
  const bS = parseDateTime(bStart)?.getTime()
  const bE = parseDateTime(bEnd)?.getTime()
  if (![aS, aE, bS, bE].every(Number.isFinite)) return false
  return aS < bE && bS < aE
}

export function formatTimeLabel(value, use24h = false) {
  const date = parseDateTime(value)
  if (!date) return ''
  const hours = date.getHours()
  const minutes = pad(date.getMinutes())
  if (use24h) return `${pad(hours)}:${minutes}`
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour12 = hours % 12 === 0 ? 12 : hours % 12
  return `${hour12}:${minutes} ${suffix}`
}
