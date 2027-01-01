// RFC 5545 iCalendar import/export used for ICS feeds, file import/export and
// compatible Apple/Google/Outlook calendars. Pure module with no DOM/network.
import { addDays, toISO } from '../dates.js'
import { formatLocalDateTime, localDateOf, parseDateTime } from './time.js'
import { parseRRule, recurrenceToRRule, rruleToRecurrence } from './recurrence.js'

const pad = value => String(value).padStart(2, '0')

export function unfoldIcs(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
    .map(line => line.trimEnd())
    .filter(line => line.length > 0)
}

export function unescapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
}

export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function parseContentLine(line) {
  const colonIndex = line.indexOf(':')
  if (colonIndex < 0) return null
  const head = line.slice(0, colonIndex)
  const value = line.slice(colonIndex + 1)
  const headParts = head.split(';')
  const name = headParts.shift().toUpperCase()
  const params = {}
  for (const part of headParts) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    const key = part.slice(0, eq).toUpperCase()
    let paramValue = part.slice(eq + 1)
    if (paramValue.startsWith('"') && paramValue.endsWith('"')) paramValue = paramValue.slice(1, -1)
    params[key] = paramValue
  }
  return { name, params, value }
}

function timeZoneOffsetMs(date, timeZone) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
    const parts = {}
    for (const part of formatter.formatToParts(date)) {
      if (part.type !== 'literal') parts[part.type] = Number(part.value)
    }
    const asUTC = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour === 24 ? 0 : parts.hour,
      parts.minute,
      parts.second
    )
    return asUTC - date.getTime()
  } catch {
    return null
  }
}

function zonedWallToLocal(wall, timeZone) {
  if (!timeZone) return null
  const UTC = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second || 0)
  let offset = timeZoneOffsetMs(new Date(UTC), timeZone)
  if (offset === null) return null
  let instant = UTC - offset
  const secondOffset = timeZoneOffsetMs(new Date(instant), timeZone)
  if (secondOffset !== null && secondOffset !== offset) instant = UTC - secondOffset
  const local = new Date(instant)
  return Number.isNaN(local.getTime()) ? null : local
}

// Parses an iCalendar date/date-time value into local wall-clock fields.
export function parseIcsDate(value, params = {}) {
  const text = String(value || '').trim()
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(text)
  if (dateOnly || String(params.VALUE || '').toUpperCase() === 'DATE') {
    const match = dateOnly || /^(\d{4})(\d{2})(\d{2})/.exec(text)
    if (!match) return null
    const date = `${match[1]}-${match[2]}-${match[3]}`
    return { allDay: true, date, local: `${date}T00:00` }
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(text)
  if (!match) return null
  const wall = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6] || 0)
  }
  let local
  if (match[7]) {
    local = new Date(Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second))
  } else if (params.TZID) {
    local = zonedWallToLocal(wall, params.TZID)
  }
  if (!local) {
    local = new Date(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)
  }
  const date = toISO(local)
  return {
    allDay: false,
    date,
    local: `${date}T${pad(local.getHours())}:${pad(local.getMinutes())}`
  }
}

export function parseIcsDuration(value) {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(value || '').trim())
  if (!match) return 0
  const sign = match[1] === '-' ? -1 : 1
  const weeks = Number(match[2] || 0)
  const days = Number(match[3] || 0)
  const hours = Number(match[4] || 0)
  const minutes = Number(match[5] || 0)
  const seconds = Number(match[6] || 0)
  return sign * (weeks * 7 * 1440 + days * 1440 + hours * 60 + minutes + Math.round(seconds / 60))
}

function parseExdates(value, params) {
  const dates = []
  for (const chunk of String(value || '').split(',')) {
    const parsed = parseIcsDate(chunk.trim(), params)
    if (parsed) dates.push(parsed.date)
  }
  return dates
}

// Parses an iCalendar string into normalized events. Master events include
// `overrides` for EXDATEs and RECURRENCE-ID exceptions.
export function parseIcs(text) {
  const lines = unfoldIcs(text)
  const result = { calendarName: '', events: [], skipped: 0 }
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    index += 1
    if (/^X-WR-CALNAME/i.test(line)) {
      const parsed = parseContentLine(line)
      if (parsed) result.calendarName = unescapeIcsText(parsed.value)
      continue
    }
    if (!/^BEGIN:VEVENT$/i.test(line)) continue
    const properties = []
    let alarmDepth = 0
    while (index < lines.length) {
      const current = lines[index]
      index += 1
      if (/^BEGIN:VALARM$/i.test(current)) {
        alarmDepth += 1
        continue
      }
      if (/^END:VALARM$/i.test(current)) {
        alarmDepth = Math.max(0, alarmDepth - 1)
        continue
      }
      if (/^END:VEVENT$/i.test(current)) break
      if (alarmDepth > 0) continue
      const parsed = parseContentLine(current)
      if (parsed) properties.push(parsed)
    }

    const legacy = parseLegacyEvent(properties)
    if (legacy) result.events.push(legacy)
    else result.skipped += 1
  }
  return attachIcsExceptions(result)
}

