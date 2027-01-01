import * as scRepo from 'src/database/repositories/selfCareRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { listProtectionUsage } from 'src/database/repositories/gamificationRepository'
import { cancelRecordsInRange, scheduleNotification } from 'src/services/NotificationService'
import { saveTask } from 'src/services/TaskService'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { ensureHabitCompletion, settingsRef, uiRef } from 'src/services/wellnessShared'
import {
  addDays,
  endOfMonth,
  isValidISO,
  startOfMonth,
  startOfWeek,
  todayISO
} from 'src/utils/dates'
import {
  SELF_CARE_ICONS,
  SELF_CARE_SCHEDULE_TYPES,
  frequentActivities,
  normalizeTimeHHMM,
  parseJsonArray,
  routineConsistency,
  routineScheduledOn,
  routineStreak,
  selfCareTimeTotal
} from 'src/utils/wellness'

const SCHEDULE_VALUES = SELF_CARE_SCHEDULE_TYPES.map(item => item.value)
const WEEKDAY_VALUES = [0, 1, 2, 3, 4, 5, 6]

function normalizeScheduleDays(value) {
  let days = Array.isArray(value) ? value : parseJsonArray(value, [])
  days = [...new Set(days.map(Number).filter(day => WEEKDAY_VALUES.includes(day)))].sort((a, b) => a - b)
  return days
}

function normalizeActivity(form, existing = null) {
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Activity name is required.')
  const duration = Number(form.estimated_duration)
  return {
    name,
    description: String(form.description ?? existing?.description ?? '').trim(),
    category_id: form.category_id ? Number(form.category_id) : null,
    estimated_duration: Number.isFinite(duration) && duration >= 0 ? Math.round(duration) : 10,
    icon: SELF_CARE_ICONS.includes(form.icon) ? form.icon : (existing?.icon || 'sparkles'),
    color: form.color || existing?.color || '#DCD2FF',
    recurrence: String(form.recurrence || existing?.recurrence || 'daily').trim(),
    preferred_time: normalizeTimeHHMM(form.preferred_time) || null,
    reminder_enabled: form.reminder_enabled ? 1 : 0,
    notes: String(form.notes ?? existing?.notes ?? '').trim(),
    is_active: form.is_active === undefined ? Number(existing?.is_active ?? 1) : (form.is_active ? 1 : 0)
  }
}

function normalizeRoutineItems(items = []) {
  return items
    .map(item => ({
      activity_id: item.activity_id ? Number(item.activity_id) : null,
      name: String(item.name || '').trim(),
      duration: Math.max(0, Math.round(Number(item.duration) || 0)),
      notes: String(item.notes || '').trim()
    }))
    .filter(item => item.name)
}

function buildRoutine(form, existing = null) {
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Routine name is required.')
  const scheduleType = SCHEDULE_VALUES.includes(form.schedule_type) ? form.schedule_type : 'daily'
  let days = normalizeScheduleDays(form.schedule_days)
  if (!days.length) days = [0, 1, 2, 3, 4, 5, 6]
  const weekdayRaw = form.schedule_weekday
  const weekday = weekdayRaw === '' || weekdayRaw === null || weekdayRaw === undefined ? null : Number(weekdayRaw)
  if (scheduleType === 'weekly' && (weekday === null || !WEEKDAY_VALUES.includes(weekday))) {
    throw new Error('Choose a weekday for a weekly routine.')
  }
  const reminderEnabled = form.reminder_enabled ? 1 : 0
  const reminderTime = normalizeTimeHHMM(form.reminder_time || form.preferred_time) || null
  return {
    name,
    description: String(form.description ?? existing?.description ?? '').trim(),
    schedule_type: scheduleType,
    schedule_days: JSON.stringify(days),
    schedule_weekday: scheduleType === 'weekly' ? weekday : null,
    preferred_time: normalizeTimeHHMM(form.preferred_time) || null,
    reminder_enabled: reminderEnabled,
    reminder_time: reminderTime,
    habit_id: form.habit_id ? Number(form.habit_id) : (existing?.habit_id ?? null),
    task_id: existing?.task_id ?? null,
    journal_entry_id: form.journal_entry_id ? Number(form.journal_entry_id) : (existing?.journal_entry_id ?? null),
    is_favorite: form.is_favorite !== undefined ? (form.is_favorite ? 1 : 0) : Number(existing?.is_favorite || 0),
    is_archived: existing?.is_archived ? 1 : 0
  }
}

