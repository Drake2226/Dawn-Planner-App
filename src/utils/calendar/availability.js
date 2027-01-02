// Scheduling assistant: finds free slots inside working hours while avoiding
// existing events, tasks, time blocks, external events, buffers and deadline
// reservations. Pure module; never moves existing items.
import { addDays, toISO } from '../dates.js'
import {
  dateRangeDates,
  formatLocalDateTime,
  isValidRange,
  minutesBetween,
  parseDateTime,
  rangesOverlap,
  timeToMinutes
} from './time.js'

export const DEFAULT_WORKING_HOURS = {
  start: '09:00',
  end: '18:00',
  days: [1, 2, 3, 4, 5]
}

function normalizeHours(hours = {}) {
  const start = timeToMinutes(hours.start ?? hours.startTime ?? DEFAULT_WORKING_HOURS.start)
  const end = timeToMinutes(hours.end ?? hours.endTime ?? DEFAULT_WORKING_HOURS.end)
  const days = Array.isArray(hours.days ?? hours.weekdays)
    ? [...new Set((hours.days ?? hours.weekdays).map(Number).filter(day => day >= 0 && day <= 6))]
    : [...DEFAULT_WORKING_HOURS.days]
  return {
    startMinutes: start ?? 540,
    endMinutes: end ?? 1080,
    days: days.length ? days : [...DEFAULT_WORKING_HOURS.days]
  }
}

// Converts busy entries (normalized items or raw {start_at,end_at}) into
// intervals. All-day entries are ignored for timed availability unless
// `blockAllDay` is requested.
export function toBusyIntervals(items = [], { defaultTaskMinutes = 30, blockAllDay = false } = {}) {
  const busy = []
  for (const raw of items || []) {
    if (!raw) continue
    if (['completed', 'cancelled', 'skipped'].includes(String(raw.status || '').toLowerCase())) continue
    let startAt = raw.start_at
    let endAt = raw.end_at
    if (raw.item_type === 'task' || raw.due_date) {
      // Normalized busy entries may already carry start_at/end_at without a
      // due_date; fall back to start_at's date so they are not dropped.
      const date = String(raw.due_date || raw.start_at || '').slice(0, 10)
      if (!date) continue
      if (!raw.start_time && !raw.start_at) {
        if (!blockAllDay) continue
        busy.push({
          start_at: `${date}T00:00`,
          end_at: `${date}T23:59`,
          title: raw.title || 'All-day item',
          source: raw.source || 'local',
          item_type: 'task'
        })
        continue
      }
      startAt = raw.start_at || `${date}T${String(raw.start_time).slice(0, 5)}`
      if (raw.end_time) endAt = `${date}T${String(raw.end_time).slice(0, 5)}`
      if (!isValidRange(startAt, endAt)) {
        const start = parseDateTime(startAt)
        endAt = start ? formatLocalDateTime(new Date(start.getTime() + (Number(raw.est_minutes) || defaultTaskMinutes) * 60000)) : ''
      }
    }
    const allDay = Boolean(Number(raw.all_day))
    if (allDay) {
      if (!blockAllDay) continue
      const date = String(raw.start_at || raw.due_date || '').slice(0, 10)
      if (!date) continue
      busy.push({
        start_at: `${date}T00:00`,
        end_at: `${String(raw.end_at || date).slice(0, 10)}T23:59`,
        title: raw.title || 'All-day item',
        source: raw.source || 'local',
        item_type: raw.item_type || 'event',
        all_day: 1
      })
      continue
    }
    if (!isValidRange(startAt, endAt)) continue
    busy.push({
      start_at: startAt,
      end_at: endAt,
      title: raw.title || 'Busy',
      source: raw.source || 'local',
      item_type: raw.item_type || raw.type || 'event'
    })
  }
  return busy
}

function deadlineBusy(deadlines = [], durationMinutes) {
  const busy = []
  for (const deadline of deadlines || []) {
    const due = parseDateTime(deadline?.due_at ?? deadline)
    if (!due) continue
    const estimate = Math.max(5, Number(deadline?.est_minutes ?? deadline?.durationMinutes ?? durationMinutes) || durationMinutes)
    const start = new Date(due.getTime() - estimate * 60000)
    busy.push({
      start_at: formatLocalDateTime(start),
      end_at: formatLocalDateTime(due),
      title: deadline?.title || 'Task deadline',
      source: 'deadline',
      item_type: 'deadline',
      deadline: true
    })
  }
  return busy
}

