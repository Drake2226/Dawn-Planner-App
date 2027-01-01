// Scheduling conflict detection shared by the UI warning dialog, saved task
// scheduling, external sync and the conflict dashboard. Pure module.
import { formatLocalDateTime, formatTimeLabel, isValidRange, minutesBetween, overlapMinutes, parseDateTime } from './time.js'

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 }

function toBool(value) {
  return Boolean(Number(value))
}

function isExternalSource(source) {
  return Boolean(source) && String(source) !== 'local' && String(source) !== 'dawn'
}

// Normalizes events, tasks and time blocks into a comparable calendar item.
export function normalizeCalendarItem(raw = {}, { defaultTaskMinutes = 30, calendarNames = {} } = {}) {
  const kind = String(raw.item_type || raw.itemType || raw.type || raw.kind || 'event')
  const id = String(raw.item_id ?? raw.id ?? '')
  const source = String(raw.source || (kind === 'task' ? 'local' : 'local'))
  const allDay = kind === 'task'
    ? (!raw.start_time && !raw.start_at && (raw.all_day === undefined || toBool(raw.all_day)))
    : toBool(raw.all_day)
  let startAt = raw.start_at || ''
  let endAt = raw.end_at || ''

  if (kind === 'task') {
    const date = String(raw.due_date || '').slice(0, 10)
    if (!allDay && date) {
      startAt = raw.start_at || `${date}T${String(raw.start_time || '00:00').slice(0, 5)}`
      if (raw.end_time) {
        endAt = `${date}T${String(raw.end_time).slice(0, 5)}`
      } else {
        const start = parseDateTime(startAt)
        endAt = start ? formatLocalDateTime(new Date(start.getTime() + defaultTaskMinutes * 60000)) : ''
      }
      const parsedStart = parseDateTime(startAt)
      const parsedEnd = parseDateTime(endAt)
      if (!parsedStart || !parsedEnd || parsedEnd.getTime() <= parsedStart.getTime()) {
        endAt = parsedStart ? formatLocalDateTime(new Date(parsedStart.getTime() + defaultTaskMinutes * 60000)) : ''
      }
    }
  }

  const status = String(raw.status || 'active').toLowerCase()
  const priority = String(raw.priority || '').toLowerCase()
  const isEvent = kind === 'event' || kind === 'external'
  const important =
    raw.important !== undefined
      ? Boolean(raw.important)
      : isEvent || (kind === 'task' && (priority === 'high' || priority === 'urgent'))

  const calendarId = raw.external_calendar_id ?? raw.calendar_id ?? raw.calendarId ?? null
  const occurrenceKey = String(raw.occurrence_key || raw.occurrenceKey || `${kind}:${id}`)
  const isRecurrenceInstance = Boolean(raw.is_recurrence_instance ?? raw.isRecurrenceInstance ?? raw.raw?.is_recurrence_instance)
  return {
    itemType: kind === 'external' ? 'event' : kind,
    id,
    itemKey: `${kind}:${id}${raw.occurrence_key || raw.occurrenceKey ? `:${occurrenceKey}` : ''}`,
    occurrenceKey,
    title: String(raw.title || 'Untitled').trim() || 'Untitled',
    start_at: startAt,
    end_at: endAt,
    all_day: allDay,
    source,
    isExternal: isExternalSource(source),
    calendarId,
    calendarName: raw.calendarName || raw.calendar_name || calendarNames[calendarId] || (isExternalSource(source) ? String(source) : ''),
    important,
    priority,
    status,
    isRecurrenceInstance,
    color: raw.color || '',
    category: raw.category || '',
    raw
  }
}

export function isSchedulable(item) {
  if (!item || item.all_day || !item.start_at) return false
  if (['completed', 'cancelled', 'skipped'].includes(String(item.status || '').toLowerCase())) return false
  return isValidRange(item.start_at, item.end_at)
}

