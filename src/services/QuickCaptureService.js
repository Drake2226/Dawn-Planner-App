// Global Quick Capture: saves captures into their real Dawn Planner modules,
// keeps unprocessed captures in the capture inbox, and converts inbox items.
import { combineDateTime, isValidISO, todayISO } from 'src/utils/dates'
import { textToRichHtml } from 'src/utils/journal'
import { normalizeIdempotencyKey, newTaskKey } from 'src/utils/taskDedupe'
import { saveTask } from 'src/services/TaskService'
import { saveEvent } from 'src/services/EventService'
import { saveJournalEntry } from 'src/services/JournalService'
import { saveTransaction } from 'src/services/FinanceService'
import { scheduleNotification } from 'src/services/NotificationService'
import { toggleHabitLog } from 'src/services/HabitService'
import { setHabitLog } from 'src/database/repositories/habitRepository'
import * as captureRepo from 'src/database/repositories/quickCaptureRepository'
import { useUiStore } from 'src/stores/ui'
import { piniaInstance } from 'src/stores'

export const CAPTURE_TYPES = [
  { value: 'task', label: 'Task' },
  { value: 'note', label: 'Note' },
  { value: 'reminder', label: 'Reminder' },
  { value: 'idea', label: 'Idea' },
  { value: 'journal', label: 'Journal' },
  { value: 'expense', label: 'Expense' },
  { value: 'habit', label: 'Habit' },
  { value: 'event', label: 'Event' }
]

export const CAPTURE_TYPE_LABELS = Object.fromEntries(CAPTURE_TYPES.map(item => [item.value, item.label]))

const REPEAT_RULES = ['none', 'daily', 'weekly', 'monthly', 'yearly']
const SUBMISSION_WINDOW_MS = 6000
const recentSubmissions = new Map()

function uiRef() {
  return useUiStore(piniaInstance)
}

function pruneSubmissions(now = Date.now()) {
  for (const [key, entry] of recentSubmissions) {
    if (now - entry.at >= SUBMISSION_WINDOW_MS) recentSubmissions.delete(key)
  }
}

export function newCaptureKey(prefix = 'capture') {
  const base = newTaskKey() || `${Date.now().toString(36)}`
  return normalizeIdempotencyKey(`${prefix}:${base}`)
}

function tagsToText(tags) {
  if (Array.isArray(tags)) return tags.map(tag => String(tag).trim()).filter(Boolean).join(', ')
  return String(tags || '').split(',').map(tag => tag.trim()).filter(Boolean).join(', ')
}