// Returns chronological free slots: [{ start_at, end_at, date, minutes }].
export function findAvailableSlots({
  busy = [],
  rangeStart,
  rangeEnd,
  durationMinutes = 30,
  workingHours = DEFAULT_WORKING_HOURS,
  bufferMinutes = 0,
  stepMinutes = 15,
  maxSlots = 8,
  deadlines = [],
  defaultTaskMinutes = 30
} = {}) {
  const duration = Math.max(5, Math.round(Number(durationMinutes) || 30))
  const step = Math.max(5, Math.round(Number(stepMinutes) || 15))
  const buffer = Math.max(0, Math.round(Number(bufferMinutes) || 0))
  const hours = normalizeHours(workingHours)
  const startDate = parseDateTime(rangeStart)
  const endDate = parseDateTime(rangeEnd)
  if (!startDate || !endDate || endDate.getTime() <= startDate.getTime()) return []

  const blocked = [
    ...toBusyIntervals(busy, { defaultTaskMinutes }),
    ...deadlineBusy(deadlines, duration)
  ]
  const slots = []
  const dates = dateRangeDates(startDate, endDate)
  for (const date of dates) {
    if (slots.length >= maxSlots) break
    const dayOfWeek = new Date(`${date}T12:00:00`).getDay()
    if (!hours.days.includes(dayOfWeek)) continue
    const windowStart = Math.max(
      new Date(`${date}T00:00`).getTime() + hours.startMinutes * 60000,
      startDate.getTime()
    )
    const windowEnd = Math.min(
      new Date(`${date}T00:00`).getTime() + hours.endMinutes * 60000,
      endDate.getTime()
    )
    if (windowEnd - windowStart < duration * 60000) continue
    // Align the first candidate to the step grid based on midnight.
    const midnight = new Date(`${date}T00:00`).getTime()
    let cursor = Math.ceil((windowStart - midnight) / 60000 / step) * step
    const lastStartMinute = Math.floor((windowEnd - midnight) / 60000) - duration
    while (cursor <= lastStartMinute && slots.length < maxSlots) {
      const slotStart = new Date(midnight + cursor * 60000)
      const slotEnd = new Date(slotStart.getTime() + duration * 60000)
      const paddedStart = formatLocalDateTime(new Date(slotStart.getTime() - buffer * 60000))
      const paddedEnd = formatLocalDateTime(new Date(slotEnd.getTime() + buffer * 60000))
      const conflict = blocked.some(block =>
        rangesOverlap(paddedStart, paddedEnd, block.start_at, block.end_at)
      )
      if (!conflict) {
        slots.push({
          start_at: formatLocalDateTime(slotStart),
          end_at: formatLocalDateTime(slotEnd),
          date: toISO(slotStart),
          minutes: minutesBetween(slotStart, slotEnd)
        })
      }
      cursor += step
    }
  }
  return slots
}

export function suggestSlotsForItem(candidate, busy, options = {}) {
  const start = parseDateTime(candidate?.start_at)
  const end = parseDateTime(candidate?.end_at)
  let duration = start && end && end > start ? minutesBetween(start, end) : Number(options.durationMinutes) || 30
  if (!Number.isFinite(duration) || duration <= 0) duration = Number(options.durationMinutes) || 30
  const rangeStart = options.rangeStart || formatLocalDateTime(start || new Date())
  const rangeEnd = options.rangeEnd || formatLocalDateTime(addDays(toISO(parseDateTime(rangeStart) || new Date()), 7))
  const items = Array.isArray(busy) ? busy : []
  const filteredBusy = items.filter(item => {
    if (!item) return false
    const sameType = candidate?.id != null && String(item.id) === String(candidate.id) && (item.item_type || 'event') === (candidate.item_type || 'event')
    return !sameType
  })
  return findAvailableSlots({
    busy: filteredBusy,
    rangeStart,
    rangeEnd,
    durationMinutes: duration,
    ...options
  })
}
