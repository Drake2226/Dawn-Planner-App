import * as eventRepo from 'src/database/repositories/eventRepository'
import { listTasksInRange } from 'src/database/repositories/taskRepository'
import { listNotifications } from 'src/database/repositories/notificationRepository'
import { listAttachmentsInRange } from 'src/database/repositories/journalRepository'
import { calendarAdapter } from 'src/database/repositories/calendarAdapter'
import { listEventOverrides, getExternalCalendar } from 'src/services/calendarEngine'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'
import { getWellnessCalendarItems } from 'src/services/WellnessOverviewService'
import { getGrowthCalendarItems } from 'src/services/PersonalGrowthService'
import {
  previewConflicts,
  recheckForEvent,
  acknowledgeConflicts,
  conflictSettings,
  detectItemConflicts
} from 'src/services/ConflictService'
import { queueSavedEventSync, queueDeletedEventSync } from 'src/services/ExternalCalendarService'
import { expandOccurrences } from 'src/utils/calendar/recurrence'
import { detectConflicts as detectPureConflicts } from 'src/utils/calendar/conflicts'
import {
  addDays,
  advanceByRecurrence,
  combineDateTime,
  diffDays,
  formatRelativeDay,
  formatTime,
  isValidISO,
  parseLocalDateTime,
  toISO,
  toLocalDateTimeInput,
  todayISO
} from 'src/utils/dates'

const RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'yearly']

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function timePartOf(value, fallback = '00:00') {
  const match = String(value || '').match(/T(\d{2}:\d{2})/)
  return match ? match[1] : fallback
}

function datePartOf(value) {
  return String(value || '').slice(0, 10)
}

function shiftedOccurrence(event, startDate) {
  const baseStart = parseLocalDateTime(event.start_at)
  const baseEnd = parseLocalDateTime(event.end_at)
  const durationMs = baseEnd && baseStart ? Math.max(0, baseEnd.getTime() - baseStart.getTime()) : 0
  const startTime = Number(event.all_day) ? '00:00' : timePartOf(event.start_at, '09:00')
  let start = parseLocalDateTime(combineDateTime(startDate, startTime))
  if (!start) start = new Date()
  const end = new Date(start.getTime() + durationMs)
  if (Number(event.all_day) && baseEnd) {
    // Preserve an all-day end date even if the event spans several days.
    const endDate = addDays(startDate, Math.max(0, diffDays(datePartOf(event.start_at), datePartOf(event.end_at))))
    return {
      ...event,
      start_at: combineDateTime(startDate, '00:00'),
      end_at: combineDateTime(endDate, '23:59'),
      occurrence_date: startDate,
      occurrence_key: `${event.id}::${startDate}`,
      is_recurrence_instance: startDate !== datePartOf(event.start_at)
    }
  }
  return {
    ...event,
    start_at: toLocalDateTimeInput(start),
    end_at: toLocalDateTimeInput(end),
    occurrence_date: startDate,
    occurrence_key: `${event.id}::${startDate}`,
    is_recurrence_instance: startDate !== datePartOf(event.start_at)
  }
}

// Expands recurring events into concrete occurrences that overlap the range.
export function expandEvents(events = [], rangeStart, rangeEnd) {
  const occurrences = []
  for (const event of events) {
    const baseStartDate = datePartOf(event.start_at)
    const recurrence = event.recurrence || 'none'

    if (recurrence === 'none') {
      const endDate = datePartOf(event.end_at)
      if (baseStartDate <= rangeEnd && endDate >= rangeStart) {
        occurrences.push({ ...event, occurrence_date: baseStartDate, occurrence_key: `${event.id}::${baseStartDate}`, is_recurrence_instance: false })
      }
      continue
    }

    let occurrenceDate = baseStartDate
    let guard = 0
    while (occurrenceDate <= rangeEnd && guard < 3000) {
      const occ = shiftedOccurrence(event, occurrenceDate)
      const occEndDate = datePartOf(occ.end_at)
      if (occEndDate >= rangeStart && occ.start_at <= `${rangeEnd}T23:59`) {
        occurrences.push(occ)
      }
      occurrenceDate = advanceByRecurrence(occurrenceDate, recurrence)
      guard += 1
    }
  }
  return occurrences.sort((a, b) => a.start_at.localeCompare(b.start_at) || a.id - b.id)
}

