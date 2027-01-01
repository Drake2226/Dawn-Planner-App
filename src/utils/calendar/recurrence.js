// Recurring event expansion shared by conflict detection and availability.
// Supports Dawn Planner's simple recurrence values, iCalendar RRULEs and
// per-occurrence overrides/cancellations (EXDATE / RECURRENCE-ID).
import { addDays, addMonths, addYears, diffDays, isValidISO, toISO } from '../dates.js'
import { formatLocalDateTime, parseDateTime } from './time.js'

const MAX_OCCURRENCES = 4000

export function parseRRule(input) {
  const text = String(input || '').trim().replace(/^RRULE:/i, '')
  if (!text) return null
  const parts = {}
  for (const chunk of text.split(';')) {
    const [rawKey, rawValue] = chunk.split('=')
    if (!rawKey || !rawValue) continue
    parts[rawKey.toUpperCase()] = rawValue.toUpperCase()
  }
  const freq = parts.FREQ
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null
  const result = {
    freq,
    interval: Math.max(1, Number(parts.INTERVAL) || 1),
    count: parts.COUNT ? Math.max(1, Number(parts.COUNT) || 1) : null,
    until: parts.UNTIL || '',
    byDay: [],
    byMonthDay: parts.BYMONTHDAY ? Number(parts.BYMONTHDAY) || null : null,
    raw: text
  }
  if (parts.BYDAY) {
    const map = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 }
    result.byDay = parts.BYDAY
      .split(',')
      .map(token => map[token.replace(/^[+-]?\d+/, '')])
      .filter(value => Number.isInteger(value))
  }
  return result
}

export function rruleToRecurrence(rrule) {
  const parsed = typeof rrule === 'string' ? parseRRule(rrule) : rrule
  if (!parsed) return 'none'
  if (parsed.freq === 'DAILY') return 'daily'
  if (parsed.freq === 'WEEKLY') return 'weekly'
  if (parsed.freq === 'MONTHLY') return 'monthly'
  if (parsed.freq === 'YEARLY') return 'yearly'
  return 'none'
}

export function recurrenceToRRule(recurrence) {
  switch (String(recurrence || 'none')) {
    case 'daily':
      return 'FREQ=DAILY'
    case 'weekly':
      return 'FREQ=WEEKLY'
    case 'monthly':
      return 'FREQ=MONTHLY'
    case 'yearly':
      return 'FREQ=YEARLY'
    default:
      return ''
  }
}

function untilTime(rrule) {
  const value = rrule?.until
  if (!value) return null
  const digits = value.replace(/[^0-9]/g, '')
  if (digits.length < 8) return null
  const datePart = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  if (!isValidISO(datePart)) return null
  if (digits.length >= 14) {
    return `${datePart}T${digits.slice(8, 10)}:${digits.slice(10, 12)}:${digits.slice(12, 14)}`
  }
  return `${datePart}T23:59`
}

function nextRuleDate(cursorDate, rule, baseDate, occurrenceIndex) {
  switch (rule.freq) {
    case 'DAILY':
      return addDays(cursorDate, rule.interval)
    case 'WEEKLY': {
      if (rule.byDay.length > 1) {
        // Walk one day at a time and accept matching weekdays, respecting the interval week.
        const base = new Date(`${baseDate}T12:00:00`)
        const cursor = new Date(`${cursorDate}T12:00:00`)
        const startWeek = new Date(base.getFullYear(), base.getMonth(), base.getDate() - ((base.getDay() + 6) % 7), 12)
        let candidate = addDays(cursorDate, 1)
        for (let guard = 0; guard < 370; guard += 1) {
          const c = new Date(`${candidate}T12:00:00`)
          const weekDiff = Math.floor(
            (new Date(c.getFullYear(), c.getMonth(), c.getDate() - ((c.getDay() + 6) % 7), 12).getTime() - startWeek.getTime()) /
              (7 * 86400000)
          )
          if (weekDiff % rule.interval === 0 && rule.byDay.includes(c.getDay())) return candidate
          candidate = addDays(candidate, 1)
        }
        return null
      }
      if (rule.byDay.length === 1) {
        let candidate = addDays(cursorDate, 1)
        for (let guard = 0; guard < 14; guard += 1) {
          const c = new Date(`${candidate}T12:00:00`)
          if (c.getDay() === rule.byDay[0]) return candidate
          candidate = addDays(candidate, 1)
        }
        return null
      }
      return addDays(cursorDate, 7 * rule.interval)
    }
    case 'MONTHLY': {
      if (rule.byMonthDay) {
        let candidate = addMonths(cursorDate, rule.interval)
        // Skip months that do not contain the requested day.
        for (let guard = 0; guard < 24; guard += 1) {
          const targetMonth = candidate.slice(0, 7)
          const day = Math.min(rule.byMonthDay, new Date(Number(targetMonth.slice(0, 4)), Number(targetMonth.slice(5, 7)), 0).getDate())
          const next = `${targetMonth}-${String(day).padStart(2, '0')}`
          if (day === rule.byMonthDay) return next
          candidate = addMonths(`${targetMonth}-01`, rule.interval)
        }
        return null
      }
      return addMonths(cursorDate, rule.interval)
    }
    case 'YEARLY':
      return addYears(cursorDate, rule.interval)
    default:
      return null
  }
}