function scheduledWeekdays(routine) {
  const type = routine.schedule_type || 'daily'
  if (type === 'daily') return [0, 1, 2, 3, 4, 5, 6]
  if (type === 'weekdays') return [1, 2, 3, 4, 5]
  if (type === 'weekends') return [0, 6]
  if (type === 'weekly') {
    const day = Number(routine.schedule_weekday)
    return WEEKDAY_VALUES.includes(day) ? [day] : []
  }
  return normalizeScheduleDays(routine.schedule_days)
}

export async function getSelfCareCategories() {
  return scRepo.listSelfCareCategories()
}

export async function saveSelfCareCategory(name, color = '#D8D3D6') {
  const category = await scRepo.createSelfCareCategory({ name, color })
  uiRef().bump()
  return category
}

export async function listActivities(options = {}) {
  return scRepo.listActivities(options)
}

export async function saveActivity(form, { id = null } = {}) {
  const existing = id ? await scRepo.getActivity(id) : null
  if (id && !existing) throw new Error('Activity not found.')
  const payload = normalizeActivity(form, existing)
  let activityId = id
  if (existing) await scRepo.updateActivity(id, payload)
  else activityId = await scRepo.createActivity(payload)
  uiRef().notify(existing ? 'Activity updated' : 'Activity created')
  uiRef().bump()
  return activityId
}

export async function deleteActivity(id) {
  await scRepo.deleteActivity(id)
  uiRef().notify('Activity deleted', 'info')
  uiRef().bump()
}

export async function setActivityActive(id, active) {
  await scRepo.setActivityActive(id, active)
  uiRef().bump()
}

export async function listRoutinesWithItems({ includeArchived = false } = {}) {
  const routines = await scRepo.listRoutines({ includeArchived })
  const items = await scRepo.listItemsForRoutines(routines.map(routine => routine.id))
  const grouped = new Map()
  for (const item of items) {
    if (!grouped.has(item.routine_id)) grouped.set(item.routine_id, [])
    grouped.get(item.routine_id).push(item)
  }
  return routines.map(routine => ({ ...routine, items: grouped.get(routine.id) || [] }))
}

export async function getRoutineWithItems(id) {
  const routine = await scRepo.getRoutine(id)
  if (!routine) return null
  return { ...routine, items: await scRepo.listRoutineItems(id) }
}

export async function syncRoutineReminder(routine, { requestPermission = false } = {}) {
  if (!routine) return
  const base = Number(routine.id) * 1000
  await cancelRecordsInRange('selfCare', base, base + 999)
  if (Number(routine.is_archived) === 1) return
  if (!Number(routine.reminder_enabled)) return
  const time = normalizeTimeHHMM(routine.reminder_time) || normalizeTimeHHMM(routine.preferred_time)
  if (!time) return
  const days = scheduledWeekdays(routine)
  if (!days.length) return
  const body = routine.description || 'Time for your self-care routine.'
  if (days.length === 7) {
    await scheduleNotification({
      module: 'selfCare',
      recordId: base,
      title: `Self-care: ${routine.name}`,
      body,
      at: `1970-01-01T${time}`,
      repeatRule: 'daily',
      requestPermission
    })
    return
  }
  for (const day of days) {
    await scheduleNotification({
      module: 'selfCare',
      recordId: base + day,
      title: `Self-care: ${routine.name}`,
      body,
      at: `1970-01-01T${time}`,
      repeatRule: `weekly:${day}`,
      requestPermission
    })
  }
}

export async function saveRoutine(form, { id = null } = {}) {
  const existing = id ? await scRepo.getRoutine(id) : null
  if (id && !existing) throw new Error('Routine not found.')
  const payload = buildRoutine(form, existing)
  const items = normalizeRoutineItems(Array.isArray(form.items) ? form.items : [])
  if (!items.length) throw new Error('Add at least one activity to this routine.')
  let routineId = id
  if (existing) await scRepo.updateRoutine(id, payload, items)
  else routineId = await scRepo.createRoutine(payload, items)
  const saved = await scRepo.getRoutine(routineId)
  await syncRoutineReminder(saved)
  uiRef().notify(existing ? 'Routine updated' : 'Routine created')
  uiRef().bump()
  return routineId
}