export function findConflicts(items = []) {
  const events = items.filter(item => (item.item_type ? item.item_type === 'event' : true) && !Number(item.all_day))
  const conflicts = new Map()
  for (let i = 0; i < events.length; i += 1) {
    for (let j = i + 1; j < events.length; j += 1) {
      const a = events[i]
      const b = events[j]
      if (a.occurrence_key && a.occurrence_key === b.occurrence_key) continue
      if (a.id === b.id && !a.occurrence_key) continue
      const aStart = parseLocalDateTime(a.start_at)
      const aEnd = parseLocalDateTime(a.end_at)
      const bStart = parseLocalDateTime(b.start_at)
      const bEnd = parseLocalDateTime(b.end_at)
      if (!aStart || !aEnd || !bStart || !bEnd) continue
      if (aStart < bEnd && bStart < aEnd) {
        for (const [item, other] of [[a, b], [b, a]]) {
          const key = item.occurrence_key || `event-${item.id}`
          const list = conflicts.get(key) || []
          list.push(other.title || 'Untitled event')
          conflicts.set(key, list)
        }
      }
    }
  }
  return conflicts
}

export async function getEventsForRange(rangeStart, rangeEnd) {
  const events = await eventRepo.listAllEvents()
  let overrides = []
  try {
    overrides = await listEventOverrides(calendarAdapter)
  } catch {
    overrides = []
  }
  const occurrences = expandOccurrences(events, overrides, rangeStart, rangeEnd)
  const conflicts = findConflicts(occurrences)
  return occurrences.map(event => {
    const key = event.occurrence_key || `event-${event.id}`
    return { ...event, conflicts: conflicts.get(key) || [] }
  })
}

export async function getUpcomingEvents(days = 7) {
  const start = todayISO()
  const end = addDays(start, days)
  const occurrences = await getEventsForRange(start, end)
  const now = parseLocalDateTime(toLocalDateTimeInput(new Date()))
  return occurrences.filter(event => {
    const endAt = parseLocalDateTime(event.end_at)
    return endAt && endAt.getTime() >= now.getTime()
  })
}

