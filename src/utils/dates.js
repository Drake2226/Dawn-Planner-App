const pad = value => String(value).padStart(2, '0')

export function toISO(date) {
  const d = date instanceof Date ? date : new Date(date)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function todayISO() {
  return toISO(new Date())
}

export function parseISO(iso) {
  if (iso instanceof Date) return new Date(iso.getFullYear(), iso.getMonth(), iso.getDate(), 12)
  const [year, month, day] = String(iso || '').slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return new Date(NaN)
  return new Date(year, month - 1, day, 12, 0, 0, 0)
}

export function isValidISO(iso) {
  const text = String(iso || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const [year, month, day] = text.split('-').map(Number)
  const parsed = new Date(year, month - 1, day, 12)
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day
}

export function addDays(iso, amount) {
  const d = parseISO(iso)
  d.setDate(d.getDate() + amount)
  return toISO(d)
}

export function addMonths(iso, amount) {
  const d = parseISO(iso)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + amount)
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, lastDay))
  return toISO(d)
}

export function addYears(iso, amount) {
  const d = parseISO(iso)
  const day = d.getDate()
  d.setDate(1)
  d.setFullYear(d.getFullYear() + amount)
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, lastDay))
  return toISO(d)
}

export function diffDays(fromISO, toISOValue) {
  const a = parseISO(fromISO)
  const b = parseISO(toISOValue)
  return Math.round((b.getTime() - a.getTime()) / 86400000)
}

export function dayOfWeek(iso) {
  return parseISO(iso).getDay()
}

export function startOfWeek(iso, weekStart = 1) {
  const offset = (dayOfWeek(iso) - Number(weekStart) + 7) % 7
  return addDays(iso, -offset)
}

export function endOfWeek(iso, weekStart = 1) {
  return addDays(startOfWeek(iso, weekStart), 6)
}

export function getWeekDays(startISO) {
  return Array.from({ length: 7 }, (_, index) => addDays(startISO, index))
}

export function startOfMonth(iso) {
  return `${String(iso).slice(0, 7)}-01`
}

export function endOfMonth(iso) {
  const [year, month] = String(iso).split('-').map(Number)
  return toISO(new Date(year, month, 0, 12))
}

export function monthKey(iso) {
  return String(iso).slice(0, 7)
}

export function shiftMonth(month, amount) {
  return monthKey(addMonths(`${month}-01`, amount))
}

export function buildMonthGrid(year, monthIndex, weekStart = 1) {
  const firstISO = toISO(new Date(year, monthIndex, 1, 12))
  const gridStart = startOfWeek(firstISO, weekStart)
  const today = todayISO()

  return Array.from({ length: 42 }, (_, index) => {
    const iso = addDays(gridStart, index)
    const d = parseISO(iso)
    return {
      iso,
      day: d.getDate(),
      inMonth: d.getMonth() === monthIndex,
      isToday: iso === today,
      weekday: d.getDay()
    }
  })
}

export function datesInRange(startISO, endISO) {
  if (!isValidISO(startISO) || !isValidISO(endISO)) return []
  const total = diffDays(startISO, endISO)
  if (total < 0) return []
  return Array.from({ length: total + 1 }, (_, index) => addDays(startISO, index))
}

export function monthDates(year, monthIndex) {
  const last = new Date(year, monthIndex + 1, 0).getDate()
  return Array.from({ length: last }, (_, index) => toISO(new Date(year, monthIndex, index + 1, 12)))
}

export function advanceByRecurrence(isoDate, recurrence) {
  if (!isValidISO(isoDate)) return isoDate
  switch (recurrence) {
    case 'daily':
      return addDays(isoDate, 1)
    case 'weekdays': {
      let next = addDays(isoDate, 1)
      while ([0, 6].includes(dayOfWeek(next))) next = addDays(next, 1)
      return next
    }
    case 'weekly':
      return addDays(isoDate, 7)
    case 'monthly':
      return addMonths(isoDate, 1)
    case 'yearly':
      return addYears(isoDate, 1)
    default:
      return isoDate
  }
}

export function combineDateTime(dateISO, timeHHMM) {
  if (!dateISO) return ''
  if (!timeHHMM) return dateISO
  return `${dateISO}T${String(timeHHMM).slice(0, 5)}`
}

