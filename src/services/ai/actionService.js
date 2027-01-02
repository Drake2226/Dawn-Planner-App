// Natural Language Control actions: preview -> explicit confirmation -> write.
// Nothing is written by parsing. Every pending action stores a unique
// idempotency key; confirmation executes through the owning module service so
// its validation, conflicts, XP and notifications stay authoritative.
import * as aiRepo from 'src/database/repositories/aiRepository'
import * as habitRepo from 'src/database/repositories/habitRepository'
import { isValidISO, todayISO } from 'src/utils/dates'
import { parseScheduleDays } from 'src/utils/habitStats'
import {
  ACTION_LABELS,
  ACTION_TYPES,
  checkActionPolicy,
  generateIdempotencyKey,
  summarizeActionPreview,
  validateAiActionOutput
} from 'src/utils/ai/naturalLanguage'
import { saveTask } from 'src/services/TaskService'
import { saveEvent } from 'src/services/EventService'
import { saveJournalEntry } from 'src/services/JournalService'
import { saveHabit, toggleHabitLog } from 'src/services/HabitService'
import { saveTransaction } from 'src/services/FinanceService'

const locks = new Map()

function withActionLock(actionId, work) {
  const key = String(actionId)
  const previous = locks.get(key) || Promise.resolve()
  const next = previous.then(work, work)
  const settled = next.then(() => undefined, () => undefined).finally(() => {
    if (locks.get(key) === settled) locks.delete(key)
  })
  locks.set(key, settled)
  return next
}

async function habitContext() {
  const habits = await habitRepo.listHabits({ includeArchived: false }).catch(() => [])
  return { habits: (habits || []).map(habit => ({ id: habit.id, name: habit.name, paused: Boolean(Number(habit.paused)) })) }
}