export async function getCalendarItems(rangeStart, rangeEnd, filters = {}) {
  const showEvents = filters.events !== false
  const showTasks = filters.tasks !== false
  const showReminders = filters.reminders !== false
  const showMemories = filters.memories !== false
  const showWellness = filters.wellness !== false
  const showGrowth = filters.growth !== false
  const categories = Array.isArray(filters.categories) ? filters.categories : []
  const items = []

  if (showEvents) {
    const events = await getEventsForRange(rangeStart, rangeEnd)
    let calendarNames = {}
    try {
      const calendars = await listCalendarsForNames()
      calendarNames = calendars
    } catch {
      calendarNames = {}
    }
    for (const event of events) {
      if (categories.length && !categories.includes(event.category)) continue
      const external = String(event.source || 'local') !== 'local'
      const calendarId = event.external_calendar_id ? Number(event.external_calendar_id) : null
      items.push({
        key: `event-${event.occurrence_key || event.id}`,
        item_type: 'event',
        id: event.id,
        occurrence_key: event.occurrence_key,
        title: event.title,
        start_at: event.start_at,
        end_at: event.end_at,
        all_day: Number(event.all_day),
        date: event.occurrence_date || datePartOf(event.start_at),
        category: event.category,
        color: event.color,
        conflicts: event.conflicts || [],
        is_recurrence_instance: event.is_recurrence_instance,
        external,
        source_label: external ? (calendarNames[calendarId] || event.source || 'External calendar') : 'Dawn Planner',
        external_calendar_id: calendarId,
        is_read_only: Boolean(Number(event.is_read_only)),
        source: event
      })
    }
  }

  if (showTasks) {
    const tasks = await listTasksInRange(rangeStart, rangeEnd)
    for (const task of tasks) {
      if (categories.length && !categories.includes(task.category)) continue
      const startAt = task.start_time ? combineDateTime(task.due_date, task.start_time) : `${task.due_date}T00:00`
      const endAt = task.end_time ? combineDateTime(task.due_date, task.end_time) : startAt
      items.push({
        key: `task-${task.id}`,
        item_type: 'task',
        id: task.id,
        title: task.title,
        start_at: startAt,
        end_at: endAt,
        all_day: task.start_time ? 0 : 1,
        date: task.due_date,
        category: task.category,
        color: task.color,
        status: task.status,
        priority: task.priority,
        conflicts: [],
        source: task
      })
    }
  }

  if (showMemories) {
    // Journal memories are journal entries with at least one photo attachment.
    const photoRows = await listAttachmentsInRange(rangeStart, rangeEnd, 'photo')
    const byEntry = new Map()
    for (const row of photoRows) {
      if (!byEntry.has(row.journal_entry_id)) {
        byEntry.set(row.journal_entry_id, {
          entry: row,
          photoCount: 0,
          photoIds: []
        })
      }
      const bucket = byEntry.get(row.journal_entry_id)
      bucket.photoCount += 1
      bucket.photoIds.push(row.id)
    }
    for (const [entryId, bucket] of byEntry) {
      const entry = bucket.entry
      const date = datePartOf(entry.entry_date)
      items.push({
        key: `journal-${entryId}`,
        item_type: 'journal',
        id: entryId,
        title: entry.entry_title || 'Journal memory',
        start_at: `${date}T00:00`,
        end_at: `${date}T23:59`,
        all_day: 1,
        date,
        category: 'Journal',
        color: '#F7C9D4',
        conflicts: [],
        source: {
          entryId,
          entry_date: date,
          mood: entry.entry_mood || '',
          tags: entry.entry_tags || '',
          photoCount: bucket.photoCount,
          photoIds: bucket.photoIds
        }
      })
    }
  }

  if (showWellness) {
    const wellnessItems = await getWellnessCalendarItems(rangeStart, rangeEnd)
    for (const item of wellnessItems) {
      if (categories.length && !categories.includes(item.category)) continue
      items.push(item)
    }
  }

  if (showGrowth) {
    const growthItems = await getGrowthCalendarItems(rangeStart, rangeEnd)
    for (const item of growthItems) {
      if (categories.length && !categories.includes(item.category)) continue
      items.push(item)
    }
  }

  if (showReminders) {
    const reminders = await listNotifications()
    for (const reminder of reminders) {
      const date = datePartOf(reminder.schedule_at)
      if (date < rangeStart || date > rangeEnd) continue
      items.push({
        key: `reminder-${reminder.id}`,
        item_type: 'reminder',
        id: reminder.id,
        title: reminder.title,
        start_at: reminder.schedule_at,
        end_at: reminder.schedule_at,
        all_day: 0,
        date,
        category: 'Reminder',
        color: '#DCD2FF',
        conflicts: [],
        source: reminder
      })
    }
  }

  // Schedule-aware conflict badges across events (including external) and tasks.
  try {
    const conflictItems = items
      .filter(item => item.item_type === 'event' || item.item_type === 'task')
      .map(item => {
        if (item.item_type === 'event') {
          const event = item.source || {}
          return {
            item_type: 'event',
            id: item.id,
            occurrence_key: item.occurrence_key,
            title: item.title,
            start_at: item.start_at,
            end_at: item.end_at,
            all_day: item.all_day,
            source: event.source || 'local',
            external_calendar_id: event.external_calendar_id ?? null,
            is_recurrence_instance: Boolean(item.is_recurrence_instance),
            recurrence: event.recurrence || 'none'
          }
        }
        const task = item.source || {}
        return {
          item_type: 'task',
          id: item.id,
          title: item.title,
          due_date: item.date,
          start_time: task.start_time,
          end_time: task.end_time,
          priority: item.priority,
          status: item.status
        }
      })
    const pairConflicts = detectItemConflicts(conflictItems, {})
    const related = new Map()
    const addTitle = (type, id, occurrenceKey, title) => {
      const key = type === 'task' ? `task|${id}|` : `event|${id}|${occurrenceKey || ''}`
      if (!related.has(key)) related.set(key, new Set())
      related.get(key).add(title)
    }
    for (const conflict of pairConflicts) {
      addTitle(conflict.primary_item_type, conflict.primary_item_id, conflict.primary_occurrence_key, conflict.secondary_title)
      addTitle(conflict.secondary_item_type, conflict.secondary_item_id, conflict.secondary_occurrence_key, conflict.primary_title)
    }
    for (const item of items) {
      if (item.item_type === 'event') {
        const key = `event|${item.id}|${item.occurrence_key || ''}`
        const names = related.get(key)
        if (names?.size) item.conflicts = [...names]
        item.has_conflict = Boolean(item.conflicts?.length)
      } else if (item.item_type === 'task') {
        const key = `task|${item.id}|`
        const names = related.get(key)
        if (names?.size) item.conflicts = [...names]
        item.has_conflict = Boolean(item.conflicts?.length)
      }
    }
  } catch (error) {
    console.warn('[Dawn Planner] Calendar conflict badges skipped:', error)
  }

  return items.sort((a, b) => {
    if (a.all_day !== b.all_day) return b.all_day - a.all_day
    return String(a.start_at).localeCompare(String(b.start_at)) || a.title.localeCompare(b.title)
  })
}