export async function deleteRoutine(id) {
  const base = Number(id) * 1000
  await cancelRecordsInRange('selfCare', base, base + 999)
  try {
    const completions = await scRepo.listCompletionsForRoutine(id)
    for (const completion of completions || []) {
      if (completion.routine_item_id !== null && completion.routine_item_id !== undefined) {
        await revokeActivity({
          activityType: 'selfcare_completed',
          sourceType: 'selfcare',
          sourceId: `${id}:${completion.routine_item_id}:${completion.log_date}`
        })
      }
    }
  } catch {
    // Revoking activity markers must never block routine deletion.
  }
  await scRepo.deleteRoutine(id)
  uiRef().notify('Routine deleted', 'info')
  uiRef().bump()
}

export async function duplicateRoutine(id) {
  const copyId = await scRepo.duplicateRoutine(id)
  uiRef().notify('Routine duplicated')
  uiRef().bump()
  return copyId
}

export async function setRoutineFavorite(id, favorite) {
  await scRepo.setRoutineFavorite(id, favorite)
  uiRef().bump()
}

export async function setRoutineArchived(id, archived) {
  await scRepo.setRoutineArchived(id, archived)
  const saved = await scRepo.getRoutine(id)
  await syncRoutineReminder(saved)
  uiRef().notify(archived ? 'Routine archived' : 'Routine restored', 'info')
  uiRef().bump()
}

export async function getSelfCareDay(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Choose a valid date.')
  const [routines, completions] = await Promise.all([
    listRoutinesWithItems({ includeArchived: false }),
    scRepo.listCompletionsInRange(date, date)
  ])
  const completionMap = new Map()
  for (const completion of completions) {
    if (completion.routine_item_id !== null && completion.routine_item_id !== undefined) {
      completionMap.set(`${completion.routine_id}|${completion.routine_item_id}`, completion)
    }
  }
  const todayRoutines = routines
    .filter(routine => routine.items.length && routineScheduledOn(routine, date))
    .map(routine => {
      const items = routine.items.map(item => {
        const completion = completionMap.get(`${routine.id}|${item.id}`) || null
        return {
          ...item,
          completion_status: completion ? completion.status : null,
          completion,
          item_name: item.name
        }
      })
      const completed = items.filter(item => item.completion_status === 'completed').length
      const skipped = items.filter(item => item.completion_status === 'skipped').length
      return {
        ...routine,
        items,
        completed,
        skipped,
        total: items.length,
        done: completed + skipped,
        percent: items.length ? Math.round(((completed + skipped) / items.length) * 100) : 0
      }
    })
  const totalItems = todayRoutines.reduce((sum, routine) => sum + routine.total, 0)
  const completedItems = todayRoutines.reduce((sum, routine) => sum + routine.completed, 0)
  const skippedItems = todayRoutines.reduce((sum, routine) => sum + routine.skipped, 0)
  return { date, routines: todayRoutines, totalItems, completedItems, skippedItems }
}

async function maybeCompleteHabit(routine, date) {
  if (!routine?.habit_id) return
  const items = await scRepo.listRoutineItems(routine.id)
  if (!items.length) return
  const completions = await scRepo.listCompletionsInRange(date, date)
  const doneItems = completions.filter(item => Number(item.routine_id) === Number(routine.id) && item.routine_item_id !== null)
  if (doneItems.length >= items.length) await ensureHabitCompletion(routine.habit_id, date)
}

export async function completeRoutineItem({
  routineId,
  item,
  date = todayISO(),
  status = 'completed',
  actualDuration = null,
  sessionId = null,
  notes = ''
} = {}) {
  if (!item || !item.id) throw new Error('Choose a routine activity.')
  if (!['completed', 'skipped'].includes(status)) throw new Error('Invalid completion status.')
  if (!isValidISO(date)) throw new Error('Choose a valid date.')
  const routine = await scRepo.getRoutine(routineId)
  if (!routine) throw new Error('Routine not found.')
  const existing = await scRepo.getCompletion(routineId, item.id, date)
  if (existing && existing.status === status && Number(existing.actual_duration) === Number(actualDuration ?? item.duration)) {
    return existing
  }
  const duration = actualDuration !== null && actualDuration !== undefined
    ? Math.max(0, Math.round(Number(actualDuration) || 0))
    : Math.max(0, Math.round(Number(item.duration) || 0))
  const saved = await scRepo.upsertCompletion({
    routine_id: routineId,
    activity_id: item.activity_id ?? null,
    routine_item_id: item.id,
    item_name: item.name,
    session_id: sessionId,
    log_date: date,
    completed_at: new Date().toISOString(),
    status,
    actual_duration: status === 'skipped' ? 0 : duration,
    notes
  })
  const sourceId = `${routineId}:${item.id}:${date}`
  if (status === 'completed') {
    await trackActivity({
      activityType: 'selfcare_completed',
      sourceType: 'selfcare',
      sourceId,
      title: `Self-care: ${item.name || 'Activity'}${routine.name ? ` · ${routine.name}` : ''}`
    })
    await evaluateAchievements()
  } else {
    await revokeActivity({
      activityType: 'selfcare_completed',
      sourceType: 'selfcare',
      sourceId
    })
  }
  await maybeCompleteHabit(routine, date)
  uiRef().bump()
  return saved
}