function sameItem(a, b) {
  if (a.itemType !== b.itemType) return false
  if (String(a.id) !== String(b.id)) return false
  if (a.occurrenceKey && b.occurrenceKey) return a.occurrenceKey === b.occurrenceKey
  return true
}

function conflictReason(a, b) {
  if (a.isExternal || b.isExternal) return 'external_overlap'
  if (a.itemType === 'task' || b.itemType === 'task') return 'task_overlap'
  if (a.isRecurrenceInstance || b.isRecurrenceInstance || a.raw?.is_recurrence_instance || b.raw?.is_recurrence_instance) return 'recurring_overlap'
  return 'direct_overlap'
}

export function classifySeverity(a, b, overlap = 0) {
  if (overlap <= 0) return 'low'
  if (a.important && b.important) {
    // Direct overlap between important scheduled commitments is high; partial
    // overlap with a flexible task stays medium.
    return 'high'
  }
  return 'medium'
}

export function conflictFingerprint(conflict) {
  const first = [conflict.primary_item_type, conflict.primary_item_id, conflict.primary_occurrence_key || ''].join(':')
  const second = [conflict.secondary_item_type, conflict.secondary_item_id, conflict.secondary_occurrence_key || ''].join(':')
  const pair = [first, second].sort().join('|')
  return `${pair}|${conflict.reason}|${conflict.start_at}|${conflict.end_at}`
}

function buildPairConflict(a, b, { bufferMinutes = 0 } = {}) {
  if (!a || !b || sameItem(a, b)) return null
  if (!isSchedulable(a) || !isSchedulable(b)) return null
  const overlap = overlapMinutes(a.start_at, a.end_at, b.start_at, b.end_at)
  const aStart = parseDateTime(a.start_at)
  const aEnd = parseDateTime(a.end_at)
  const bStart = parseDateTime(b.start_at)
  const bEnd = parseDateTime(b.end_at)
  if (!aStart || !aEnd || !bStart || !bEnd) return null

  if (overlap > 0) {
    const startAt = aStart > bStart ? a.start_at : b.start_at
    const endAt = aEnd < bEnd ? a.end_at : b.end_at
    const severity = classifySeverity(a, b, overlap)
    const reason = conflictReason(a, b)
    const startLabel = formatLocalDateTime(new Date(Math.max(aStart.getTime(), bStart.getTime())))
    const endLabel = formatLocalDateTime(new Date(Math.min(aEnd.getTime(), bEnd.getTime())))
    const explanation = `${a.title} and ${b.title} overlap by ${overlap} minute${overlap === 1 ? '' : 's'} (${formatTimeLabel(startLabel)}–${formatTimeLabel(endLabel)}).`
    const base = {
      primary_item_type: a.itemType,
      primary_item_id: a.id,
      primary_occurrence_key: a.occurrenceKey === `${a.itemType}:${a.id}` ? '' : a.occurrenceKey,
      primary_title: a.title,
      primary_source: a.source,
      secondary_item_type: b.itemType,
      secondary_item_id: b.id,
      secondary_occurrence_key: b.occurrenceKey === `${b.itemType}:${b.id}` ? '' : b.occurrenceKey,
      secondary_title: b.title,
      secondary_source: b.source,
      start_at: formatLocalDateTime(aStart > bStart ? aStart : bStart) || startAt,
      end_at: formatLocalDateTime(aEnd < bEnd ? aEnd : bEnd) || endAt,
      overlap_minutes: overlap,
      gap_minutes: 0,
      severity,
      reason,
      explanation
    }
    return { ...base, fingerprint: conflictFingerprint(base) }
  }

  if (bufferMinutes > 0 && a.important && b.important) {
    let gap = 0
    if (aEnd.getTime() <= bStart.getTime()) gap = minutesBetween(aEnd, bStart)
    else if (bEnd.getTime() <= aStart.getTime()) gap = minutesBetween(bEnd, aStart)
    if (gap > 0 && gap < bufferMinutes) {
      const base = {
        primary_item_type: a.itemType,
        primary_item_id: a.id,
        primary_occurrence_key: a.occurrenceKey === `${a.itemType}:${a.id}` ? '' : a.occurrenceKey,
        primary_title: a.title,
        primary_source: a.source,
        secondary_item_type: b.itemType,
        secondary_item_id: b.id,
        secondary_occurrence_key: b.occurrenceKey === `${b.itemType}:${b.id}` ? '' : b.occurrenceKey,
        secondary_title: b.title,
        secondary_source: b.source,
        start_at: aStart <= bStart ? a.start_at : b.start_at,
        end_at: aStart <= bStart ? b.end_at : a.end_at,
        overlap_minutes: 0,
        gap_minutes: gap,
        severity: 'low',
        reason: 'short_transition',
        explanation: `${a.title} and ${b.title} are only ${gap} minute${gap === 1 ? '' : 's'} apart; your buffer is ${bufferMinutes} minutes.`
      }
      return { ...base, fingerprint: conflictFingerprint(base) }
    }
  }
  return null
}