async function listCalendarsForNames() {
  try {
    const rows = await calendarAdapter.query('SELECT id, name FROM external_calendars')
    const map = {}
    for (const row of rows) map[Number(row.id)] = row.name || 'External calendar'
    return map
  } catch {
    return {}
  }
}

function buildEventData(form, existing = null) {
  const title = String(form.title || '').trim()
  if (!title) throw new Error('Event title is required.')
  const allDay = Boolean(form.all_day)
  const startDate = form.start_date || datePartOf(existing?.start_at)
  const endDate = form.end_date || startDate
  if (!isValidISO(startDate) || !isValidISO(endDate)) throw new Error('Choose valid start and end dates.')
  if (endDate < startDate) throw new Error('The end date cannot be before the start date.')

  let startAt
  let endAt
  if (allDay) {
    startAt = combineDateTime(startDate, '00:00')
    endAt = combineDateTime(endDate, '23:59')
  } else {
    const startTime = form.start_time || (existing ? timePartOf(existing.start_at, '09:00') : '09:00')
    const endTime = form.end_time || (existing ? timePartOf(existing.end_at, '10:00') : '10:00')
    if (startDate === endDate && endTime <= startTime) {
      throw new Error('End time must be after the start time.')
    }
    startAt = combineDateTime(startDate, startTime)
    endAt = combineDateTime(endDate, endTime)
  }

  const recurrence = RECURRENCES.includes(form.recurrence) ? form.recurrence : (existing?.recurrence || 'none')
  const reminderMinutes = form.reminder_minutes === '' || form.reminder_minutes === undefined || form.reminder_minutes === null
    ? Number(existing?.reminder_minutes ?? 15)
    : Number(form.reminder_minutes)

  return {
    title,
    description: String(form.description ?? existing?.description ?? '').trim(),
    start_at: startAt,
    end_at: endAt,
    all_day: allDay ? 1 : 0,
    category: String(form.category || existing?.category || 'Personal').trim() || 'Personal',
    color: form.color || existing?.color || '#C9E1FA',
    recurrence,
    reminder_minutes: reminderMinutes,
    location: String(form.location ?? existing?.location ?? '').trim(),
    timezone: form.timezone ?? existing?.timezone ?? ''
  }
}

