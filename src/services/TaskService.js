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
import { previewConflicts, recheckForTask, acknowledgeConflicts } from 'src/services/ConflictService'
import {
  advanceByRecurrence,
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
  findRecentDuplicate,
  normalizeIdempotencyKey
} from 'src/utils/taskDedupe'

const PRIORITIES = ['low', 'medium', 'high', 'urgent']
const STATUSES = ['pending', 'in_progress', 'completed', 'cancelled']
const RECURRENCES = ['none', 'daily', 'weekdays', 'weekly', 'monthly']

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

function normalizeSubtasks(subtasks) {
  if (!Array.isArray(subtasks)) return undefined
  return subtasks
    .map(item => ({
      title: String(item.title || '').trim(),
      is_done: Boolean(item.is_done)
    }))
    .filter(item => item.title)
}

function buildTaskData(data, existing = null) {
  const title = String(data.title || '').trim()
  if (!title) throw new Error('Task title is required.')
  const dueDate = data.due_date || existing?.due_date
  if (!isValidISO(dueDate)) throw new Error('Choose a valid due date.')

  const priority = PRIORITIES.includes(data.priority) ? data.priority : (existing?.priority || 'medium')
  const status = STATUSES.includes(data.status) ? data.status : (existing?.status || 'pending')
  let recurrence = RECURRENCES.includes(data.recurrence) ? data.recurrence : (existing?.recurrence || 'none')
  const isRecurring = data.is_recurring ?? (recurrence !== 'none')
  if (!isRecurring) recurrence = 'none'
  else if (recurrence === 'none') recurrence = 'daily'

  const startTime = data.start_time || null
  const endTime = data.end_time || null
  if (startTime && endTime && endTime < startTime) {
    throw new Error('End time must be after the start time.')
  }

  let completedAt = existing?.completed_at ?? null
  if (status === 'completed' && !completedAt) completedAt = new Date().toISOString()
  if (status !== 'completed') completedAt = null

  return {
    title,
    description: String(data.description ?? existing?.description ?? '').trim(),
    due_date: dueDate,
    start_time: startTime,
    end_time: endTime,
    priority,
    category: String(data.category || existing?.category || 'Personal').trim() || 'Personal',
    color: data.color || existing?.color || '#FFC9B5',
    status,
    is_recurring: isRecurring ? 1 : 0,
    recurrence,
    reminder_at: data.reminder_at || null,
    notes: String(data.notes ?? existing?.notes ?? '').trim(),
    sort_order: data.sort_order !== undefined ? Number(data.sort_order) : existing?.sort_order,
    completed_at: completedAt,
    goal_id: data.goal_id !== undefined ? (data.goal_id ? Number(data.goal_id) : null) : (existing?.goal_id ?? null),
    goal_milestone_id: data.goal_milestone_id !== undefined
      ? (data.goal_milestone_id ? Number(data.goal_milestone_id) : null)
      : (existing?.goal_milestone_id ?? null)
  }
}

export async function getDayTasks(date) {
  const tasks = await taskRepo.listTasksByDate(date)
  const subtasks = await taskRepo.getSubtasksForTasks(tasks.map(task => task.id))
  const grouped = {}
  for (const subtask of subtasks) {
    if (!grouped[subtask.task_id]) grouped[subtask.task_id] = []
    grouped[subtask.task_id].push(subtask)
  }
  return tasks.map(task => ({ ...task, subtasks: grouped[task.id] || [] }))
}

export async function getTasksWithSubtasksInRange(startDate, endDate) {
  const tasks = await taskRepo.listTasksInRange(startDate, endDate)
  const subtasks = await taskRepo.getSubtasksForTasks(tasks.map(task => task.id))
  const grouped = {}
  for (const subtask of subtasks) {
    if (!grouped[subtask.task_id]) grouped[subtask.task_id] = []
    grouped[subtask.task_id].push(subtask)
  }
  return tasks.map(task => ({ ...task, subtasks: grouped[task.id] || [] }))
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
    const nextOrder = Number(existing.is_recurring) && existing.recurrence !== 'none'
      ? await taskRepo.nextSortOrder(advanceByRecurrence(existing.due_date, existing.recurrence))
      : 0

    await transaction(async () => {
      await taskRepo.setTaskStatus(taskId, 'completed', now)
      if (Number(existing.is_recurring) && existing.recurrence !== 'none') {
        const nextDue = advanceByRecurrence(existing.due_date, existing.recurrence)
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
  if (!STATUSES.includes(status)) throw new Error('Invalid task status.')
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
  { id = null, subtasks, idempotencyKey = null, dedupeWindowMs = DEFAULT_DUPLICATE_WINDOW_MS, saveAnyway = false } = {}
) {
  const previewConflictsList = await previewTaskConflicts(data, id).catch(() => [])
  const existing = id ? await taskRepo.getTask(id) : null
  const ui = uiRef()
  const payload = buildTaskData(data, existing)
  const cleanSubtasks = normalizeSubtasks(subtasks)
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
      ui.notify('That task is already here.', 'info')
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
  if (previewConflictsList.length && saveAnyway) {
    try {
      const savedTask = await taskRepo.getTask(taskId)
      const fresh = savedTask
        ? await previewTaskConflicts({
            title: savedTask.title,
            due_date: savedTask.due_date,
            start_time: savedTask.start_time,
            end_time: savedTask.end_time,
            priority: savedTask.priority,
            status: savedTask.status
          }, savedTask.id).catch(() => [])
        : []
      await acknowledgeConflicts(fresh.length ? fresh : previewConflictsList, { note: 'Saved scheduled task anyway' })
    } catch {
      // Conflict history is best-effort.
    }
  }
  if (data?.start_time || data?.start_at) {
    try {
      const savedTask = await taskRepo.getTask(taskId)
      await recheckForTask(savedTask)
    } catch (error) {
      console.warn('[Dawn Planner] Task conflict recheck skipped:', error)
    }
  }

  ui.notify(existing ? 'Task updated' : 'Task added')
  return taskId
}

export async function deleteTaskById(id) {
  await cancelRecord('task', id)
  await revokeTaskActivities(id)
  await taskRepo.deleteTask(id)
  uiRef().notify('Task deleted', 'info')
  uiRef().bump()
}

export async function duplicateTaskById(id, newDate = null) {
  const copyId = await taskRepo.duplicateTask(id, newDate)
  const copy = await taskRepo.getTask(copyId)
  if (copy?.reminder_at) {
    if (newDate && newDate !== copy.due_date) {
      // duplicateTask keeps the original due date unless a new one is provided.
    }
    await syncTaskReminder(copy)
  }
  uiRef().notify('Task duplicated')
  uiRef().bump()
  return copyId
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

export async function getCompletedHistory(limit = 20, offset = 0) {
  return taskRepo.listCompletedTasks(limit, offset)
}

export async function countCompletedHistory() {
  return taskRepo.countCompletedTasks()
}

export function makeReminderTimestamp(dateISO, timeHHMM) {
  return timeHHMM ? combineDateTime(dateISO, timeHHMM) : null
}