function normalizeForm(type, form = {}) {
  const data = { ...form }
  if (data.tags !== undefined) data.tags = tagsToText(data.tags)
  if (type === 'task') {
    data.title = String(data.title || '').trim()
    if (!data.title) throw new Error('Please give your task a title.')
    data.due_date = data.due_date || todayISO()
    if (!isValidISO(data.due_date)) throw new Error('Choose a valid due date.')
    const recurrence = ['none', 'daily', 'weekdays', 'weekly', 'monthly'].includes(data.recurrence) ? data.recurrence : 'none'
    data.recurrence = recurrence
    data.priority = ['low', 'medium', 'high', 'urgent'].includes(data.priority) ? data.priority : 'medium'
    data.category = String(data.category || 'Personal').trim() || 'Personal'
  } else if (type === 'event') {
    data.title = String(data.title || '').trim()
    if (!data.title) throw new Error('Please give your event a title.')
    data.start_date = data.start_date || todayISO()
    if (!isValidISO(data.start_date)) throw new Error('Choose a valid event date.')
    data.start_time = data.start_time || '09:00'
    data.end_time = data.end_time || '10:00'
    if (data.end_time <= data.start_time) throw new Error('End time must be after the start time.')
    const recurrence = ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(data.recurrence) ? data.recurrence : 'none'
    data.recurrence = recurrence
    data.category = String(data.category || 'Personal').trim() || 'Personal'
  } else if (type === 'journal') {
    data.content = String(data.content || '').trim()
    data.title = String(data.title || '').trim()
    if (!data.title && !data.content) throw new Error('Write a title or some words before saving.')
    data.entry_date = data.entry_date || todayISO()
    if (!isValidISO(data.entry_date)) throw new Error('Choose a valid journal date.')
  } else if (type === 'expense') {
    const amount = Number(data.amount)
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero.')
    data.amount = amount
    data.category = String(data.category || 'Other').trim() || 'Other'
    data.transaction_date = data.transaction_date || todayISO()
    if (!isValidISO(data.transaction_date)) throw new Error('Choose a valid transaction date.')
    data.account_id = data.account_id ? Number(data.account_id) : null
  } else if (type === 'reminder') {
    data.title = String(data.title || '').trim()
    if (!data.title) throw new Error('Please give your reminder a title.')
    if (!data.reminder_date) throw new Error('Choose a reminder date.')
    if (!data.reminder_time) throw new Error('Choose a reminder time.')
    if (!isValidISO(data.reminder_date)) throw new Error('Choose a valid reminder date.')
    data.repeat = REPEAT_RULES.includes(data.repeat) ? data.repeat : 'none'
  } else if (type === 'note' || type === 'idea') {
    data.title = String(data.title || '').trim()
    data.content = String(data.content || '').trim()
    if (!data.title && !data.content) throw new Error('Add a title or some words first.')
  } else if (type === 'habit') {
    if (!data.habit_id) throw new Error('Choose a habit.')
    data.log_date = data.log_date || todayISO()
    if (!isValidISO(data.log_date)) throw new Error('Choose a valid habit date.')
  } else {
    throw new Error('Unknown capture type.')
  }
  return data
}

function captureTitle(type, data) {
  if (data.title) return String(data.title).slice(0, 160)
  if (data.content) return String(data.content).replace(/\s+/g, ' ').slice(0, 80)
  if (type === 'expense') return `${data.category || 'Expense'} ${data.amount}`
  return CAPTURE_TYPE_LABELS[type] || 'Capture'
}

async function saveToInbox(type, data, key) {
  const existing = key ? await captureRepo.findQuickCaptureByIdempotencyKey(key) : null
  if (existing) return { inbox: true, id: existing.id, capture: existing, duplicate: true }
  const capture = await captureRepo.createQuickCapture({
    capture_type: type,
    title: captureTitle(type, data),
    content: data.content || data.description || data.note || '',
    tags: data.tags || '',
    category: data.category || '',
    related_goal_id: data.related_goal_id ? Number(data.related_goal_id) : null,
    status: 'inbox',
    payload: data,
    idempotency_key: key || null
  })
  return { inbox: true, id: capture.id, capture }
}