// Preview conflicts for the event editor before saving. Returns persisted-shape
// conflict objects from the scheduling engine (events, external events, tasks
// and time blocks).
export async function previewEventConflicts(form, excludeId = null, options = {}) {
  const existing = excludeId ? await eventRepo.getEvent(excludeId) : null
  const payload = buildEventData(form, existing)
  const explicitDestination = Object.prototype.hasOwnProperty.call(form, 'destination_calendar_id')
  const targetCalendarId = explicitDestination
    ? (form.destination_calendar_id ? Number(form.destination_calendar_id) : null)
    : (existing?.external_calendar_id ? Number(existing.external_calendar_id) : null)
  let source = 'local'
  if (targetCalendarId) {
    try {
      const calendar = await getExternalCalendar(calendarAdapter, targetCalendarId)
      source = calendar?.account_provider || 'local'
    } catch {
      source = 'local'
    }
  }
  return previewConflicts(
    {
      item_type: 'event',
      id: excludeId || null,
      title: payload.title,
      description: payload.description,
      start_at: payload.start_at,
      end_at: payload.end_at,
      all_day: payload.all_day,
      source,
      external_calendar_id: targetCalendarId,
      recurrence: payload.recurrence,
      external_rrule: existing?.external_rrule || ''
    },
    options
  )
}

export async function findConflictsForEvent(candidate, excludeId = null) {
  if (!candidate || Number(candidate.all_day)) return []
  const payload = candidate.start_at && candidate.end_at
    ? candidate
    : buildEventData(candidate, excludeId ? await eventRepo.getEvent(excludeId) : null)
  if (Number(payload.all_day)) return []
  return previewConflicts({
    item_type: 'event',
    id: excludeId || candidate.id || null,
    title: payload.title || 'Event',
    description: payload.description || '',
    start_at: payload.start_at,
    end_at: payload.end_at,
    all_day: payload.all_day,
    source: payload.source || 'local',
    external_calendar_id: payload.external_calendar_id ?? null
  })
}

async function syncEventReminder(event) {
  const minutes = Number(event.reminder_minutes)
  if (!event || minutes < 0) {
    if (event) await cancelRecord('event', event.id)
    return
  }
  const start = parseLocalDateTime(event.start_at)
  if (!start) return
  const at = new Date(start.getTime() - minutes * 60000)
  if (at.getTime() <= Date.now()) {
    await cancelRecord('event', event.id)
    return
  }
  const timeFormat = settingsRef().timeFormat
  const whenText = formatRelativeDay(datePartOf(event.start_at)) === 'Today'
    ? `Today at ${formatTime(timePartOf(event.start_at), timeFormat)}`
    : `${formatRelativeDay(datePartOf(event.start_at))} at ${formatTime(timePartOf(event.start_at), timeFormat)}`
  await scheduleNotification({
    module: 'event',
    recordId: event.id,
    title: `Event: ${event.title}`,
    body: event.location ? `${whenText} · ${event.location}` : whenText,
    at
  })
}