export async function undoRoutineItem({ routineId, itemId, date = todayISO() }) {
  const existing = await scRepo.getCompletion(routineId, itemId, date)
  if (!existing) return
  await revokeActivity({
    activityType: 'selfcare_completed',
    sourceType: 'selfcare',
    sourceId: `${routineId}:${itemId}:${date}`
  })
  await scRepo.deleteCompletion(existing.id)
  uiRef().bump()
}

export function sessionElapsedSeconds(session, now = Date.now()) {
  if (!session) return 0
  const accumulated = Number(session.accumulated_seconds) || 0
  if (session.status === 'running' && session.started_at) {
    const started = Date.parse(session.started_at)
    if (Number.isFinite(started)) return Math.max(0, Math.round(accumulated + (now - started) / 1000))
  }
  return Math.max(0, Math.round(accumulated))
}

export async function getOpenRoutineSession(routineId, date = todayISO()) {
  const session = await scRepo.getOpenSession(routineId, date)
  if (!session) return null
  return { session, elapsedSeconds: sessionElapsedSeconds(session) }
}

export async function startRoutineSession(routineId, date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Choose a valid date.')
  const routine = await getRoutineWithItems(routineId)
  if (!routine) throw new Error('Routine not found.')
  if (!routine.items.length) throw new Error('Add activities to this routine first.')
  const existing = await scRepo.getOpenSession(routineId, date)
  if (existing) return { session: existing, routine, items: routine.items, resumed: true }
  const session = await scRepo.createSession({
    routine_id: routineId,
    session_date: date,
    started_at: new Date().toISOString(),
    accumulated_seconds: 0,
    current_item_id: routine.items[0].id,
    status: 'running'
  })
  uiRef().bump()
  return { session, routine, items: routine.items, resumed: false }
}

export async function pauseRoutineSession(sessionId) {
  const session = await scRepo.getSession(sessionId)
  if (!session) throw new Error('Session not found.')
  if (session.status !== 'running') return session
  const elapsed = sessionElapsedSeconds(session)
  uiRef().bump()
  return scRepo.updateSession(sessionId, {
    status: 'paused',
    paused_at: new Date().toISOString(),
    accumulated_seconds: elapsed
  })
}

export async function resumeRoutineSession(sessionId) {
  const session = await scRepo.getSession(sessionId)
  if (!session) throw new Error('Session not found.')
  if (session.status !== 'paused') return session
  uiRef().bump()
  return scRepo.updateSession(sessionId, {
    status: 'running',
    paused_at: null,
    started_at: new Date().toISOString()
  })
}

export async function setSessionCurrentItem(sessionId, itemId) {
  await scRepo.updateSession(sessionId, { current_item_id: itemId })
  uiRef().bump()
}

export async function finishRoutineSession(sessionId, { completed = true } = {}) {
  const session = await scRepo.getSession(sessionId)
  if (!session) throw new Error('Session not found.')
  const elapsed = sessionElapsedSeconds(session)
  const saved = await scRepo.updateSession(sessionId, {
    status: completed ? 'completed' : 'cancelled',
    ended_at: new Date().toISOString(),
    accumulated_seconds: elapsed,
    current_item_id: null,
    paused_at: null
  })
  const routine = await scRepo.getRoutine(session.routine_id)
  let summary = []
  if (completed) {
    const completions = await scRepo.listCompletionsInRange(session.session_date, session.session_date)
    summary = completions.filter(item => Number(item.routine_id) === Number(session.routine_id))
    if (routine?.habit_id) await ensureHabitCompletion(routine.habit_id, session.session_date)
    uiRef().notify('Routine finished. Only confirmed activities count as complete.')
  } else {
    uiRef().notify('Routine session closed', 'info')
  }
  uiRef().bump()
  return { session: saved, routine, summary, elapsedSeconds: elapsed }
}

