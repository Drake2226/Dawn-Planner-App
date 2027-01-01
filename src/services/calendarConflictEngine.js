// Conflict detection persistence for Batch 7. Collects events (with recurrence
// overrides), scheduled tasks and time blocks from the database, detects
// overlaps/buffer warnings with pure rules, persists them and tracks
// resolution history. Injected adapter: { query, run, insert, transaction }.

import { addDays, toISO } from '../utils/dates.js'
import { localDateOf, parseDateTime, formatLocalDateTime } from '../utils/calendar/time.js'
import { expandOccurrences } from '../utils/calendar/recurrence.js'
import {
  detectAllConflicts,
  detectConflicts,
  normalizeCalendarItem,
  conflictSummary
} from '../utils/calendar/conflicts.js'

function toInt(value, fallback = 0) {
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? number : fallback
}

function isoNow(now) {
  const date = now instanceof Date ? now : (now ? new Date(now) : new Date())
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function cleanText(value, max = 200) {
  return String(value ?? '').trim().slice(0, max)
}

function datePart(value, fallback = '') {
  return String(value || fallback || '').slice(0, 10)
}

function defaultRange(options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const today = toISO(now)
  const start = options.rangeStart ? datePart(options.rangeStart) : today
  const end = options.rangeEnd ? datePart(options.rangeEnd) : addDays(today, 30)
  return { start: start || today, end: end || addDays(today, 30) }
}

async function calendarNameMap(adapter) {
  try {
    const rows = await adapter.query('SELECT id, name, account_id FROM external_calendars')
    const map = {}
    for (const row of rows) map[Number(row.id)] = row.name || 'External calendar'
    return map
  } catch {
    return {}
  }
}

// Expands time block recurrences similarly to TimeBlockService.
function expandBlocks(blocks, rangeStartDateStr, rangeEndDateStr) {
  const results = []
  for (const block of blocks) {
    const rule = String(block.recurrence_rule || 'none')
    if (rule === 'none' || !rule) {
      results.push({ ...block, item_type: 'time_block', occurrence_key: `time_block:${block.id}` })
      continue
    }
    const baseStart = parseDateTime(block.start_at)
    const baseEnd = parseDateTime(block.end_at)
    if (!baseStart || !baseEnd) continue
    const durationMs = Math.max(0, baseEnd.getTime() - baseStart.getTime())
    const timePart = formatLocalDateTime(baseStart).slice(11, 16)
    let cursor = toISO(baseStart)
    let guard = 0
    while (cursor <= rangeEndDateStr && guard < 800) {
      guard += 1
      const dateObj = new Date(`${cursor}T${timePart}:00`)
      if (rangeEndDateStr >= cursor && `${cursor}T23:59` >= `${rangeStartDateStr}T00:00`) {
        if (rule === 'weekdays' && [0, 6].includes(dateObj.getDay())) {
          // skip weekend occurrence
        } else {
          const start = formatLocalDateTime(dateObj)
          const end = formatLocalDateTime(new Date(dateObj.getTime() + durationMs))
          if (end >= `${rangeStartDateStr}T00:00` && start <= `${rangeEndDateStr}T23:59`) {
            results.push({
              ...block,
              item_type: 'time_block',
              start_at: start,
              end_at: end,
              occurrence_key: `time_block:${block.id}::${cursor}`,
              is_recurrence_instance: cursor !== toISO(baseStart)
            })
          }
        }
      }
      if (rule === 'daily') cursor = addDays(cursor, 1)
      else if (rule === 'weekly') cursor = addDays(cursor, 7)
      else if (rule === 'weekdays') {
        cursor = addDays(cursor, 1)
      } else cursor = addDays(cursor, 1)
    }
  }
  return results
}

// Collects normalized calendar items in [rangeStart, rangeEnd] (date or
// datetime). Includes recurring event occurrences with overrides, scheduled
// tasks and time blocks.
export async function collectCalendarItems(adapter, options = {}) {
  const { start, end } = defaultRange(options)
  const rangeStart = `${start}T00:00`
  const rangeEnd = `${end}T23:59:59`
  const items = []

  // Events + recurrence overrides.
  const events = await adapter.query(
    "SELECT * FROM events WHERE start_at <= ? AND (recurrence != 'none' OR (external_rrule IS NOT NULL AND external_rrule != '') OR end_at >= ?)",
    [rangeEnd, rangeStart]
  )
  let overrides = []
  try {
    overrides = await adapter.query('SELECT * FROM event_recurrence_overrides')
  } catch {
    overrides = []
  }
  const names = await calendarNameMap(adapter)
  const occurrences = expandOccurrences(events, overrides, start, end)
  const eventIds = new Set(occurrences.map(item => Number(item.id)))
  for (const occurrence of occurrences) {
    const id = Number(occurrence.id)
    const calendarId = occurrence.external_calendar_id ? Number(occurrence.external_calendar_id) : null
    const source = occurrence.source || 'local'
    items.push({
      item_type: 'event',
      id,
      title: occurrence.title,
      start_at: occurrence.start_at,
      end_at: occurrence.end_at,
      all_day: Number(occurrence.all_day) ? 1 : 0,
      source,
      external_calendar_id: calendarId,
      calendar_name: calendarId ? (names[calendarId] || '') : '',
      color: occurrence.color,
      category: occurrence.category,
      status: 'active',
      occurrence_key: occurrence.occurrence_key || `event:${id}`,
      is_recurrence_instance: Boolean(occurrence.is_recurrence_instance),
      recurrence: occurrence.recurrence,
      priority: '',
      raw_event: occurrence
    })
  }

  // Scheduled tasks inside the range (deadlines/all-day handled separately).
  try {
    const tasks = await adapter.query(
      `SELECT * FROM tasks
       WHERE due_date >= ? AND due_date <= ?
         AND status NOT IN ('completed', 'cancelled')
         AND (start_time IS NOT NULL AND start_time != '' OR start_at IS NOT NULL)
       ORDER BY due_date ASC, id ASC`,
      [start, end]
    )
    for (const task of tasks) {
      items.push({
        item_type: 'task',
        id: Number(task.id),
        title: task.title,
        due_date: task.due_date,
        start_time: task.start_time,
        end_time: task.end_time,
        start_at: task.start_at || '',
        end_at: task.end_at || '',
        all_day: 0,
        source: 'local',
        priority: task.priority,
        status: task.status,
        category: task.category,
        color: task.color
      })
    }
  } catch {
    // Isolated databases may not have a tasks table.
  }

  // Time blocks.
  try {
    const blocks = await adapter.query(
      `SELECT * FROM task_time_blocks
       WHERE status NOT IN ('completed', 'skipped', 'cancelled')
         AND start_at <= ? AND (recurrence_rule != 'none' OR end_at >= ?)`,
      [rangeEnd, rangeStart]
    )
    items.push(...expandBlocks(blocks, start, end))
  } catch {
    // Isolated databases may not have a task_time_blocks table.
  }

  return items
}

export async function previewCandidateConflicts(adapter, candidate = {}, options = {}) {
  const normalized = normalizeCalendarItem(candidate, options)
  if (!normalized.start_at || !normalized.end_at) return []
  const startDate = datePart(normalized.start_at)
  const endDate = datePart(normalized.end_at) || startDate
  const raw = candidate || {}
  const repeatingEvent = normalized.itemType === 'event' &&
    (String(raw.recurrence || 'none') !== 'none' || String(raw.external_rrule || '') !== '')
  const horizonEnd = options.recurrenceHorizonEnd || addDays(startDate, 30)
  const rangeStart = options.rangeStart || addDays(startDate, -2)
  const rangeEnd = options.rangeEnd || (repeatingEvent ? horizonEnd : addDays(endDate, 7))
  const items = await collectCalendarItems(adapter, {
    rangeStart,
    rangeEnd,
    now: options.now
  })
  const calendarNames = await calendarNameMap(adapter)

  // Build candidate occurrences so existing events use the same occurrence key
  // format as collectCalendarItems (id::date) and recurring events assess their
  // upcoming individual occurrences (with exceptions applied).
  const baseCandidateKey = normalized.id
    ? `${normalized.id}::${datePart(normalized.start_at)}`
    : ''
  let candidates
  if (repeatingEvent) {
    const candidateBaseId = normalized.id || '__candidate__'
    const candidateEvent = {
      id: candidateBaseId,
      title: normalized.title,
      description: raw.description || '',
      location: raw.location || '',
      start_at: raw.start_at || normalized.start_at,
      end_at: raw.end_at || normalized.end_at,
      all_day: normalized.all_day ? 1 : 0,
      recurrence: raw.recurrence || 'none',
      external_rrule: raw.external_rrule || ''
    }
    const occurrences = expandOccurrences(
      [candidateEvent],
      Array.isArray(raw.overrides) ? raw.overrides : [],
      startDate,
      horizonEnd
    )
    candidates = occurrences.map(occurrence => normalizeCalendarItem({
      ...raw,
      id: candidateBaseId,
      start_at: occurrence.start_at,
      end_at: occurrence.end_at,
      all_day: occurrence.all_day,
      occurrence_key: occurrence.occurrence_key,
      is_recurrence_instance: Boolean(occurrence.is_recurrence_instance)
    }, options))
    if (!candidates.length) {
      candidates = [normalizeCalendarItem({ ...raw, occurrence_key: baseCandidateKey || undefined }, options)]
    }
  } else {
    candidates = [normalizeCalendarItem({
      ...raw,
      occurrence_key: baseCandidateKey || raw.occurrence_key
    }, options)]
  }

  const candidateType = normalized.itemType
  const candidateId = normalized.id ? String(normalized.id) : ''
  const filtered = items.filter(item => {
    if (String(item.item_type) !== candidateType) return true
    if (!candidateId || String(item.id) !== candidateId) return true
    // Editing excludes the whole event (all occurrences) from conflicting with itself.
    return false
  })

  const seen = new Set()
  const results = []
  const maxConflicts = Math.max(1, toInt(options.maxConflicts, 20))
  for (const occurrence of candidates) {
    if (!occurrence.start_at || !occurrence.end_at) continue
    const occurrenceRangeItems = filtered
    const found = detectConflicts(occurrence, occurrenceRangeItems, {
      ...options,
      calendarNames
    })
    for (const conflict of found) {
      if (seen.has(conflict.fingerprint)) continue
      seen.add(conflict.fingerprint)
      results.push(conflict)
      if (results.length >= maxConflicts) break
    }
    if (results.length >= maxConflicts) break
  }
  const order = { high: 0, medium: 1, low: 2 }
  return results.sort(
    (a, b) =>
      order[a.severity] - order[b.severity] ||
      a.start_at.localeCompare(b.start_at) ||
      a.fingerprint.localeCompare(b.fingerprint)
  )
}

function conflictRow(conflict, nowISO, status = 'open') {
  return {
    fingerprint: conflict.fingerprint,
    primary_item_type: conflict.primary_item_type,
    primary_item_id: String(conflict.primary_item_id),
    primary_occurrence_key: conflict.primary_occurrence_key || '',
    primary_title: cleanText(conflict.primary_title, 160),
    primary_source: conflict.primary_source || 'local',
    secondary_item_type: conflict.secondary_item_type,
    secondary_item_id: String(conflict.secondary_item_id),
    secondary_occurrence_key: conflict.secondary_occurrence_key || '',
    secondary_title: cleanText(conflict.secondary_title, 160),
    secondary_source: conflict.secondary_source || 'local',
    start_at: conflict.start_at,
    end_at: conflict.end_at,
    overlap_minutes: toInt(conflict.overlap_minutes, 0),
    gap_minutes: toInt(conflict.gap_minutes, 0),
    severity: conflict.severity,
    reason: conflict.reason,
    explanation: cleanText(conflict.explanation, 500),
    status,
    detected_at: nowISO,
    resolved_at: null,
    resolution_action: '',
    created_at: nowISO,
    updated_at: nowISO
  }
}

async function persistConflictRows(tx, conflicts = [], nowISO = new Date().toISOString()) {
  const newIds = []
  for (const conflict of conflicts) {
    if (!conflict?.fingerprint) continue
    const existing = await tx.query('SELECT * FROM schedule_conflicts WHERE fingerprint = ?', [conflict.fingerprint])
    if (existing.length) {
      await tx.run(
        `UPDATE schedule_conflicts
         SET primary_title = ?, secondary_title = ?, start_at = ?, end_at = ?, overlap_minutes = ?,
             gap_minutes = ?, severity = ?, reason = ?, explanation = ?, updated_at = ?
         WHERE id = ?`,
        [
          cleanText(conflict.primary_title, 160),
          cleanText(conflict.secondary_title, 160),
          conflict.start_at,
          conflict.end_at,
          toInt(conflict.overlap_minutes, 0),
          toInt(conflict.gap_minutes, 0),
          conflict.severity,
          conflict.reason,
          cleanText(conflict.explanation, 500),
          nowISO,
          existing[0].id
        ]
      )
      continue
    }
    const row = conflictRow(conflict, nowISO, 'open')
    const columns = Object.keys(row)
    const id = await tx.insert(
      `INSERT INTO schedule_conflicts (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      columns.map(key => row[key])
    )
    await tx.insert(
      `INSERT INTO schedule_conflict_history (conflict_id, action, note, created_at) VALUES (?, 'detected', ?, ?)`,
      [id, conflict.explanation || '', nowISO]
    )
    newIds.push(id)
  }
  return newIds
}

// Rechecks an entire date range: persists new/updated conflicts and marks open
// conflicts that no longer overlap as automatically resolved.
export async function recheckRangeConflicts(adapter, options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const { start, end } = defaultRange({ ...options, now })
  const items = await collectCalendarItems(adapter, { rangeStart: start, rangeEnd: end, now })
  const calendarNames = await calendarNameMap(adapter)
  const detected = detectAllConflicts(items, {
    bufferMinutes: toInt(options.bufferMinutes, 0),
    defaultTaskMinutes: toInt(options.defaultTaskMinutes, 30),
    calendarNames
  })
  const activeFingerprints = new Set(detected.map(conflict => conflict.fingerprint))
  const stored = await adapter.transaction(async tx => {
    const newIds = await persistConflictRows(tx, detected, nowISO)
    const openInRange = await tx.query(
      `SELECT * FROM schedule_conflicts
       WHERE status = 'open' AND start_at <= ? AND end_at >= ?`,
      [`${end}T23:59:59`, `${start}T00:00`]
    )
    let autoResolved = 0
    for (const row of openInRange) {
      if (activeFingerprints.has(row.fingerprint)) continue
      await tx.run(
        `UPDATE schedule_conflicts
         SET status = 'resolved', resolution_action = 'auto_resolved', resolved_at = ?, updated_at = ?
         WHERE id = ?`,
        [nowISO, nowISO, row.id]
      )
      await tx.insert(
        `INSERT INTO schedule_conflict_history (conflict_id, action, note, created_at)
         VALUES (?, 'resolved', 'No longer overlapping after schedule change', ?)`,
        [row.id, nowISO]
      )
      autoResolved += 1
    }
    const rows = []
    if (activeFingerprints.size) {
      const fingerprints = [...activeFingerprints]
      // Chunk to stay well within SQLite parameter limits.
      for (let index = 0; index < fingerprints.length; index += 100) {
        const chunk = fingerprints.slice(index, index + 100)
        const found = await tx.query(
          `SELECT * FROM schedule_conflicts WHERE fingerprint IN (${chunk.map(() => '?').join(',')})`,
          chunk
        )
        rows.push(...found)
      }
    }
    return { newIds, autoResolved, rows }
  })
  return {
    rangeStart: start,
    rangeEnd: end,
    itemsCount: items.length,
    detected,
    conflicts: stored.rows,
    newCount: stored.newIds.length,
    newIds: stored.newIds,
    autoResolvedCount: stored.autoResolved,
    newConflicts: stored.rows.filter(row => stored.newIds.includes(Number(row.id)))
  }
}

export async function persistConflictList(adapter, conflicts = [], options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const newIds = await persistConflictRows(tx, conflicts, nowISO)
    const fingerprints = conflicts.map(conflict => conflict.fingerprint).filter(Boolean)
    if (!fingerprints.length) return { newIds: [], conflicts: [] }
    const placeholders = fingerprints.map(() => '?').join(',')
    const rows = await tx.query(
      `SELECT * FROM schedule_conflicts WHERE fingerprint IN (${placeholders}) ORDER BY id`,
      fingerprints
    )
    return { newIds, conflicts: rows, newConflicts: rows.filter(row => newIds.includes(Number(row.id))) }
  })
}

const SEVERITY_CASE = "CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END"

export async function listScheduleConflicts(adapter, filters = {}) {
  const where = []
  const params = []
  if (filters.status === 'unresolved' || filters.status === 'open') {
    where.push("status = 'open'")
  } else if (filters.status === 'resolved') {
    where.push("status = 'resolved'")
  } else if (filters.status === 'dismissed') {
    where.push("status = 'dismissed'")
  } else if (filters.status) {
    where.push('status = ?')
    params.push(String(filters.status))
  }
  if (filters.severity) {
    where.push('severity = ?')
    params.push(String(filters.severity))
  }
  if (filters.source) {
    if (filters.source === 'local') {
      where.push("(primary_source = 'local' OR secondary_source = 'local')")
    } else {
      where.push('(primary_source = ? OR secondary_source = ?)')
      params.push(String(filters.source), String(filters.source))
    }
  }
  if (filters.from) {
    where.push('end_at >= ?')
    params.push(`${datePart(filters.from)}T00:00`)
  }
  if (filters.to) {
    where.push('start_at <= ?')
    params.push(`${datePart(filters.to)}T23:59:59`)
  }
  if (filters.upcoming) {
    const today = datePart(filters.today || toISO(new Date()))
    where.push('end_at >= ?')
    params.push(`${today}T00:00`)
  }
  if (filters.itemType && filters.itemId) {
    where.push(
      '((primary_item_type = ? AND primary_item_id = ?) OR (secondary_item_type = ? AND secondary_item_id = ?))'
    )
    params.push(filters.itemType, String(filters.itemId), filters.itemType, String(filters.itemId))
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const limit = Math.max(1, Math.min(500, toInt(filters.limit, 200)))
  return adapter.query(
    `SELECT * FROM schedule_conflicts ${clause}
     ORDER BY ${SEVERITY_CASE}, start_at ASC, id ASC LIMIT ?`,
    [...params, limit]
  )
}

export async function getScheduleConflict(adapter, id) {
  const rows = await adapter.query('SELECT * FROM schedule_conflicts WHERE id = ?', [id])
  return rows[0] || null
}

export async function scheduleConflictStats(adapter, options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const rows = await adapter.query('SELECT * FROM schedule_conflicts ORDER BY id ASC')
  const summary = conflictSummary(rows, toISO(now))
  const openRows = rows.filter(row => row.status === 'open')
  const upcomingRows = openRows.filter(row => String(row.end_at || '').slice(0, 10) >= toISO(now))
  return {
    ...summary,
    open: openRows.length,
    highUnresolved: openRows.filter(row => row.severity === 'high').length,
    upcomingOpen: upcomingRows.length,
    nextConflicts: upcomingRows
      .sort((a, b) => a.start_at.localeCompare(b.start_at))
      .slice(0, 5)
  }
}

async function addConflictHistory(tx, conflictId, action, { note = '', previousStartAt = null, previousEndAt = null, newStartAt = null, newEndAt = null, nowISO }) {
  await tx.insert(
    `INSERT INTO schedule_conflict_history
      (conflict_id, action, note, previous_start_at, previous_end_at, new_start_at, new_end_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [conflictId, action, cleanText(note, 300), previousStartAt, previousEndAt, newStartAt, newEndAt, nowISO]
  )
}

export async function resolveScheduleConflict(adapter, id, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM schedule_conflicts WHERE id = ?', [id])
    if (!rows.length) throw new Error('Conflict not found.')
    const existing = rows[0]
    const status = ['resolved', 'dismissed'].includes(data.status) ? data.status : 'resolved'
    const action = ['resolved', 'dismissed', 'save_anyway'].includes(data.action) ? data.action : status
    await tx.run(
      `UPDATE schedule_conflicts
       SET status = ?, resolution_action = ?, resolved_at = ?, updated_at = ?,
           start_at = COALESCE(?, start_at), end_at = COALESCE(?, end_at)
       WHERE id = ?`,
      [
        status,
        action,
        nowISO,
        nowISO,
        data.newStartAt || null,
        data.newEndAt || null,
        Number(id)
      ]
    )
    await addConflictHistory(tx, Number(id), action, {
      note: data.note || '',
      previousStartAt: data.previousStartAt || existing.start_at,
      previousEndAt: data.previousEndAt || existing.end_at,
      newStartAt: data.newStartAt || null,
      newEndAt: data.newEndAt || null,
      nowISO
    })
    const updated = await tx.query('SELECT * FROM schedule_conflicts WHERE id = ?', [id])
    return updated[0]
  })
}

export async function reopenScheduleConflict(adapter, id, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM schedule_conflicts WHERE id = ?', [id])
    if (!rows.length) throw new Error('Conflict not found.')
    await tx.run(
      `UPDATE schedule_conflicts
       SET status = 'open', resolution_action = '', resolved_at = NULL, updated_at = ?
       WHERE id = ?`,
      [nowISO, Number(id)]
    )
    await addConflictHistory(tx, Number(id), 'reopened', {
      note: options.note || 'Reopened',
      nowISO
    })
    const updated = await tx.query('SELECT * FROM schedule_conflicts WHERE id = ?', [id])
    return updated[0]
  })
}