export async function saveEvent(form, { id = null, saveAnyway = false, skipSyncQueue = false } = {}) {
  const existing = id ? await eventRepo.getEvent(id) : null
  if (existing && Number(existing.is_read_only)) {
    throw new Error('This event belongs to a read-only calendar and cannot be edited here.')
  }
  const payload = buildEventData(form, existing)
  payload.timezone = form.timezone ?? existing?.timezone ?? ''
  const explicitDestination = Object.prototype.hasOwnProperty.call(form, 'destination_calendar_id')
  const targetCalendarId = explicitDestination
    ? (form.destination_calendar_id ? Number(form.destination_calendar_id) : null)
    : (existing?.external_calendar_id ? Number(existing.external_calendar_id) : null)
  let targetCalendar = null
  let writable = false
  if (targetCalendarId) {
    targetCalendar = await getExternalCalendar(calendarAdapter, targetCalendarId)
    if (!targetCalendar) throw new Error('The destination calendar could not be found.')
    writable = Boolean(Number(targetCalendar.can_write)) &&
      ['two_way', 'write'].includes(String(targetCalendar.sync_direction))
    if (!writable) {
      throw new Error('This calendar is read-only. Choose a writable calendar or keep the event local.')
    }
  }
  if (writable) {
    const sameCalendar = existing?.external_calendar_id && Number(existing.external_calendar_id) === Number(targetCalendar.id)
    if (existing?.external_calendar_id && !sameCalendar && existing.external_event_id) {
      try {
        await queueDeletedEventSync(existing)
      } catch {
        // Moving calendars still works locally if the delete cannot be queued.
      }
    }
    const keepRemoteId = Boolean(sameCalendar)
    payload.source = targetCalendar.account_provider || 'local'
    payload.external_calendar_id = targetCalendar.id
    payload.external_uid = keepRemoteId ? (existing?.external_uid || '') : ''
    payload.external_event_id = keepRemoteId ? (existing?.external_event_id || null) : null
    payload.external_etag = keepRemoteId ? (existing?.external_etag || '') : ''
    payload.external_updated_at = keepRemoteId ? (existing?.external_updated_at || null) : null
    payload.external_rrule = keepRemoteId ? (existing?.external_rrule || '') : ''
    payload.is_read_only = 0
    payload.sync_status = keepRemoteId && existing?.external_event_id ? 'pending_update' : 'pending'
    payload.last_synced_at = keepRemoteId ? (existing?.last_synced_at || null) : null
  } else {
    if (existing?.external_calendar_id && existing.external_event_id) {
      try {
        await queueDeletedEventSync(existing)
      } catch {
        // Detaching locally still succeeds when deleting remotely cannot be queued.
      }
    }
    payload.source = 'local'
    payload.external_calendar_id = null
    payload.external_event_id = null
    payload.external_uid = ''
    payload.external_etag = ''
    payload.external_updated_at = null
    payload.external_rrule = ''
    payload.sync_status = 'local'
    payload.is_read_only = 0
    payload.last_synced_at = null
  }

  const conflicts = await previewConflicts({
    item_type: 'event',
    id: existing?.id || null,
    title: payload.title,
    description: payload.description,
    start_at: payload.start_at,
    end_at: payload.end_at,
    all_day: payload.all_day,
    source: payload.source,
    external_calendar_id: payload.external_calendar_id,
    recurrence: payload.recurrence,
    external_rrule: payload.external_rrule || ''
  })

  let eventId
  let isNew = false
  if (existing) {
    await eventRepo.updateEvent(id, payload)
    eventId = id
  } else {
    eventId = await eventRepo.createEvent(payload)
    isNew = true
  }
  const saved = await eventRepo.getEvent(eventId)
  await syncEventReminder(saved)
  if (writable && !skipSyncQueue) {
    try {
      await queueSavedEventSync(saved, { isNew })
    } catch (error) {
      console.warn('[Dawn Planner] Event could not be queued for sync:', error)
    }
  }
  if (conflicts.length && saveAnyway) {
    try {
      // Recompute with the saved id/recurrence so fingerprints match the
      // persisted conflict recheck (new events don't have an id before save).
      const fresh = await previewConflicts({
        item_type: 'event',
        id: saved.id,
        title: saved.title,
        description: saved.description,
        start_at: saved.start_at,
        end_at: saved.end_at,
        all_day: saved.all_day,
        source: saved.source || 'local',
        external_calendar_id: saved.external_calendar_id ?? null,
        recurrence: saved.recurrence || 'none',
        external_rrule: saved.external_rrule || ''
      }).catch(() => [])
      await acknowledgeConflicts(fresh.length ? fresh : conflicts, { note: 'Saved anyway from the event editor' })
    } catch {
      // The event is saved even if conflict history fails.
    }
  }
  try {
    await recheckForEvent(saved)
  } catch (error) {
    console.warn('[Dawn Planner] Conflict recheck skipped:', error)
  }
  uiRef().notify(existing ? 'Event updated' : 'Event added')
  uiRef().bump()
  return { id: eventId, event: saved, conflicts }
}

export async function deleteEventById(id) {
  const existing = await eventRepo.getEvent(id)
  if (existing && Number(existing.is_read_only)) {
    throw new Error('This event belongs to a read-only calendar and cannot be deleted here.')
  }
  if (existing?.external_calendar_id && existing.external_event_id) {
    try {
      await queueDeletedEventSync(existing)
    } catch {
      // Local deletion still proceeds.
    }
  }
  await cancelRecord('event', id)
  await eventRepo.deleteEvent(id)
  if (existing) {
    try {
      await recheckForEvent(existing)
    } catch {
      // Conflict reconciliation is best-effort after deletion.
    }
  }
  uiRef().notify('Event deleted', 'info')
  uiRef().bump()
}

export async function getEventsOnDate(date) {
  return getEventsForRange(date, date)
}