function simpleNext(cursorDate, recurrence, baseDate) {
  const base = new Date(`${baseDate || cursorDate}T12:00:00`)
  const cursor = new Date(`${cursorDate}T12:00:00`)
  switch (String(recurrence || 'none')) {
    case 'daily':
      return addDays(cursorDate, 1)
    case 'weekdays': {
      let next = addDays(cursorDate, 1)
      while ([0, 6].includes(new Date(`${next}T12:00:00`).getDay())) next = addDays(next, 1)
      return next
    }
    case 'weekly':
      return addDays(cursorDate, 7)
    case 'monthly': {
      // Keep the original day-of-month anchor (e.g. 31st) and clamp short months.
      const target = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1, 12)
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
      const day = Math.min(base.getDate(), lastDay)
      return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    }
    case 'yearly': {
      const year = cursor.getFullYear() + 1
      const month = base.getMonth()
      const lastDay = new Date(year, month + 1, 0).getDate()
      const day = Math.min(base.getDate(), lastDay)
      return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    }
    default:
      return null
  }
}

function applyOverride(base, override, occurrenceDate, occurrenceKey) {
  const cancelled = Number(override.is_cancelled ?? override.isCancelled ?? 0)
  if (cancelled) return null
  const start = override.override_start_at || override.overrideStartAt || base.start_at
  const end = override.override_end_at || override.overrideEndAt || base.end_at
  return {
    ...base,
    start_at: start,
    end_at: end,
    title: override.override_title || override.overrideTitle || base.title,
    description: override.override_description || override.overrideDescription || base.description,
    location: override.override_location || override.overrideLocation || base.location,
    occurrence_date: occurrenceDate,
    occurrence_key: occurrenceKey,
    is_recurrence_instance: true,
    override_applied: true
  }
}

function buildOccurrence(event, startAt, endAt, occurrenceDate, isInstance) {
  return {
    ...event,
    start_at: startAt,
    end_at: endAt,
    occurrence_date: occurrenceDate,
    occurrence_key: `${event.id}::${occurrenceDate}`,
    is_recurrence_instance: isInstance
  }
}