export async function getSelfCareDashboard(date = todayISO()) {
  const settings = settingsRef()
  const today = await getSelfCareDay(date)
  const weekStart = startOfWeek(date, settings.weekStart)
  const weekEnd = addDays(weekStart, 6)
  const monthStart = startOfMonth(date)
  const monthEnd = endOfMonth(date)
  const routines = await listRoutinesWithItems({ includeArchived: false })
  const routinesForStats = routines.map(routine => ({ ...routine, itemIds: routine.items.map(item => item.id) }))
  const [weekCompletions, monthCompletions, recentCompletions] = await Promise.all([
    scRepo.listCompletionsInRange(weekStart, weekEnd),
    scRepo.listCompletionsInRange(monthStart, monthEnd),
    scRepo.listCompletionsInRange(addDays(date, -30), date)
  ])
  const weekConsistency = routineConsistency(routinesForStats, weekCompletions, weekStart, weekEnd)
  const monthConsistency = routineConsistency(routinesForStats, monthCompletions, monthStart, monthEnd)
  const completionsByRoutine = new Map()
  for (const completion of recentCompletions) {
    if (!completionsByRoutine.has(completion.routine_id)) completionsByRoutine.set(completion.routine_id, [])
    completionsByRoutine.get(completion.routine_id).push(completion)
  }
  const routineMap = new Map(routines.map(routine => [Number(routine.id), routine]))
  const protectedByRoutine = new Map()
  try {
    const usage = await listProtectionUsage()
    for (const row of usage) {
      if (row.streak_type !== 'selfcare' || !String(row.streak_key).startsWith('routine:')) continue
      const routineId = Number(String(row.streak_key).slice('routine:'.length))
      if (!protectedByRoutine.has(routineId)) protectedByRoutine.set(routineId, [])
      protectedByRoutine.get(routineId).push(row.protected_date)
    }
  } catch {
    // Protection overlay is optional for stats.
  }
  const streaks = routines.map(routine => {
    const dates = (completionsByRoutine.get(routine.id) || [])
      .filter(item => item.status === 'completed')
      .map(item => item.log_date)
    const overlayDates = [...dates, ...(protectedByRoutine.get(Number(routine.id)) || [])]
    return {
      routineId: routine.id,
      name: routine.name,
      streak: routineStreak(routine, overlayDates, date)
    }
  })
  const recent = [...recentCompletions]
    .sort((a, b) => String(b.completed_at || b.log_date).localeCompare(String(a.completed_at || a.log_date)))
    .slice(0, 8)
    .map(item => ({ ...item, routine_name: routineMap.get(Number(item.routine_id))?.name || 'Routine' }))
  return {
    date,
    today,
    routines,
    weekStart,
    weekEnd,
    weekConsistency,
    monthConsistency,
    streaks,
    totalTimeWeek: selfCareTimeTotal(weekCompletions),
    totalTimeMonth: selfCareTimeTotal(monthCompletions),
    favorites: routines.filter(routine => Number(routine.is_favorite) === 1),
    recent,
    frequent: frequentActivities(recentCompletions)
  }
}

export async function createRoutineTask(routineId) {
  const routine = await scRepo.getRoutine(routineId)
  if (!routine) throw new Error('Routine not found.')
  const key = `wellness:selfcare:${routineId}`
  const existing = await taskRepo.getTaskByIdempotencyKey(key)
  const taskId = await saveTask(
    {
      title: existing ? existing.title : `Self-care: ${routine.name}`,
      description: routine.description || '',
      due_date: existing?.due_date || todayISO(),
      start_time: routine.preferred_time || null,
      category: 'Health',
      status: 'pending',
      notes: 'Created from Self-Care Routines'
    },
    { id: existing?.id ?? null, idempotencyKey: key, dedupeWindowMs: 0 }
  )
  if (Number(routine.task_id) !== Number(taskId)) await scRepo.updateRoutine(routineId, { task_id: taskId })
  uiRef().notify(existing ? 'Task already exists' : 'Task created')
  return taskId
}