export function parseLocalDateTime(value) {
  if (!value) return null
  if (value instanceof Date) return value
  const text = String(value)
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/)
  if (!match) {
    const parsed = new Date(text)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4] || 0), Number(match[5] || 0), 0, 0)
}

export function toLocalDateTimeInput(date = new Date()) {
  return `${toISO(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function minutesSinceMidnight(timeHHMM) {
  if (!timeHHMM) return null
  const [hours, minutes] = String(timeHHMM).split(':').map(Number)
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null
  return hours * 60 + minutes
}

export function formatTime(timeHHMM, timeFormat = '12h') {
  if (!timeHHMM) return ''
  const text = String(timeHHMM)
  const localMatch = text.match(/T(\d{2}):(\d{2})/)
  const [hours, minutes] = localMatch
    ? [Number(localMatch[1]), Number(localMatch[2])]
    : text.split(':').map(Number)
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return ''
  if (timeFormat === '24h') return `${pad(hours)}:${pad(minutes)}`
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour12 = hours % 12 === 0 ? 12 : hours % 12
  return `${hour12}:${pad(minutes)} ${suffix}`
}

export function formatDisplayDate(iso, dateFormat = 'DD/MM/YYYY') {
  if (!iso) return ''
  const d = parseISO(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const day = String(d.getDate())
  const dd = pad(d.getDate())
  const mm = pad(d.getMonth() + 1)
  const yyyy = d.getFullYear()
  switch (dateFormat) {
    case 'MM/DD/YYYY':
      return `${mm}/${dd}/${yyyy}`
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`
    case 'D MMM YYYY':
      return `${day} ${d.toLocaleDateString('en-US', { month: 'short' })} ${yyyy}`
    case 'DD/MM/YYYY':
    default:
      return `${dd}/${mm}/${yyyy}`
  }
}

export function formatDateRange(startISO, endISO, dateFormat = 'DD/MM/YYYY') {
  const start = formatDisplayDate(startISO, dateFormat)
  const end = formatDisplayDate(endISO, dateFormat)
  if (start && end) return `${start} – ${end}`
  return start || end
}

export function formatMonthLabel(monthValue, style = 'long') {
  const text = String(monthValue || '')
  const d = parseISO(`${text}-01`)
  if (Number.isNaN(d.getTime())) return text
  return d.toLocaleDateString('en-US', {
    month: style === 'short' ? 'short' : 'long',
    year: 'numeric'
  })
}

export function formatLongDate(iso, includeWeekday = true) {
  const d = parseISO(iso)
  if (Number.isNaN(d.getTime())) return ''
  const options = includeWeekday
    ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
    : { day: 'numeric', month: 'long', year: 'numeric' }
  return d.toLocaleDateString('en-US', options)
}

export function formatShortWeekday(iso) {
  return parseISO(iso).toLocaleDateString('en-US', { weekday: 'short' })
}

export function formatShortDate(iso) {
  const d = parseISO(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
}

export function formatRelativeDay(iso, today = todayISO()) {
  const distance = diffDays(today, iso)
  if (distance === 0) return 'Today'
  if (distance === 1) return 'Tomorrow'
  if (distance === -1) return 'Yesterday'
  return formatShortDate(iso)
}

export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0))
  const hours = Math.floor(total / 60)
  const mins = total % 60
  if (hours && mins) return `${hours}h ${mins}m`
  if (hours) return `${hours}h`
  return `${mins}m`
}

export function longDateLabel(month, year) {
  return new Date(year, month, 1, 12).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export function greeting(date = new Date()) {
  const hour = date.getHours()
  if (hour < 5) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  if (hour < 22) return 'Good evening'
  return 'Good night'
}

export function currentTimeHHMM(date = new Date()) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function isPastDateTime(value, now = new Date()) {
  const d = parseLocalDateTime(value)
  return d ? d.getTime() <= now.getTime() : false
}

export function formatTimestamp(value, dateFormat = 'DD/MM/YYYY', timeFormat = '12h') {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${formatDisplayDate(toISO(d), dateFormat)} · ${formatTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`, timeFormat)}`
}

export function sleepDurationMinutes(bedtime, wakeTime) {
  const bed = minutesSinceMidnight(bedtime)
  const wake = minutesSinceMidnight(wakeTime)
  if (bed === null || wake === null) return 0
  let duration = wake - bed
  if (duration <= 0) duration += 24 * 60
  return duration
}