function normalizeActionPayload(actionType, payload = {}) {
  const copy = { ...payload }
  if (actionType === 'create_task') {
    copy.title = String(copy.title || '').trim().slice(0, 200)
    if (!isValidISO(copy.due_date)) copy.due_date = todayISO()
    if (!['low', 'medium', 'high', 'urgent'].includes(copy.priority)) copy.priority = 'medium'
    copy.status = 'pending'
    if (!Array.isArray(copy.tags) && typeof copy.tags !== 'string') copy.tags = []
    if (!['none', 'daily', 'weekdays', 'weekly', 'monthly'].includes(copy.recurrence)) copy.recurrence = 'none'
    copy.is_recurring = copy.recurrence !== 'none'
  } else if (actionType === 'create_event') {
    copy.title = String(copy.title || '').trim().slice(0, 200)
    if (!isValidISO(copy.start_date)) copy.start_date = todayISO()
    if (!isValidISO(copy.end_date)) copy.end_date = copy.start_date
    copy.all_day = Boolean(copy.all_day)
    if (copy.all_day) {
      if (!/^\d{2}:\d{2}$/.test(String(copy.start_time || ''))) copy.start_time = '09:00'
      if (!/^\d{2}:\d{2}$/.test(String(copy.end_time || ''))) copy.end_time = '10:00'
    }
    copy.category = String(copy.category || 'Personal').trim() || 'Personal'
  } else if (actionType === 'create_habit') {
    copy.name = String(copy.name || '').trim().slice(0, 120)
    if (!['daily', 'weekly', 'custom'].includes(copy.frequency_type)) copy.frequency_type = 'daily'
    copy.schedule_days = Array.isArray(copy.schedule_days)
      ? [...new Set(copy.schedule_days.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b)
      : [0, 1, 2, 3, 4, 5, 6]
    copy.target_frequency = Math.max(1, Math.min(7, Math.round(Number(copy.target_frequency) || 1)))
    copy.reminder_time = copy.reminder_time ? String(copy.reminder_time).slice(0, 5) : ''
  } else if (actionType === 'create_journal_entry') {
    copy.title = String(copy.title || '').trim().slice(0, 160)
    copy.content = String(copy.content || '').trim()
    if (!isValidISO(copy.entry_date)) copy.entry_date = todayISO()
  } else if (actionType === 'add_transaction') {
    copy.type = copy.type === 'income' ? 'income' : 'expense'
    copy.amount = Number(copy.amount)
    copy.category = String(copy.category || 'Other').trim().slice(0, 80) || 'Other'
    if (!isValidISO(copy.transaction_date)) copy.transaction_date = todayISO()
  } else if (actionType === 'update_habit_plan') {
    if (copy.reminder_time !== undefined) copy.reminder_time = String(copy.reminder_time || '').slice(0, 5)
    if (copy.target_frequency !== undefined) copy.target_frequency = Math.round(Number(copy.target_frequency))
    if (copy.schedule_days !== undefined) {
      copy.schedule_days = Array.isArray(copy.schedule_days)
        ? [...new Set(copy.schedule_days.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b)
        : []
    }
  }
  return copy
}

async function validateForPreview(actionType, payload) {
  const errors = []
  if (actionType === 'create_task' && !payload.title) errors.push('Task title is required.')
  if (actionType === 'create_event') {
    if (!payload.title) errors.push('Event title is required.')
    if (payload.end_date < payload.start_date) errors.push('Event end date cannot be before the start date.')
    if (!payload.all_day) {
      if (!/^\d{2}:\d{2}$/.test(String(payload.start_time || '')) || !/^\d{2}:\d{2}$/.test(String(payload.end_time || ''))) {
        errors.push('Event start and end times are required.')
      } else if (payload.start_date === payload.end_date && payload.end_time <= payload.start_time) {
        errors.push('Event end time must be after the start time.')
      }
    }
  }
  if (actionType === 'create_habit' && !payload.name) errors.push('Habit name is required.')
  if (actionType === 'create_journal_entry' && !payload.content) errors.push('Journal content is required.')
  if (actionType === 'add_transaction') {
    if (!Number.isFinite(payload.amount) || payload.amount <= 0) errors.push('Enter an amount greater than zero.')
  }
  if (actionType === 'log_habit' || actionType === 'update_habit_plan') {
    const habit = await habitRepo.getHabit(Number(payload.habit_id)).catch(() => null)
    if (!habit) errors.push('That habit could not be found. Choose one of your existing habits.')
    if (actionType === 'log_habit') {
      if (!isValidISO(payload.date)) errors.push('Choose a valid date for the habit log.')
      else if (String(payload.date) > todayISO()) errors.push('Habits cannot be logged for future dates through Dawn AI.')
    }
    if (actionType === 'update_habit_plan') {
      const hasChange = ['target_frequency', 'reminder_time', 'schedule_days', 'frequency_type'].some(key => payload[key] !== undefined)
      if (!hasChange) errors.push('Say what you want to change about the habit plan.')
      if (payload.reminder_time !== undefined && payload.reminder_time !== '' && !/^\d{2}:\d{2}$/.test(String(payload.reminder_time))) {
        errors.push('Reminder time must use HH:MM.')
      }
      if (payload.target_frequency !== undefined && (!Number.isInteger(payload.target_frequency) || payload.target_frequency < 1 || payload.target_frequency > 7)) {
        errors.push('Weekly target must be between 1 and 7.')
      }
      if (payload.frequency_type !== undefined && !['daily', 'weekly', 'custom'].includes(payload.frequency_type)) {
        errors.push('Frequency must be daily, weekly or custom.')
      }
      if (payload.schedule_days !== undefined && !payload.schedule_days.length) {
        errors.push('Choose at least one scheduled day.')
      }
    }
  }
  return errors
}

// Creates a pending action with preview. No module data is changed here.
export async function prepareAction({
  actionType,
  label = '',
  payload = {},
  confidence = 0.6,
  conversationId = null,
  feature = 'control'
} = {}) {
  if (!ACTION_TYPES.includes(actionType)) {
    throw new Error(`Action "${actionType}" is not available in Dawn AI.`)
  }
  const normalized = normalizeActionPayload(actionType, payload)
  const policy = checkActionPolicy(actionType, normalized)
  if (!policy.allowed) throw new Error(policy.reason)
  const validation = validateAiActionOutput({
    action_type: actionType,
    label: label || ACTION_LABELS[actionType],
    payload: normalized,
    confidence
  }, await habitContext())
  if (!validation.ok) throw new Error(validation.errors.join(' '))
  const cleanPayload = validation.value.payload
  const errors = await validateForPreview(actionType, cleanPayload)
  if (errors.length) throw new Error(errors.join(' '))

  const context = actionType === 'log_habit' || actionType === 'update_habit_plan' ? await habitContext() : {}
  const preview = summarizeActionPreview({ action_type: actionType, label: label || ACTION_LABELS[actionType], payload: cleanPayload }, context)

  let idempotencyKey = ''
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const candidate = generateIdempotencyKey({ feature: 'control' })
    const existing = await aiRepo.getActionByIdempotencyKey(candidate).catch(() => null)
    if (!existing) {
      idempotencyKey = candidate
      break
    }
  }
  if (!idempotencyKey) throw new Error('Could not prepare a unique action preview. Please try again.')

  const action = await aiRepo.createActionRecord({
    conversation_id: conversationId,
    feature,
    action_type: actionType,
    label: label || ACTION_LABELS[actionType],
    preview: preview.text,
    payload: cleanPayload,
    idempotency_key: idempotencyKey
  })
  return { action, preview }
}

async function executeAction(action) {
  const type = action.action_type
  const payload = action.payload || {}
  if (type === 'create_task') {
    const id = await saveTask({
      title: payload.title,
      description: payload.description || '',
      due_date: payload.due_date,
      start_time: payload.start_time || null,
      end_time: payload.end_time || null,
      priority: payload.priority,
      category: payload.category || 'Personal',
      recurrence: payload.recurrence || 'none',
      is_recurring: Boolean(payload.recurrence && payload.recurrence !== 'none'),
      tags: payload.tags || '',
      notes: payload.notes || '',
      status: 'pending'
    }, { idempotencyKey: action.idempotency_key })
    return { record_type: 'task', record_id: id, summary: `Task created: ${payload.title}` }
  }
  if (type === 'create_event') {
    const saved = await saveEvent({
      title: payload.title,
      description: payload.description || '',
      start_date: payload.start_date,
      end_date: payload.end_date,
      start_time: payload.start_time,
      end_time: payload.end_time,
      all_day: Boolean(payload.all_day),
      category: payload.category || 'Personal',
      recurrence: 'none'
    })
    return { record_type: 'event', record_id: saved?.id ?? null, summary: `Event created: ${payload.title}` }
  }
  if (type === 'create_habit') {
    const id = await saveHabit({
      name: payload.name,
      description: '',
      category: 'Health',
      frequency_type: payload.frequency_type,
      schedule_days: payload.schedule_days,
      target_frequency: payload.target_frequency,
      reminder_time: payload.reminder_time || '',
      start_date: todayISO()
    })
    return { record_type: 'habit', record_id: id, summary: `Habit created: ${payload.name}` }
  }
  if (type === 'log_habit') {
    const habit = await habitRepo.getHabit(Number(payload.habit_id))
    if (!habit) throw new Error('Habit not found.')
    if (Number(habit.archived)) throw new Error('This habit is archived.')
    if (Number(habit.paused)) throw new Error('This habit is paused. Resume it in Habits first.')
    if (!isValidISO(payload.date)) throw new Error('Invalid habit date.')
    if (String(payload.date) > todayISO()) throw new Error('Habits cannot be logged for future dates through Dawn AI.')
    const completed = payload.completed === false ? false : true
    await toggleHabitLog(Number(habit.id), payload.date, completed)
    return { record_type: 'habit_log', record_id: Number(habit.id), summary: `Habit "${habit.name}" marked ${completed ? 'completed' : 'not completed'} for ${payload.date}.` }
  }
  if (type === 'update_habit_plan') {
    const habit = await habitRepo.getHabit(Number(payload.habit_id))
    if (!habit) throw new Error('Habit not found.')
    if (Number(habit.archived)) throw new Error('This habit is archived.')
    const form = {
      name: habit.name,
      description: habit.description || '',
      category: habit.category || 'Health',
      icon: habit.icon || 'sparkles',
      color: habit.color || '#C9EBD9',
      frequency_type: habit.frequency_type || 'daily',
      schedule_days: parseScheduleDays(habit),
      target_frequency: Number(habit.target_frequency) || 1,
      reminder_time: habit.reminder_time || '',
      start_date: habit.start_date,
      paused: Boolean(Number(habit.paused)),
      archived: Boolean(Number(habit.archived)),
      goal_id: habit.goal_id ?? null
    }
    if (payload.frequency_type !== undefined) form.frequency_type = payload.frequency_type
    if (payload.schedule_days !== undefined) form.schedule_days = payload.schedule_days
    if (payload.target_frequency !== undefined) {
      form.target_frequency = payload.target_frequency
      if (payload.frequency_type === undefined && payload.target_frequency > 1 && form.frequency_type === 'daily') {
        form.frequency_type = 'weekly'
      }
    }
    if (payload.reminder_time !== undefined) form.reminder_time = payload.reminder_time || ''
    await saveHabit(form, { id: Number(habit.id) })
    return { record_type: 'habit', record_id: Number(habit.id), summary: `Habit plan updated: ${habit.name}` }
  }
  if (type === 'create_journal_entry') {
    const id = await saveJournalEntry({
      title: payload.title || '',
      content: payload.content,
      entry_date: payload.entry_date,
      category: payload.category || 'Daily',
      tags: payload.tags || '',
      entry_type: 'text'
    })
    return { record_type: 'journal_entry', record_id: id, summary: `Journal entry saved for ${payload.entry_date}` }
  }
  if (type === 'add_transaction') {
    const id = await saveTransaction({
      type: payload.type,
      amount: payload.amount,
      category: payload.category,
      note: payload.note || '',
      transaction_date: payload.transaction_date,
      account_id: null
    }, { idempotencyKey: action.idempotency_key })
    return { record_type: 'transaction', record_id: id, summary: `${payload.type === 'income' ? 'Income' : 'Expense'} recorded: ${payload.amount}` }
  }
  throw new Error('Unsupported action type.')
}

// Explicit confirmation entry point. Calling it more than once for the same
// action never writes twice: executed actions return their stored result.
export async function confirmAction(actionId) {
  return withActionLock(actionId, async () => {
    const action = await aiRepo.getActionRecord(actionId)
    if (!action) throw new Error('Action preview not found.')
    if (action.status === 'executed') {
      return { action, alreadyExecuted: true, result: action.result || {} }
    }
    if (action.status === 'cancelled') throw new Error('This action was cancelled and cannot be confirmed.')
    if (action.status === 'failed') throw new Error('This action already failed. Create a new preview to try again.')
    if (action.status === 'confirmed') {
      throw new Error('This action was interrupted while running. Check the destination module before creating a new command.')
    }
    if (action.status !== 'pending_confirmation') throw new Error('This action is not waiting for confirmation.')
    // Double-check policy at confirmation time as well.
    const policy = checkActionPolicy(action.action_type, action.payload || {})
    if (!policy.allowed) {
      const message = policy.reason
      await aiRepo.updateActionRecord(action.id, { status: 'failed', error: message, result: {} })
      throw new Error(message)
    }
    await aiRepo.updateActionRecord(action.id, { status: 'confirmed', error: '' })
    try {
      const result = await executeAction(action)
      const updated = await aiRepo.updateActionRecord(action.id, {
        status: 'executed',
        result,
        error: '',
        executed_at: new Date().toISOString()
      })
      return { action: updated, alreadyExecuted: false, result }
    } catch (error) {
      const message = String(error?.message || 'The action could not be completed.').slice(0, 500)
      await aiRepo.updateActionRecord(action.id, { status: 'failed', error: message, result: {} }).catch(() => {})
      throw new Error(message)
    }
  })
}

export async function cancelAction(actionId) {
  return withActionLock(actionId, async () => {
    const action = await aiRepo.getActionRecord(actionId)
    if (!action) throw new Error('Action preview not found.')
    if (action.status === 'executed') throw new Error('This action was already completed and cannot be cancelled.')
    if (action.status === 'cancelled') return { action, alreadyCancelled: true }
    if (action.status !== 'pending_confirmation') throw new Error('This action can no longer be cancelled.')
    const updated = await aiRepo.updateActionRecord(action.id, { status: 'cancelled', error: '' })
    return { action: updated, alreadyCancelled: false }
  })
}

export async function getAction(actionId) {
  return aiRepo.getActionRecord(actionId)
}

export async function listPendingActions(limit = 20) {
  return aiRepo.listActions({ status: 'pending_confirmation', limit })
}

export async function listRecentActions(limit = 30) {
  return aiRepo.listActions({ limit })
}
