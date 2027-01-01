// App-facing scheduling conflict service: previews, persisted conflict checks,
// dashboard queries, resolution history and alternative time suggestions.
import { calendarAdapter } from 'src/database/repositories/calendarAdapter'
import * as engine from 'src/services/calendarConflictEngine'
import { collectCalendarItems } from 'src/services/calendarConflictEngine'
import {
  findAvailableSlots,
  suggestSlotsForItem,
  DEFAULT_WORKING_HOURS
} from 'src/utils/calendar/availability'
import { detectAllConflicts, normalizeCalendarItem } from 'src/utils/calendar/conflicts'
import { addDays, toISO } from 'src/utils/dates'
import { formatLocalDateTime } from 'src/utils/calendar/time'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function uiRef() {
  return useUiStore(piniaInstance)
}

export function conflictSettings() {
  const settings = settingsRef()
  return {
    bufferMinutes: Math.max(0, Number(settings.conflictBufferMinutes) || 0),
    defaultTaskMinutes: Math.max(5, Number(settings.defaultTaskMinutes) || 30),
    workingHours: {
      start: settings.workingHoursStart || DEFAULT_WORKING_HOURS.start,
      end: settings.workingHoursEnd || DEFAULT_WORKING_HOURS.end,
      days: Array.isArray(settings.workingHoursDays) ? settings.workingHoursDays : DEFAULT_WORKING_HOURS.days
    }
  }
}

export async function previewConflicts(candidate, options = {}) {
  const config = conflictSettings()
  return engine.previewCandidateConflicts(calendarAdapter, candidate, {
    now: options.now || new Date(),
    bufferMinutes: options.bufferMinutes ?? config.bufferMinutes,
    defaultTaskMinutes: options.defaultTaskMinutes ?? config.defaultTaskMinutes,
    rangeStart: options.rangeStart,
    rangeEnd: options.rangeEnd
  })
}

export async function recheckRange({ rangeStart, rangeEnd, now = new Date() } = {}) {
  const config = conflictSettings()
  return engine.recheckRangeConflicts(calendarAdapter, {
    rangeStart,
    rangeEnd,
    now,
    bufferMinutes: config.bufferMinutes,
    defaultTaskMinutes: config.defaultTaskMinutes
  })
}

export async function recheckForEvent(event) {
  if (!event?.start_at) return null
  const startDate = String(event.start_at).slice(0, 10)
  const endDate = String(event.end_at || event.start_at).slice(0, 10)
  return recheckRange({
    rangeStart: addDays(startDate, -1),
    rangeEnd: addDays(endDate >= startDate ? endDate : startDate, 30)
  })
}

export async function recheckForTask(task) {
  if (!task?.due_date || (!task.start_time && !task.start_at)) return null
  const date = String(task.due_date || task.start_at).slice(0, 10)
  return recheckRange({ rangeStart: addDays(date, -1), rangeEnd: addDays(date, 1) })
}

export async function listConflicts(filters = {}) {
  return engine.listScheduleConflicts(calendarAdapter, filters)
}

export async function conflictStats(now = new Date()) {
  return engine.scheduleConflictStats(calendarAdapter, { now })
}

export async function getConflict(id) {
  return engine.getScheduleConflict(calendarAdapter, id)
}

export async function resolveConflict(id, data = {}) {
  const updated = await engine.resolveScheduleConflict(calendarAdapter, id, data)
  uiRef().notify('Conflict resolved')
  uiRef().bump()
  return updated
}

export async function dismissConflict(id, note = '') {
  return resolveConflict(id, { status: 'dismissed', action: 'dismissed', note })
}

export async function reopenConflict(id, note = '') {
  const updated = await engine.reopenScheduleConflict(calendarAdapter, id, { note })
  uiRef().notify('Conflict reopened', 'info')
  uiRef().bump()
  return updated
}

export async function conflictHistory(conflictId = null) {
  return engine.listConflictHistory(calendarAdapter, conflictId)
}

