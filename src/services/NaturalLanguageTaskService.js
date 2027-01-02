import { parseTaskInput } from 'src/utils/nlTaskParser'
import { saveTask } from 'src/services/TaskService'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { isValidISO, todayISO } from 'src/utils/dates'
import { normalizeIdempotencyKey } from 'src/utils/taskDedupe'

export async function parseInput(text, options = {}) {
  let categories = options.availableCategories
  if (!categories) {
    try { categories = await listCategories('task') } catch { categories = [] }
  }
  return parseTaskInput(text, { availableCategories: categories, now: options.now })
}

export function validateParsedTask(parsed) {
  const errors = []
  if (!parsed || !String(parsed.title || '').trim()) errors.push('Task title is required.')
  if (parsed.due_date && !isValidISO(parsed.due_date)) errors.push('Due date is not valid.')
  if (parsed.due_time && !/^\d{2}:\d{2}$/.test(parsed.due_time)) errors.push('Due time is not valid.')
  const validPriorities = ['low', 'medium', 'high', 'urgent']
  if (parsed.priority && !validPriorities.includes(parsed.priority)) errors.push('Priority is not valid.')
  const validRecurrences = ['none', 'daily', 'weekdays', 'weekly', 'monthly']
  if (parsed.recurrence && !validRecurrences.includes(parsed.recurrence)) errors.push('Recurrence is not valid.')
  return { valid: errors.length === 0, errors }
}

export function generatePreview(parsed) {
  const date = parsed.due_date || todayISO()
  return {
    title: parsed.title,
    due_date: date,
    start_time: parsed.due_time || '',
    priority: parsed.priority || 'medium',
    category: parsed.category || 'Personal',
    recurrence: parsed.recurrence || 'none',
    tags: Array.isArray(parsed.tags) ? parsed.tags.join(', ') : String(parsed.tags || ''),
    notes: '',
    _parsed: parsed
  }
}

const SUBMISSION_WINDOW_MS = 5000
// Remembers recent idempotency keys for this session so a double tap returns the first task.
const recentSubmissions = new Map()

function pruneSubmissions(now = Date.now()) {
  for (const [key, entry] of recentSubmissions) {
    if (now - entry.at >= SUBMISSION_WINDOW_MS) recentSubmissions.delete(key)
  }
}

export async function createTaskFromInput(parsed, { idempotencyKey = null } = {}) {
  const validation = validateParsedTask(parsed)
  if (!validation.valid) throw new Error(validation.errors.join(' '))
  const key = normalizeIdempotencyKey(idempotencyKey)
  if (key) {
    const recent = recentSubmissions.get(key)
    if (recent && Date.now() - recent.at < SUBMISSION_WINDOW_MS) return recent.taskId
  }
  const form = {
    title: parsed.title,
    description: parsed.description || '',
    due_date: parsed.due_date || todayISO(),
    start_time: parsed.due_time || null,
    end_time: null,
    priority: parsed.priority || 'medium',
    category: parsed.category || 'Personal',
    recurrence: parsed.recurrence || 'none',
    is_recurring: parsed.recurrence && parsed.recurrence !== 'none',
    tags: parsed.tags || '',
    notes: parsed.notes || '',
    status: 'pending'
  }
  // TaskService also checks the database by key, so a retry after a restart stays safe.
  const taskId = await saveTask(form, { idempotencyKey: key })
  if (key) {
    pruneSubmissions()
    recentSubmissions.set(key, { at: Date.now(), taskId })
  }
  return taskId
}

export function isDuplicateSubmission(key) {
  const clean = normalizeIdempotencyKey(key)
  if (!clean) return false
  const last = recentSubmissions.get(clean)
  return Boolean(last && Date.now() - last.at < SUBMISSION_WINDOW_MS)
}

export function forgetSubmission(key) {
  const clean = normalizeIdempotencyKey(key)
  if (clean) recentSubmissions.delete(clean)
}