function parseLegacyEvent(properties) {
  const get = name => properties.find(prop => prop.name === name)
  const getAll = name => properties.filter(prop => prop.name === name)
  const dtstartProp = get('DTSTART')
  if (!dtstartProp) return null
  const start = parseIcsDate(dtstartProp.value, dtstartProp.params)
  if (!start) return null
  const dtendProp = get('DTEND')
  const durationProp = get('DURATION')
  let endLocal = ''
  if (dtendProp) {
    const end = parseIcsDate(dtendProp.value, dtendProp.params)
    if (end) {
      if (start.allDay) {
        const startDate = start.date
        let endDate = end.date
        if (endDate > startDate) endDate = addDays(endDate, -1)
        if (endDate < startDate) endDate = startDate
        endLocal = `${endDate}T23:59`
      } else {
        endLocal = end.local
      }
    }
  }
  if (!endLocal && durationProp) {
    const minutes = parseIcsDuration(durationProp.value)
    if (minutes > 0) {
      const startDate = parseDateTime(start.local)
      endLocal = start.allDay
        ? `${addDays(start.date, Math.max(0, Math.ceil(minutes / 1440) - 1))}T23:59`
        : formatLocalDateTime(new Date(startDate.getTime() + minutes * 60000))
    }
  }
  if (!endLocal) {
    endLocal = start.allDay
      ? `${start.date}T23:59`
      : formatLocalDateTime(new Date(parseDateTime(start.local).getTime() + 60 * 60000))
  }
  if (start.allDay && endLocal <= start.local) endLocal = `${start.date}T23:59`
  if (!start.allDay && endLocal <= start.local) {
    endLocal = formatLocalDateTime(new Date(parseDateTime(start.local).getTime() + 60 * 60000))
  }

  const rruleProp = get('RRULE')
  const rrule = rruleProp ? String(rruleProp.value || '').trim() : ''
  const exdates = []
  for (const exdateProp of getAll('EXDATE')) {
    exdates.push(...parseExdates(exdateProp.value, exdateProp.params))
  }
  const recurrenceIdProp = get('RECURRENCE-ID')
  let recurrenceId = null
  let recurrenceDate = ''
  if (recurrenceIdProp) {
    recurrenceId = String(recurrenceIdProp.value || '').trim()
    const parsedRecurrence = parseIcsDate(recurrenceIdProp.value, recurrenceIdProp.params)
    recurrenceDate = parsedRecurrence ? parsedRecurrence.date : ''
  }
  const status = String(get('STATUS')?.value || '').trim().toUpperCase()
  return {
    uid: String(get('UID')?.value || '').trim(),
    title: unescapeIcsText(get('SUMMARY')?.value || '').trim() || 'Untitled event',
    description: unescapeIcsText(get('DESCRIPTION')?.value || '').trim(),
    location: unescapeIcsText(get('LOCATION')?.value || '').trim(),
    start_at: start.local,
    end_at: endLocal,
    all_day: start.allDay ? 1 : 0,
    recurrence: rrule ? rruleToRecurrence(rrule) : 'none',
    external_rrule: rrule,
    status,
    sequence: Number(get('SEQUENCE')?.value || 0) || 0,
    exdates,
    recurrence_id: recurrenceId,
    recurrence_date: recurrenceDate
  }
}