// Explicitly acknowledges conflicts while saving anyway. The conflicts are
// persisted (if not already) and marked resolved with resolution "save_anyway".
export async function acknowledgeConflicts(adapter, conflicts = [], options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    await persistConflictRows(tx, conflicts, nowISO)
    const results = []
    for (const conflict of conflicts) {
      if (!conflict?.fingerprint) continue
      const rows = await tx.query('SELECT * FROM schedule_conflicts WHERE fingerprint = ?', [conflict.fingerprint])
      if (!rows.length) continue
      const row = rows[0]
      if (row.status === 'open') {
        await tx.run(
          `UPDATE schedule_conflicts
           SET status = 'resolved', resolution_action = 'save_anyway', resolved_at = ?, updated_at = ?
           WHERE id = ?`,
          [nowISO, nowISO, row.id]
        )
        await addConflictHistory(tx, row.id, 'save_anyway', {
          note: options.note || 'Saved anyway after reviewing the conflict',
          nowISO
        })
      }
      const updated = await tx.query('SELECT * FROM schedule_conflicts WHERE id = ?', [row.id])
      results.push(updated[0])
    }
    return results
  })
}

export async function listConflictHistory(adapter, conflictId = null, limit = 100) {
  const rows = conflictId
    ? await adapter.query(
        'SELECT * FROM schedule_conflict_history WHERE conflict_id = ? ORDER BY id DESC LIMIT ?',
        [Number(conflictId), limit]
      )
    : await adapter.query('SELECT * FROM schedule_conflict_history ORDER BY id DESC LIMIT ?', [limit])
  return rows
}