export async function saveCapture({ type, form = {}, idempotencyKey = null, inboxOnly = false } = {}) {
  const data = normalizeForm(type, form)
  const key = normalizeIdempotencyKey(idempotencyKey)
  const guardKey = key ? `${type}:${key}` : null
  pruneSubmissions()
  if (guardKey && recentSubmissions.has(guardKey)) {
    return { ...recentSubmissions.get(guardKey).result, duplicate: true }
  }

  let result
  if (inboxOnly && ['task', 'journal'].includes(type)) {
    result = await saveToInbox(type, data, key)
  } else if (type === 'task') {
    const taskId = await saveTask({
      title: data.title,
      description: data.description || '',
      due_date: data.due_date,
      start_time: data.start_time || data.time || null,
      end_time: null,
      priority: data.priority,
      category: data.category,
      recurrence: data.recurrence,
      is_recurring: data.recurrence !== 'none',
      tags: data.tags || '',
      notes: data.notes || ''
    }, { subtasks: [], idempotencyKey: key })
    result = { id: taskId, module: 'task' }
  } else if (type === 'event') {
    const eventId = await saveEvent({
      title: data.title,
      description: data.description || '',
      start_date: data.start_date,
      start_time: data.start_time,
      end_date: data.start_date,
      end_time: data.end_time,
      all_day: false,
      category: data.category,
      color: '#C9E1FA',
      recurrence: data.recurrence,
      location: data.location || '',
      reminder_minutes: 15
    })
    result = { id: eventId, module: 'event' }
  } else if (type === 'journal') {
    const entryId = await saveJournalEntry({
      title: data.title,
      content: textToRichHtml(data.content),
      entry_date: data.entry_date,
      category: data.category || 'Daily',
      tags: data.tags || '',
      mood: data.mood || null,
      is_favorite: 0
    })
    result = { id: entryId, module: 'journal' }
  } else if (type === 'expense') {
    const txId = await saveTransaction({
      type: 'expense',
      amount: data.amount,
      account_id: data.account_id,
      category: data.category,
      note: data.note || data.description || '',
      transaction_date: data.transaction_date,
      is_recurring: false,
      recurrence: 'none',
      parent_id: null
    }, { idempotencyKey: key })
    result = { id: txId, module: 'transaction' }
  } else if (type === 'reminder') {
    const at = combineDateTime(data.reminder_date, data.reminder_time)
    // scheduleNotification treats repeat 'none' in the past as invalid and returns null.
    if (data.repeat === 'none') {
      const when = new Date(at)
      if (!Number.isNaN(when.getTime()) && when.getTime() <= Date.now()) {
        throw new Error('Choose a future date and time for this reminder.')
      }
    }
    const row = await scheduleNotification({
      module: 'custom',
      recordId: null,
      title: data.title,
      body: data.note || '',
      at,
      repeatRule: data.repeat || 'none',
      requestPermission: data.requestPermission !== false
    })
    if (!row) throw new Error('This reminder time is not valid.')
    uiRef().bump()
    result = { id: row.id, module: 'reminder' }
  } else if (type === 'note' || type === 'idea') {
    result = await saveToInbox(type, data, key)
  } else if (type === 'habit') {
    const completed = data.completed !== false
    const target = await toggleHabitLog(Number(data.habit_id), data.log_date, completed)
    const notes = String(data.notes || '').trim()
    if (target && notes) {
      await setHabitLog(Number(data.habit_id), data.log_date, true, notes)
    }
    result = { id: Number(data.habit_id), module: 'habit', date: data.log_date, completed: Boolean(target) }
  }

  if (guardKey) recentSubmissions.set(guardKey, { at: Date.now(), result })
  uiRef().bump()
  return result
}

// ---------- Capture inbox ----------

export async function listInboxCaptures(options = {}) {
  return captureRepo.listQuickCaptures({ status: options.status === 'all' ? null : (options.status || 'inbox'), ...options })
}

export async function listArchivedCaptures() {
  return captureRepo.listQuickCaptures({ status: 'archived' })
}

export async function getCaptureCount(status = 'inbox') {
  const rows = await captureRepo.listQuickCaptures({ status, limit: 1000 })
  return rows.length
}

export async function updateInboxCapture(id, patch = {}) {
  const existing = await captureRepo.getQuickCapture(id)
  if (!existing) throw new Error('Capture not found.')
  const payload = { ...existing.payload }
  const allowed = ['capture_type', 'title', 'content', 'tags', 'category', 'related_goal_id', 'status', 'payload']
  const clean = {}
  for (const key of allowed) if (patch[key] !== undefined) clean[key] = patch[key]
  if (patch.type !== undefined && patch.capture_type === undefined) clean.capture_type = patch.type
  if (patch.category !== undefined) clean.category = String(patch.category || '').trim()
  if (patch.related_goal_id !== undefined) clean.related_goal_id = patch.related_goal_id ? Number(patch.related_goal_id) : null
  if (patch.payload) clean.payload = { ...payload, ...patch.payload }
  const updated = await captureRepo.updateQuickCapture(id, clean)
  uiRef().bump()
  return updated
}

export async function archiveInboxCapture(id) {
  const updated = await captureRepo.updateQuickCapture(id, { status: 'archived', processed_at: new Date().toISOString() })
  uiRef().bump()
  return updated
}