export async function acknowledgeConflicts(conflicts = [], options = {}) {
  return engine.acknowledgeConflicts(calendarAdapter, conflicts, options)
}

// Computes conflicts for an in-memory list of calendar items (used by the
// calendar page to badge events/tasks without persisting anything).
export function detectItemConflicts(items = [], options = {}) {
  const config = conflictSettings()
  return detectAllConflicts(items, {
    bufferMinutes: options.bufferMinutes ?? config.bufferMinutes,
    defaultTaskMinutes: options.defaultTaskMinutes ?? config.defaultTaskMinutes
  })
}

// Suggests chronological free slots around a candidate, considering events,
// tasks, time blocks, buffers, working hours and task deadlines.
export async function suggestSlots(candidate = {}, options = {}) {
  const config = conflictSettings()
  const start = candidate.start_at ? new Date(String(candidate.start_at).replace(' ', 'T')) : new Date()
  const baseStart = Number.isNaN(start.getTime()) ? new Date() : start
  const rangeStart = options.rangeStart || formatLocalDateTime(baseStart)
  const rangeEnd = options.rangeEnd || `${addDays(toISO(baseStart), 6)}T23:59`
  const startDate = String(rangeStart).slice(0, 10)
  const endDate = String(rangeEnd).slice(0, 10)
  let busy = await collectCalendarItems(calendarAdapter, { rangeStart: startDate, rangeEnd: endDate })
  // Remove the candidate itself from the busy list.
  const candidateType = candidate.item_type || candidate.type || 'event'
  if (candidate.id !== undefined && candidate.id !== null) {
    busy = busy.filter(item => !(
      String(item.item_type) === String(candidateType) &&
      String(item.id) === String(candidate.id) &&
      (!candidate.occurrence_key || String(item.occurrence_key || '') === String(candidate.occurrence_key))
    ))
  }
  // Task deadlines without a scheduled time are reserved as focus time.
  let deadlines = []
  try {
    deadlines = await calendarAdapter.query(
      `SELECT id, title, due_date, priority FROM tasks
       WHERE due_date >= ? AND due_date <= ?
         AND status NOT IN ('completed', 'cancelled')
         AND (start_time IS NULL OR start_time = '')`,
      [startDate, endDate]
    )
  } catch {
    deadlines = []
  }
  const deadlineInputs = deadlines.map(task => ({
    title: task.title,
    due_at: `${task.due_date}T23:59`,
    est_minutes: config.defaultTaskMinutes
  }))
  const normalized = normalizeCalendarItem(candidate, config)
  const durationMinutes = options.durationMinutes || (
    normalized.start_at && normalized.end_at
      ? Math.max(5, Math.round((new Date(String(normalized.end_at).replace(' ', 'T')).getTime() - new Date(String(normalized.start_at).replace(' ', 'T')).getTime()) / 60000))
      : 30
  )
  if (candidate.id !== undefined && candidate.id !== null) {
    return suggestSlotsForItem(candidate, busy, {
      rangeStart,
      rangeEnd,
      durationMinutes,
      workingHours: options.workingHours || config.workingHours,
      bufferMinutes: options.bufferMinutes ?? config.bufferMinutes,
      stepMinutes: options.stepMinutes || 15,
      maxSlots: options.maxSlots || 8,
      deadlines: deadlineInputs,
      defaultTaskMinutes: config.defaultTaskMinutes
    })
  }
  return findAvailableSlots({
    busy,
    rangeStart,
    rangeEnd,
    durationMinutes,
    workingHours: options.workingHours || config.workingHours,
    bufferMinutes: options.bufferMinutes ?? config.bufferMinutes,
    stepMinutes: options.stepMinutes || 15,
    maxSlots: options.maxSlots || 8,
    deadlines: deadlineInputs,
    defaultTaskMinutes: config.defaultTaskMinutes
  })
}

export { collectCalendarItems }
