// Pure task form rules shared by TaskService and unit tests.
import {
  addDays,
  addMonths,
  advanceByRecurrence,
  diffDays,
  isValidISO,
  todayISO
} from './dates.js'

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent']
export const TASK_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled']
export const TASK_RECURRENCES = ['none', 'daily', 'weekdays', 'weekly', 'monthly']
export const MAX_TASK_TAGS = 20
export const MAX_TASK_TAG_LENGTH = 32

function toFlag(value, fallback = 0) {
  if (value === undefined) return fallback ? 1 : 0
  return value ? 1 : 0
}

// Tags are stored as a comma-separated string, trimmed and deduped case-insensitively.
export function normalizeTaskTags(input) {
  const items = Array.isArray(input) ? input : String(input ?? '').split(',')
  const seen = new Set()
  const result = []
  for (const raw of items) {
    const tag = String(raw ?? '')
      .trim()
      .replace(/^#+/, '')
      .replace(/\s+/g, ' ')
      .slice(0, MAX_TASK_TAG_LENGTH)
      .trim()
    if (!tag) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(tag)
    if (result.length >= MAX_TASK_TAGS) break
  }
  return result
}

export function formatTaskTags(input) {
  return normalizeTaskTags(input).join(', ')
}

export function parseTaskTags(value) {
  return normalizeTaskTags(value)
}

// Returns a normalized local reminder string, null when empty, or throws when invalid.
export function validateTaskReminder(value) {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  if (!text) return null
  const match = text.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/)
  if (!match) throw new Error('Choose a valid reminder time.')
  if (!isValidISO(match[1])) throw new Error('Choose a valid reminder time.')
  if (match[2] !== undefined) {
    const hours = Number(match[2])
    const minutes = Number(match[3])
    const seconds = Number(match[4] || 0)
    if (hours > 23 || minutes > 59 || seconds > 59) {
      throw new Error('Choose a valid reminder time.')
    }
  }
  return text
}

export function isValidTaskReminder(value) {
  try {
    validateTaskReminder(value)
    return true
  } catch {
    return false
  }
}

// Returns the next due date on/after `fromDate`. Overdue recurring tasks catch up
// to a future occurrence instead of spawning another past-due copy.
export function nextRecurringDueDate(
  dueDate,
  recurrence,
  { fromDate = todayISO(), maxIterations = 5000 } = {}
) {
  if (!isValidISO(dueDate) || !TASK_RECURRENCES.includes(recurrence) || recurrence === 'none') {
    return dueDate
  }
  const floor = isValidISO(fromDate) ? fromDate : dueDate
  const guard = Math.max(1, Number(maxIterations) || 1)

  if (recurrence === 'monthly') {
    let months = 1
    let candidate = addMonths(dueDate, months)
    while (candidate < floor && months < guard) {
      months += 1
      candidate = addMonths(dueDate, months)
    }
    return candidate
  }

  if (recurrence === 'daily' || recurrence === 'weekly') {
    const step = recurrence === 'daily' ? 1 : 7
    const first = addDays(dueDate, step)
    if (first >= floor) return first
    const gap = Math.max(0, diffDays(dueDate, floor))
    const steps = Math.max(1, Math.ceil(gap / step))
    return addDays(dueDate, steps * step)
  }

  // weekdays (and any future recurrence handled by advanceByRecurrence)
  let next = advanceByRecurrence(dueDate, recurrence)
  let iterations = 0
  while (next < floor && iterations < guard) {
    next = advanceByRecurrence(next, recurrence)
    iterations += 1
  }
  return next
}

// Keeps fields that a partial update does not mention. Empty values still clear
// optional fields, so existing callers can remove a reminder or a time slot.
export function buildTaskPayload(data = {}, existing = null, { now = new Date().toISOString() } = {}) {
  const title = String(data.title || '').trim()
  if (!title) throw new Error('Task title is required.')
  const dueDate = data.due_date || existing?.due_date
  if (!isValidISO(dueDate)) throw new Error('Choose a valid due date.')

  const priority = TASK_PRIORITIES.includes(data.priority) ? data.priority : (existing?.priority || 'medium')
  const status = TASK_STATUSES.includes(data.status) ? data.status : (existing?.status || 'pending')

  let recurrence = TASK_RECURRENCES.includes(data.recurrence) ? data.recurrence : (existing?.recurrence || 'none')
  const isRecurring = data.is_recurring ?? (recurrence !== 'none')
  if (!isRecurring) recurrence = 'none'
  else if (recurrence === 'none') recurrence = 'daily'

  const startTime = data.start_time === undefined ? (existing?.start_time ?? null) : (data.start_time || null)
  const endTime = data.end_time === undefined ? (existing?.end_time ?? null) : (data.end_time || null)
  if (startTime && endTime && endTime < startTime) {
    throw new Error('End time must be after the start time.')
  }

  const reminderInput = data.reminder_at === undefined ? (existing?.reminder_at ?? null) : data.reminder_at
  const reminderAt = validateTaskReminder(reminderInput)
  const tags = data.tags !== undefined ? formatTaskTags(data.tags) : String(existing?.tags ?? '')

  let completedAt = existing?.completed_at ?? null
  if (status === 'completed' && !completedAt) completedAt = now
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
    reminder_at: reminderAt,
    notes: String(data.notes ?? existing?.notes ?? '').trim(),
    tags,
    sort_order: data.sort_order !== undefined ? Number(data.sort_order) : existing?.sort_order,
    completed_at: completedAt,
    is_urgent: toFlag(data.is_urgent, existing?.is_urgent),
    is_important: toFlag(data.is_important, existing?.is_important),
    goal_id: data.goal_id !== undefined ? (data.goal_id ? Number(data.goal_id) : null) : (existing?.goal_id ?? null),
    goal_milestone_id: data.goal_milestone_id !== undefined
      ? (data.goal_milestone_id ? Number(data.goal_milestone_id) : null)
      : (existing?.goal_milestone_id ?? null)
  }
}

export function normalizeTaskSubtasks(subtasks) {
  if (!Array.isArray(subtasks)) return undefined
  return subtasks
    .map(item => {
      const id = Number(item?.id)
      const normalized = {
        title: String(item?.title || '').trim(),
        is_done: Boolean(Number(item?.is_done))
      }
      if (Number.isInteger(id) && id > 0) normalized.id = id
      return normalized
    })
    .filter(item => item.title)
}