export async function restoreInboxCapture(id) {
  const updated = await captureRepo.updateQuickCapture(id, { status: 'inbox', processed_at: null })
  uiRef().bump()
  return updated
}

export async function deleteInboxCapture(id) {
  await captureRepo.deleteQuickCapture(id)
  uiRef().bump()
}

export async function convertCaptureToTask(id, overrides = {}) {
  const capture = await captureRepo.getQuickCapture(id)
  if (!capture) throw new Error('Capture not found.')
  if (capture.linked_module === 'task' && capture.linked_record_id) {
    return { taskId: Number(capture.linked_record_id), duplicate: true }
  }
  const payload = capture.payload || {}
  const title = String(overrides.title || capture.title || capture.content || '').trim()
  if (!title) throw new Error('Add a title before converting this capture.')
  const dueDate = overrides.due_date || payload.due_date || payload.date || payload.reminder_date || payload.start_date || todayISO()
  const recurrence = ['none', 'daily', 'weekdays', 'weekly', 'monthly'].includes(payload.recurrence) ? payload.recurrence : 'none'
  const taskId = await saveTask({
    title,
    description: capture.content && capture.content !== title ? capture.content : (payload.description || payload.content || ''),
    due_date: isValidISO(dueDate) ? dueDate : todayISO(),
    start_time: payload.start_time || payload.time || payload.reminder_time || null,
    end_time: null,
    priority: overrides.priority || payload.priority || 'medium',
    category: overrides.category || capture.category || payload.category || 'Personal',
    recurrence,
    is_recurring: recurrence !== 'none',
    tags: overrides.tags || capture.tags || payload.tags || '',
    notes: capture.content && capture.content !== title ? '' : (payload.note || payload.notes || ''),
    goal_id: overrides.goal_id ?? capture.related_goal_id ?? payload.goal_id ?? payload.related_goal_id ?? null
  }, { subtasks: [], idempotencyKey: `inbox-task:${capture.id}` })
  const updated = await captureRepo.updateQuickCapture(capture.id, {
    status: 'processed',
    linked_module: 'task',
    linked_record_id: taskId,
    processed_at: new Date().toISOString()
  })
  uiRef().bump()
  uiRef().notify('Capture converted to a task')
  return { taskId, capture: updated }
}

export async function convertCaptureToJournal(id, overrides = {}) {
  const capture = await captureRepo.getQuickCapture(id)
  if (!capture) throw new Error('Capture not found.')
  if (capture.linked_module === 'journal' && capture.linked_record_id) {
    return { entryId: Number(capture.linked_record_id), duplicate: true }
  }
  const payload = capture.payload || {}
  const content = String(overrides.content || capture.content || capture.title || '').trim()
  if (!content) throw new Error('Add some content before converting this capture.')
  const entryDate = payload.entry_date || payload.date || todayISO()
  const entryId = await saveJournalEntry({
    title: capture.title || 'Inbox capture',
    content: textToRichHtml(content),
    entry_date: isValidISO(entryDate) ? entryDate : todayISO(),
    category: 'Daily',
    tags: tagsToText(capture.tags || payload.tags || ''),
    mood: payload.mood || null,
    is_favorite: 0
  })
  const updated = await captureRepo.updateQuickCapture(capture.id, {
    status: 'processed',
    linked_module: 'journal',
    linked_record_id: entryId,
    processed_at: new Date().toISOString()
  })
  uiRef().bump()
  uiRef().notify('Capture converted to a journal entry')
  return { entryId, capture: updated }
}

export async function convertCaptureToNote(id) {
  const capture = await captureRepo.getQuickCapture(id)
  if (!capture) throw new Error('Capture not found.')
  const updated = await captureRepo.updateQuickCapture(capture.id, {
    capture_type: 'note',
    status: 'processed',
    linked_module: 'note',
    linked_record_id: capture.id,
    processed_at: new Date().toISOString()
  })
  uiRef().bump()
  uiRef().notify('Capture saved as a note')
  return { capture: updated }
}

export async function linkCaptureToGoal(id, goalId) {
  return updateInboxCapture(id, { related_goal_id: goalId || null })
}
