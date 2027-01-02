import { runExclusive, transaction } from 'src/database/connection'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import {
  awardDailyBonus,
  evaluateAchievements,
  revokeActivity,
  trackActivity
} from 'src/services/GamificationService'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'
import {
  previewConflicts,
  recheckRange,
  acknowledgeConflicts
} from 'src/services/ConflictService'
import { calendarAdapter } from 'src/database/repositories/calendarAdapter'
import {
  listLocationReminders,
  deleteLocationReminder
} from 'src/services/calendarEngine'
import {
  addDays,
  combineDateTime,
  diffDays,
  formatTime,
  isValidISO,
  parseLocalDateTime,
  toLocalDateTimeInput,
  todayISO
} from 'src/utils/dates'
import {
  buildRecurringKey,
  DEFAULT_DUPLICATE_WINDOW_MS,
  DUPLICATE_GUARD_MS,
  findRecentDuplicate,
  normalizeIdempotencyKey,
  recentDuplicateCopy
} from 'src/utils/taskDedupe'
import {
  buildTaskPayload,
  nextRecurringDueDate,
  normalizeTaskSubtasks,
  TASK_STATUSES
} from 'src/utils/taskRules'

const recentDuplicates = new Map()

// Serializes work for one task id so two quick taps cannot both pass a status check.
const taskLocks = new Map()
function withTaskLock(taskId, work) {
  const key = String(taskId)
  const previous = taskLocks.get(key) || Promise.resolve()
  const next = previous.then(work, work)
  const settled = next.then(() => undefined, () => undefined).finally(() => {
    if (taskLocks.get(key) === settled) taskLocks.delete(key)
  })
  taskLocks.set(key, settled)
  return next
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function uiRef() {
  return useUiStore(piniaInstance)
}

function shiftLocalDateTime(value, days) {
  const parsed = parseLocalDateTime(value)
  if (!parsed) return null
  parsed.setDate(parsed.getDate() + Number(days || 0))
  return toLocalDateTimeInput(parsed)
}

async function attachSubtasks(tasks = []) {
  const subtasks = await taskRepo.getSubtasksForTasks(tasks.map(task => task.id))
  const grouped = {}
  for (const subtask of subtasks) {
    if (!grouped[subtask.task_id]) grouped[subtask.task_id] = []
    grouped[subtask.task_id].push(subtask)
  }
  return tasks.map(task => ({ ...task, subtasks: grouped[task.id] || [] }))
}

export async function getDayTasks(date) {
  return attachSubtasks(await taskRepo.listTasksByDate(date))
}

export async function getTasksWithSubtasksInRange(startDate, endDate) {
  return attachSubtasks(await taskRepo.listTasksInRange(startDate, endDate))
}

export async function getFilteredTasks(filters = {}) {
  const rows = await taskRepo.listTasksFiltered({ ...filters, today: filters.today || todayISO() })
  return attachSubtasks(rows)
}

export async function getOverdueTasks(today = todayISO()) {
  return attachSubtasks(await taskRepo.listOverdueTasks(today))
}

export async function getUpcomingTasks(today = todayISO(), limit = 20) {
  return attachSubtasks(await taskRepo.listUpcomingTasks(today, limit))
}

export async function getTaskWithSubtasks(id) {
  const task = await taskRepo.getTask(id)
  if (!task) return null
  return { ...task, subtasks: await taskRepo.getSubtasks(id) }
}

export async function syncTaskReminder(task) {
  if (!task) return
  if (!task.reminder_at || ['completed', 'cancelled'].includes(task.status)) {
    await cancelRecord('task', task.id)
    return
  }
  const timeFormat = settingsRef().timeFormat
  const detail = task.start_time
    ? `Starts at ${formatTime(task.start_time, timeFormat)}`
    : 'Your planned task is coming up.'
  await scheduleNotification({
    module: 'task',
    recordId: task.id,
    title: `Task: ${task.title}`,
    body: detail,
    at: task.reminder_at
  })
}

async function evaluateDailyBonus() {
  if (!settingsRef().gamification) return
  const today = todayISO()
  const tasks = await taskRepo.listTasksByDate(today)
  if (!tasks.length) return
  const hasCompleted = tasks.some(task => task.status === 'completed')
  const hasOpen = tasks.some(task => ['pending', 'in_progress'].includes(task.status))
  if (!hasCompleted || hasOpen) return
  await awardDailyBonus(today)
}

function revokeTaskActivities(taskId, extra = {}) {
  return revokeActivity({
    activityType: 'task_completed',
    sourceType: 'task',
    sourceId: taskId,
    alsoTypes: ['priority_task_completed', 'overdue_task_completed'],
    ...extra
  })
}

// Marks a task complete or re-opens it. Completing a recurring task schedules its next copy.
export async function applyCompletion(taskId, completed = true) {
  return withTaskLock(taskId, () => applyCompletionUnlocked(taskId, completed))
}

async function applyCompletionUnlocked(taskId, completed = true) {
  const existing = await taskRepo.getTask(taskId)
  if (!existing) throw new Error('Task not found.')
  const ui = uiRef()
  const settings = settingsRef()

  if (completed) {
    if (existing.status === 'completed') return existing
    let nextTaskId = null
    const now = new Date().toISOString()
    const subtasks = await taskRepo.getSubtasks(taskId)
    const nextDue = Number(existing.is_recurring) && existing.recurrence !== 'none'
      ? nextRecurringDueDate(existing.due_date, existing.recurrence, { fromDate: todayISO() })
      : null
    const nextOrder = nextDue ? await taskRepo.nextSortOrder(nextDue) : 0

    await transaction(async () => {
      await taskRepo.setTaskStatus(taskId, 'completed', now)
      if (Number(existing.is_recurring) && existing.recurrence !== 'none' && nextDue) {
        const nextReminder = existing.reminder_at
          ? shiftLocalDateTime(existing.reminder_at, diffDays(existing.due_date, nextDue))
          : null
        const recurringKey = buildRecurringKey(existing.id, nextDue)
        // Re-completing a reopened task must reuse its next copy, not add a second one.
        const existingNext = recurringKey ? await taskRepo.getTaskByIdempotencyKey(recurringKey) : null
        if (existingNext) {
          nextTaskId = existingNext.id
        } else {
          nextTaskId = await taskRepo.createTask(
            {
              ...existing,
              due_date: nextDue,
              status: 'pending',
              completed_at: null,
              reminder_at: nextReminder,
              is_recurring: 1,
              sort_order: nextOrder,
              idempotency_key: recurringKey
            },
            subtasks.map(subtask => ({ title: subtask.title, is_done: 0 }))
          )
        }
      }
    })

    await cancelRecord('task', taskId)
    if (nextTaskId) {
      const nextTask = await taskRepo.getTask(nextTaskId)
      await syncTaskReminder(nextTask)
    }

    if (settings.gamification) {
      const title = `Task: ${existing.title}`
      await trackActivity({
        activityType: 'task_completed',
        sourceType: 'task',
        sourceId: taskId,
        title,
        metadata: { priority: existing.priority, due_date: existing.due_date }
      })
      if (['high', 'urgent'].includes(existing.priority)) {
        await trackActivity({
          activityType: 'priority_task_completed',
          sourceType: 'task',
          sourceId: taskId,
          title
        })
      }
      const today = todayISO()
      if (existing.due_date && existing.due_date < today) {
        await trackActivity({
          activityType: 'overdue_task_completed',
          sourceType: 'task',
          sourceId: taskId,
          title
        })
      }
      await evaluateDailyBonus()
      await evaluateAchievements()
    }

    ui.bump()
    return taskRepo.getTask(taskId)
  }

  await revokeTaskActivities(taskId)
  await taskRepo.setTaskStatus(taskId, 'pending', null)
  const reopened = await taskRepo.getTask(taskId)
  await syncTaskReminder(reopened)
  ui.bump()
  return reopened
}

export async function toggleTaskComplete(taskId, completed = null) {
  const existing = await taskRepo.getTask(taskId)
  if (!existing) throw new Error('Task not found.')
  const target = completed === null ? existing.status !== 'completed' : Boolean(completed)
  return applyCompletion(taskId, target)
}

export async function setTaskStatus(taskId, status) {
  if (!TASK_STATUSES.includes(status)) throw new Error('Invalid task status.')
  const existing = await taskRepo.getTask(taskId)
  if (!existing) throw new Error('Task not found.')
  if (status === 'completed') return applyCompletion(taskId, true)
  if (existing.status === 'completed') {
    await revokeTaskActivities(taskId)
    await taskRepo.setTaskStatus(taskId, status, null)
    const updated = await taskRepo.getTask(taskId)
    await syncTaskReminder(updated)
    uiRef().bump()
    return updated
  }
  await taskRepo.setTaskStatus(taskId, status, null)
  const updated = await taskRepo.getTask(taskId)
  await syncTaskReminder(updated)
  uiRef().bump()
  return updated
}

export async function previewTaskConflicts(form = {}, excludeId = null) {
  if (!form || (!form.start_time && !form.start_at)) return []
  return previewConflicts({
    item_type: 'task',
    id: excludeId || null,
    title: form.title || 'Task',
    due_date: form.due_date,
    start_time: form.start_time,
    end_time: form.end_time,
    start_at: form.start_at,
    end_at: form.end_at,
    priority: form.priority || 'medium',
    status: form.status || 'pending'
  })
}

export async function saveTask(
  data,
  {
    id = null,
    subtasks,
    idempotencyKey = null,
    dedupeWindowMs = DEFAULT_DUPLICATE_WINDOW_MS,
    saveAnyway = false,
    notify = true
  } = {}
) {
  const previewConflictsList = await previewTaskConflicts(data, id).catch(() => [])
  const existing = id ? await taskRepo.getTask(id) : null
  const ui = uiRef()
  const payload = buildTaskPayload(data, existing)
  const cleanSubtasks = normalizeTaskSubtasks(subtasks)
  const idemKey = normalizeIdempotencyKey(idempotencyKey)
  let taskId = id
  let shouldComplete = false

  if (!existing) {
    // Creating is serialized so a fast double submit cannot insert two rows.
    const created = await runExclusive(async () => {
      if (idemKey) {
        const byKey = await taskRepo.getTaskByIdempotencyKey(idemKey)
        if (byKey) return { id: byKey.id, duplicate: true }
      }
      if (dedupeWindowMs > 0) {
        const since = new Date(Date.now() - dedupeWindowMs).toISOString()
        const recent = await taskRepo.listTasksCreatedSince(since)
        const match = findRecentDuplicate(recent, payload, { windowMs: dedupeWindowMs })
        if (match) return { id: match.id, duplicate: true }
      }
      const order = payload.sort_order !== undefined ? payload.sort_order : await taskRepo.nextSortOrder(payload.due_date)
      const newId = await taskRepo.createTask(
        {
          ...payload,
          status: payload.status === 'completed' ? 'pending' : payload.status,
          completed_at: null,
          sort_order: order,
          idempotency_key: idemKey
        },
        cleanSubtasks || []
      )
      return { id: newId, duplicate: false }
    })
    taskId = created.id
    if (created.duplicate) {
      if (notify) ui.notify('That task is already here.', 'info')
      return taskId
    }
    shouldComplete = payload.status === 'completed'
  } else {
    const becomingComplete = payload.status === 'completed' && existing.status !== 'completed'
    shouldComplete = becomingComplete
    const updateData = { ...payload }
    if (becomingComplete) {
      updateData.status = existing.status === 'completed' ? 'completed' : 'pending'
      updateData.completed_at = existing.completed_at ?? null
    }
    await taskRepo.updateTask(id, updateData, cleanSubtasks)
    if (existing.status === 'completed' && payload.status !== 'completed') {
      await revokeTaskActivities(taskId)
    }
  }

  if (shouldComplete) {
    await applyCompletion(taskId, true)
  } else {
    const saved = await taskRepo.getTask(taskId)
    await syncTaskReminder(saved)
    ui.bump()
  }

  // Keep persisted scheduling conflicts and the dashboard in sync with timed tasks.
  const savedTask = await taskRepo.getTask(taskId)
  if (saveAnyway) {
    try {
      const fresh = savedTask?.start_time
        ? await previewTaskConflicts({
            title: savedTask.title,
            due_date: savedTask.due_date,
            start_time: savedTask.start_time,
            end_time: savedTask.end_time,
            priority: savedTask.priority,
            status: savedTask.status
          }, savedTask.id).catch(() => [])
        : []
      const conflicts = fresh.length ? fresh : previewConflictsList
      if (conflicts.length) {
        await acknowledgeConflicts(conflicts, { note: 'Saved scheduled task anyway' })
      }
    } catch {
      // Conflict history is best-effort.
    }
  }

  // Recheck whenever timing is added, changed, removed or moved to another day.
  const recheckDates = new Set()
  if (savedTask?.start_time && savedTask.due_date) recheckDates.add(savedTask.due_date)
  if (existing?.start_time && existing.due_date) recheckDates.add(existing.due_date)
  const timingTouched = Boolean(
    data?.start_time || data?.end_time || data?.start_at || data?.end_at ||
    existing?.start_time
  )
  if (timingTouched) {
    for (const dateValue of recheckDates) {
      try {
        await recheckRange({
          rangeStart: addDays(dateValue, -1),
          rangeEnd: addDays(dateValue, 1)
        })
      } catch (error) {
        console.warn('[Dawn Planner] Task conflict recheck skipped:', error)
      }
    }
  }

  if (notify) ui.notify(existing ? 'Task updated' : 'Task added')
  return taskId
}

export async function deleteTaskById(id, { notify = true } = {}) {
  const existing = await taskRepo.getTask(id)
  await cancelRecord('task', id)
  await revokeTaskActivities(id)
  try {
    const linked = await listLocationReminders(calendarAdapter, { linkedType: 'task', linkedId: id })
    for (const reminder of linked) {
      await deleteLocationReminder(calendarAdapter, reminder.id)
    }
  } catch {
    // Calendar tables may not exist yet on very old databases.
  }
  await taskRepo.deleteTask(id)
  if (existing?.due_date) {
    try {
      await recheckRange({
        rangeStart: addDays(existing.due_date, -1),
        rangeEnd: addDays(existing.due_date, 1)
      })
    } catch {
      // Conflict cleanup is best-effort.
    }
  }
  if (notify) uiRef().notify('Task deleted', 'info')
  uiRef().bump()
}

function duplicatedReminder(original, dueDate) {
  if (!original?.reminder_at) return null
  let reminder = original.reminder_at
  if (dueDate && original.due_date && dueDate !== original.due_date) {
    const shifted = shiftLocalDateTime(reminder, diffDays(original.due_date, dueDate))
    if (shifted) reminder = shifted
  }
  const parsed = parseLocalDateTime(reminder)
  if (!parsed || parsed.getTime() <= Date.now()) return null
  return reminder
}

export async function duplicateTaskById(id, newDate = null) {
  const guardKey = `${id}:${newDate || ''}`
  const result = await withTaskLock(id, async () => {
    const previous = recentDuplicateCopy(recentDuplicates.get(guardKey))
    if (previous !== null && await taskRepo.getTask(previous)) {
      return { copyId: previous, reused: true }
    }
    const original = await taskRepo.getTask(id)
    if (!original) throw new Error('Task not found.')
    const dueDate = newDate || original.due_date
    const reminderAt = duplicatedReminder(original, dueDate)
    const nextCopyId = await taskRepo.duplicateTask(id, newDate, { reminderAt })
    const now = Date.now()
    recentDuplicates.set(guardKey, { at: now, copyId: nextCopyId })
    for (const [key, entry] of recentDuplicates) {
      if (now - entry.at > DUPLICATE_GUARD_MS) recentDuplicates.delete(key)
    }
    return { copyId: nextCopyId, reused: false }
  })
  if (result.reused) return result.copyId
  const copy = await taskRepo.getTask(result.copyId)
  if (copy) await syncTaskReminder(copy)
  uiRef().notify('Task duplicated')
  uiRef().bump()
  return result.copyId
}

export async function moveIncompleteTasks(fromDate, toDate) {
  if (!isValidISO(fromDate) || !isValidISO(toDate)) throw new Error('Choose valid dates.')
  if (fromDate === toDate) return 0
  const ids = await taskRepo.moveIncompleteTasks(fromDate, toDate)
  for (const id of ids) {
    await cancelRecord('task', id)
  }
  if (ids.length) {
    uiRef().notify(`${ids.length} unfinished ${ids.length === 1 ? 'task' : 'tasks'} moved`)
    uiRef().bump()
  } else {
    uiRef().notify('There are no unfinished tasks to move.', 'info')
  }
  return ids.length
}

export async function reorderTasks(orderedIds) {
  await taskRepo.reorderTasks(orderedIds)
  uiRef().bump()
}

export async function addSubtask(taskId, title) {
  const clean = String(title || '').trim()
  if (!clean) throw new Error('Subtask title is required.')
  const existing = await taskRepo.getSubtasks(taskId)
  const id = await taskRepo.insertSubtask(taskId, { title: clean, is_done: 0, sort_order: existing.length }, existing.length)
  uiRef().bump()
  return id
}

export async function toggleSubtask(subtask) {
  await taskRepo.updateSubtask(subtask.id, { is_done: subtask.is_done ? 1 : 0 })
  uiRef().bump()
}

export async function deleteSubtask(id) {
  await taskRepo.deleteSubtask(id)
  uiRef().bump()
}

export async function updateTaskClassification(taskId, { is_urgent, is_important } = {}) {
  const existing = await taskRepo.getTask(taskId)
  if (!existing) throw new Error('Task not found.')
  const urgent = is_urgent === undefined ? existing.is_urgent : (is_urgent ? 1 : 0)
  const important = is_important === undefined ? existing.is_important : (is_important ? 1 : 0)
  await saveTask(
    {
      ...existing,
      title: existing.title,
      due_date: existing.due_date,
      is_urgent: urgent,
      is_important: important
    },
    { id: taskId, notify: false }
  )
  return taskRepo.getTask(taskId)
}

function uniqueTaskIds(ids = []) {
  const source = Array.isArray(ids) ? ids : [ids]
  return [...new Set(source.map(Number).filter(id => Number.isInteger(id) && id > 0))]
}

export async function bulkCompleteTasks(ids = []) {
  const list = uniqueTaskIds(ids)
  let completed = 0
  for (const id of list) {
    const task = await taskRepo.getTask(id)
    if (!task || task.status === 'completed') continue
    await applyCompletion(id, true)
    completed += 1
  }
  if (completed) {
    uiRef().notify(`${completed} ${completed === 1 ? 'task' : 'tasks'} completed`)
  }
  return completed
}

export async function bulkDeleteTasks(ids = []) {
  const list = uniqueTaskIds(ids)
  let deleted = 0
  for (const id of list) {
    if (!(await taskRepo.getTask(id))) continue
    await deleteTaskById(id, { notify: false })
    deleted += 1
  }
  if (deleted) {
    uiRef().notify(`${deleted} ${deleted === 1 ? 'task' : 'tasks'} deleted`, 'info')
  }
  return deleted
}

export async function bulkMoveTasks(ids = [], toDate) {
  if (!isValidISO(toDate)) throw new Error('Choose a valid date.')
  const list = uniqueTaskIds(ids)
  let moved = 0
  for (const id of list) {
    const task = await taskRepo.getTask(id)
    if (!task || ['completed', 'cancelled'].includes(task.status)) continue
    const reminderAt = duplicatedReminder(task, toDate)
    await saveTask(
      { ...task, due_date: toDate, reminder_at: reminderAt || '' },
      { id, notify: false }
    )
    moved += 1
  }
  if (moved) {
    uiRef().notify(`${moved} ${moved === 1 ? 'task' : 'tasks'} moved`)
  }
  return moved
}

export async function bulkUpdateTasks(ids = [], changes = {}) {
  const list = uniqueTaskIds(ids)
  if (!list.length) return 0
  let updated = 0
  for (const id of list) {
    const task = await taskRepo.getTask(id)
    if (!task) continue
    await saveTask({ ...task, ...changes }, { id, notify: false })
    updated += 1
  }
  if (updated) {
    uiRef().notify(`${updated} ${updated === 1 ? 'task' : 'tasks'} updated`)
  }
  return updated
}

export async function getCompletedHistory(limit = 20, offset = 0) {
  return taskRepo.listCompletedTasks(limit, offset)
}

export async function countCompletedHistory() {
  return taskRepo.countCompletedTasks()
}

export function makeReminderTimestamp(dateISO, timeHHMM) {
  return timeHHMM ? combineDateTime(dateISO, timeHHMM) : null
}