function attachIcsExceptions(parsed) {
  const masters = new Map()
  const exceptions = []
  for (const event of parsed.events) {
    if (event.recurrence_id) exceptions.push(event)
    else if (event.uid && !masters.has(event.uid)) masters.set(event.uid, event)
  }
  const standalone = []
  const masterByUid = new Map()
  for (const [uid, master] of masters.entries()) {
    const overrides = []
    const cancelled = new Set(master.exdates || [])
    for (const date of cancelled) {
      overrides.push({ occurrence_date: date, is_cancelled: 1 })
    }
    for (const exception of exceptions.filter(item => item.uid === uid)) {
      const occurrenceDate = exception.recurrence_date || localDateOf(exception.start_at)
      const exists = overrides.find(item => item.occurrence_date === occurrenceDate)
      const override = {
        occurrence_date: occurrenceDate,
        is_cancelled: exception.status === 'CANCELLED' ? 1 : 0,
        override_start_at: exception.start_at,
        override_end_at: exception.end_at,
        override_title: exception.title,
        override_description: exception.description,
        override_location: exception.location,
        external_recurrence_id: exception.recurrence_id || ''
      }
      if (exists) Object.assign(exists, override)
      else overrides.push(override)
    }
    const clean = { ...master }
    delete clean.exdates
    clean.overrides = overrides
    masterByUid.set(uid, clean)
  }
  for (const exception of exceptions) {
    if (exception.uid && masterByUid.has(exception.uid)) continue
    if (exception.status === 'CANCELLED') continue
    const clean = { ...exception }
    delete clean.exdates
    clean.recurrence = 'none'
    clean.external_rrule = ''
    clean.overrides = []
    standalone.push(clean)
  }
  const events = [...masterByUid.values(), ...standalone]
  return {
    calendarName: parsed.calendarName,
    events,
    skipped: parsed.skipped
  }
}

function compactDate(localDateTime) {
  const date = String(localDateTime || '')
  return date.slice(0, 10).replace(/-/g, '')
}

function compactLocalDateTime(localDateTime) {
  const date = String(localDateTime || '').slice(0, 10).replace(/-/g, '')
  const time = String(localDateTime || '').slice(11, 16).replace(':', '')
  return `${date}T${time}00`
}

function compactUtc(date) {
  const d = date instanceof Date ? date : new Date(date)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(
    d.getUTCMinutes()
  )}${pad(d.getUTCSeconds())}Z`
}

export function foldIcsLine(line) {
  const text = String(line)
  if (text.length <= 73) return text
  const chunks = []
  let remaining = text
  while (remaining.length > 73) {
    chunks.push(remaining.slice(0, 73))
    remaining = remaining.slice(73)
  }
  chunks.push(remaining)
  return chunks.join('\r\n ')
}

// Builds a VCALENDAR string for the provided Dawn Planner events.
export function buildIcs(events = [], { calendarName = 'Dawn Planner', now = new Date() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Dawn Planner//Calendar//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`
  ]
  const stamp = compactUtc(now)
  events.forEach((event, index) => {
    if (!event) return
    const allDay = Boolean(Number(event.all_day))
    const uid = event.external_uid || event.uid || `dawn-event-${event.id ?? index}@dawnplanner.local`
    const rrule = event.external_rrule || recurrenceToRRule(event.recurrence)
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${escapeIcsText(uid)}`)
    lines.push(`DTSTAMP:${stamp}`)
    if (allDay) {
      const startDate = String(event.start_at || '').slice(0, 10)
      const endDate = addDays(String(event.end_at || event.start_at || '').slice(0, 10), 1)
      lines.push(`DTSTART;VALUE=DATE:${compactDate(startDate)}`)
      lines.push(`DTEND;VALUE=DATE:${compactDate(endDate > startDate ? endDate : addDays(startDate, 1))}`)
    } else {
      lines.push(`DTSTART:${compactLocalDateTime(event.start_at)}`)
      lines.push(`DTEND:${compactLocalDateTime(event.end_at)}`)
    }
    lines.push(`SUMMARY:${escapeIcsText(event.title || 'Untitled event')}`)
    if (event.description) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`)
    if (event.location) lines.push(`LOCATION:${escapeIcsText(event.location)}`)
    if (rrule && !allDay) lines.push(`RRULE:${rrule}`)
    else if (rrule && allDay) lines.push(`RRULE:${rrule}`)
    if (String(event.status || '').toLowerCase() === 'cancelled') lines.push('STATUS:CANCELLED')
    lines.push('END:VEVENT')
  })
  lines.push('END:VCALENDAR')
  return lines.map(foldIcsLine).join('\r\n') + '\r\n'
}

export function summarizeIcs(parsed) {
  const events = Array.isArray(parsed?.events) ? parsed.events : []
  return {
    calendarName: parsed?.calendarName || '',
    total: events.length,
    recurring: events.filter(event => event.recurrence && event.recurrence !== 'none').length,
    skipped: Number(parsed?.skipped) || 0
  }
}

export { parseRRule }