// Compares a candidate (event/task/block) against every existing item.
export function detectConflicts(candidate, items = [], options = {}) {
  const normalizedCandidate = normalizeCalendarItem(candidate, options)
  if (!isSchedulable(normalizedCandidate)) return []
  const normalizedItems = (items || []).map(item => normalizeCalendarItem(item, options))
  const results = []
  for (const other of normalizedItems) {
    const conflict = buildPairConflict(normalizedCandidate, other, options)
    if (conflict) results.push(conflict)
  }
  return results.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.start_at.localeCompare(b.start_at) ||
      a.fingerprint.localeCompare(b.fingerprint)
  )
}

// Whole-calendar conflict scan (pairs checked once).
export function detectAllConflicts(items = [], options = {}) {
  const normalized = (items || []).map(item => normalizeCalendarItem(item, options))
  const results = []
  const seen = new Set()
  for (let i = 0; i < normalized.length; i += 1) {
    for (let j = i + 1; j < normalized.length; j += 1) {
      const conflict = buildPairConflict(normalized[i], normalized[j], options)
      if (!conflict || seen.has(conflict.fingerprint)) continue
      seen.add(conflict.fingerprint)
      results.push(conflict)
    }
  }
  return results.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.start_at.localeCompare(b.start_at) ||
      a.fingerprint.localeCompare(b.fingerprint)
  )
}

export function conflictSummary(conflicts = [], todayISO = '') {
  const today = String(todayISO || '')
  const summary = {
    total: conflicts.length,
    upcoming: 0,
    highPriority: 0,
    resolved: 0,
    unresolved: 0,
    dismissed: 0,
    bySeverity: { high: 0, medium: 0, low: 0 },
    bySource: {}
  }
  for (const conflict of conflicts) {
    const status = conflict.status || 'open'
    if (status === 'resolved') summary.resolved += 1
    else if (status === 'dismissed') summary.dismissed += 1
    else summary.unresolved += 1
    if (conflict.severity === 'high') summary.highPriority += 1
    if (summary.bySeverity[conflict.severity] !== undefined) summary.bySeverity[conflict.severity] += 1
    if (today && String(conflict.end_at || conflict.start_at || '').slice(0, 10) >= today) summary.upcoming += 1
    const sources = [conflict.primary_source, conflict.secondary_source].filter(Boolean)
    if (sources.some(source => source !== 'local') && conflict.primary_source !== conflict.secondary_source) {
      const external = sources.find(source => source !== 'local') || 'external'
      summary.bySource[external] = (summary.bySource[external] || 0) + 1
    } else {
      summary.bySource.local = (summary.bySource.local || 0) + 1
    }
  }
  return summary
}

export function conflictSeverityLabel(severity) {
  if (severity === 'high') return 'High priority'
  if (severity === 'medium') return 'Medium'
  return 'Low'
}