// Expands events into occurrences overlapping [rangeStart, rangeEnd] (Date,
// date-only or local datetime strings). Overrides are matched by event id and
// occurrence date; cancelled occurrences are omitted entirely.
export function expandOccurrences(events = [], overrides = [], rangeStart, rangeEnd) {
  const rangeStartDate = parseDateTime(rangeStart)
  const rangeEndDate = parseDateTime(rangeEnd)
  if (!rangeStartDate || !rangeEndDate) return []
  const rangeStartDateStr = toISO(rangeStartDate)
  const rangeEndDateStr = toISO(rangeEndDate)
  const rangeStartMs = rangeStartDate.getTime()
  // A date-only end boundary covers the whole day (until 23:59:59).
  const rangeEndMs = /^\d{4}-\d{2}-\d{2}$/.test(String(rangeEnd || ''))
    ? parseDateTime(`${rangeEndDateStr}T23:59:59`).getTime()
    : rangeEndDate.getTime()
  const overridesByEvent = new Map()
  for (const override of overrides || []) {
    const eventId = Number(override.event_id ?? override.eventId)
    if (!Number.isFinite(eventId)) continue
    const date = String(override.occurrence_date ?? override.occurrenceDate ?? '').slice(0, 10)
    if (!date) continue
    if (!overridesByEvent.has(eventId)) overridesByEvent.set(eventId, new Map())
    overridesByEvent.get(eventId).set(date, override)
  }

  const occurrences = []
  for (const event of events || []) {
    if (!event) continue
    const baseStart = parseDateTime(event.start_at)
    const baseEnd = parseDateTime(event.end_at)
    if (!baseStart || !baseEnd) continue
    const allDay = Boolean(Number(event.all_day))
    const durationMs = Math.max(0, baseEnd.getTime() - baseStart.getTime())
    const baseStartDate = toISO(baseStart)
    const baseEndDate = toISO(baseEnd)
    const rrule = event.external_rrule ? parseRRule(event.external_rrule) : null
    const recurrence = String(event.recurrence || 'none')
    const repeating = Boolean(rrule) || (recurrence !== 'none' && recurrence !== '')
    const eventOverrides = overridesByEvent.get(Number(event.id)) || new Map()

    if (!repeating) {
      if (baseStartDate <= rangeEndDateStr && baseEndDate >= rangeStartDateStr) {
        const override = eventOverrides.get(baseStartDate)
        if (override) {
          const replaced = applyOverride(event, override, baseStartDate, `${event.id}::${baseStartDate}`)
          if (replaced && parseDateTime(replaced.end_at)?.getTime() >= rangeStartMs && parseDateTime(replaced.start_at)?.getTime() <= rangeEndMs) {
            occurrences.push(replaced)
          }
        } else {
          occurrences.push(buildOccurrence(event, event.start_at, event.end_at, baseStartDate, false))
        }
      }
      continue
    }

    const startTime = allDay ? '00:00' : formatLocalDateTime(baseStart).slice(11, 16)
    const startSeconds = baseStart.getSeconds()
    let cursorDate = baseStartDate
    let generated = 0
    const until = rrule ? untilTime(rrule) : null
    const maxCount = rrule?.count || MAX_OCCURRENCES
    let guard = 0
    while (cursorDate <= rangeEndDateStr && guard < MAX_OCCURRENCES && generated < maxCount) {
      guard += 1
      if (until && `${cursorDate}T${allDay ? '23:59' : startTime}` > until) break

      let occStart
      let occEnd
      if (allDay) {
        const durationDays = Math.max(0, diffDays(baseStartDate, baseEndDate))
        occStart = `${cursorDate}T00:00`
        occEnd = `${addDays(cursorDate, durationDays)}T23:59`
      } else {
        const [hours, minutes] = startTime.split(':').map(Number)
        const startDateObj = new Date(
          Number(cursorDate.slice(0, 4)),
          Number(cursorDate.slice(5, 7)) - 1,
          Number(cursorDate.slice(8, 10)),
          hours,
          minutes,
          startSeconds,
          0
        )
        occStart = formatLocalDateTime(startDateObj)
        occEnd = formatLocalDateTime(new Date(startDateObj.getTime() + durationMs))
      }
      generated += 1

      const occurrenceKey = `${event.id}::${cursorDate}`
      const override = eventOverrides.get(cursorDate)
      let candidate = null
      if (override) {
        candidate = applyOverride(event, override, cursorDate, occurrenceKey)
      } else {
        candidate = buildOccurrence(event, occStart, occEnd, cursorDate, cursorDate !== baseStartDate)
      }
      if (candidate) {
        const candidateStart = parseDateTime(candidate.start_at)?.getTime()
        const candidateEnd = parseDateTime(candidate.end_at)?.getTime()
        const overlapsRange =
          candidateStart !== undefined &&
          candidateEnd !== undefined &&
          candidateEnd >= rangeStartMs &&
          candidateStart <= rangeEndMs
        if (overlapsRange && candidate.occurrence_date >= addDays(rangeStartDateStr, -366)) {
          occurrences.push(candidate)
        }
      }

      if (rrule) {
        const next = nextRuleDate(cursorDate, rrule, baseStartDate, generated)
        if (!next || next === cursorDate) break
        cursorDate = next
      } else {
        const next = simpleNext(cursorDate, recurrence, baseStartDate)
        if (!next || next === cursorDate) break
        cursorDate = next
      }
    }

    // Overrides that move an occurrence outside the base recurrence window but
    // still overlap the requested range.
    for (const [date, override] of eventOverrides.entries()) {
      if (Number(override.is_cancelled ?? override.isCancelled ?? 0)) continue
      if (occurrences.some(item => item.occurrence_key === `${event.id}::${date}`)) continue
      const replaced = applyOverride(event, override, date, `${event.id}::${date}`)
      if (!replaced) continue
      const s = parseDateTime(replaced.start_at)?.getTime()
      const e = parseDateTime(replaced.end_at)?.getTime()
      if (Number.isFinite(s) && Number.isFinite(e) && e >= rangeStartMs && s <= rangeEndMs) {
        occurrences.push(replaced)
      }
    }
  }

  return occurrences.sort(
    (a, b) => String(a.start_at).localeCompare(String(b.start_at)) || String(a.occurrence_key).localeCompare(String(b.occurrence_key))
  )
}
