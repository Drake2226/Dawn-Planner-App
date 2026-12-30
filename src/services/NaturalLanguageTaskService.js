import { parseTaskInput } from 'src/utils/nlTaskParser'
import { saveTask } from 'src/services/TaskService'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { isValidISO, todayISO } from 'src/utils/dates'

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
    notes: '',
    _parsed: parsed
  }
}

export async function createTaskFromInput(parsed, { idempotencyKey = null } = {}) {
  const validation = validateParsedTask(parsed)
  if (!validation.valid) throw new Error(validation.errors.join(' '))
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
    notes: parsed.notes || '',
    status: 'pending'
  }
  const taskId = await saveTask(form)
  return taskId
}

// Guard against accidental duplicate submissions within a short window.
const recentSubmissions = new Map()
export function isDuplicateSubmission(key) {
  if (!key) return false
  const last = recentSubmissions.get(key)
  if (last && Date.now() - last < 5000) return true
  recentSubmissions.set(key, Date.now())
  return false
}
