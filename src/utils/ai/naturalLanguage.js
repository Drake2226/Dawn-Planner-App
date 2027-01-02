// Natural Language Control: deterministic intent detection, safe action policy
// and local parsers. Mutating actions never execute directly; the service
// stores a pending preview and requires explicit confirmation with a unique
// idempotency key. Money transfers/payments, deletions and bulk changes are
// intentionally unsupported.
import { addDays, isValidISO, todayISO, toISO } from '../dates.js'
import { parseTaskInput } from '../nlTaskParser.js'
import { normalizedText } from './structured.js'

export const ACTION_TYPES = [
  'create_task',
  'create_event',
  'create_habit',
  'update_habit_plan',
  'log_habit',
  'create_journal_entry',
  'add_transaction'
]

export const ACTION_LABELS = {
  create_task: 'Create task',
  create_event: 'Create calendar event',
  create_habit: 'Create habit',
  update_habit_plan: 'Update habit plan',
  log_habit: 'Log habit completion',
  create_journal_entry: 'Create journal entry',
  add_transaction: 'Record transaction'
}

// Read-only navigation targets. More specific targets are checked first.
export const NAVIGATION_TARGETS = [
  { id: 'ai_daily', label: 'Daily plan', path: '/ai/daily', patterns: ['daily plan', 'daily planning', 'plan my day', 'my day plan'] },
  { id: 'ai_budget', label: 'Budget intelligence', path: '/ai/budget', patterns: ['budget intelligence', 'budget ai', 'ai budget'] },
  { id: 'ai_habits', label: 'Habit intelligence', path: '/ai/habits', patterns: ['habit intelligence', 'habit insights', 'ai habits'] },
  { id: 'ai_journal', label: 'Journal intelligence', path: '/ai/journal', patterns: ['journal intelligence', 'journal insights', 'ai journal', 'journal analysis'] },
  { id: 'ai_weekly', label: 'Weekly life review', path: '/ai/weekly', patterns: ['weekly review', 'weekly life review', 'life review', 'week review'] },
  { id: 'ai_settings', label: 'Dawn AI settings', path: '/ai/settings', patterns: ['ai settings', 'dawn ai settings', 'ai privacy', 'ai preferences'] },
  { id: 'ai', label: 'Dawn AI', path: '/ai', patterns: ['dawn ai', 'ai hub', 'ai assistant', 'ai center'] },
  { id: 'planner', label: 'Planner', path: '/planner', patterns: ['planner', 'tasks', 'to-do', 'todo list'] },
  { id: 'calendar', label: 'Calendar', path: '/calendar', patterns: ['calendar', 'schedule page'] },
  { id: 'habits', label: 'Habits', path: '/habits', patterns: ['habits', 'habit tracker'] },
  { id: 'journal', label: 'Journal', path: '/journal', patterns: ['journal'] },
  { id: 'finance', label: 'Finance', path: '/finance', patterns: ['finance', 'finances', 'budget page', 'budget'] },
  { id: 'goals', label: 'Goals', path: '/goals', patterns: ['goals', 'goal page'] },
  { id: 'weekly', label: 'Weekly planner', path: '/weekly', patterns: ['weekly planner'] },
  { id: 'wellness', label: 'Wellness', path: '/wellness', patterns: ['wellness', 'health'] },
  { id: 'productivity', label: 'Productivity Center', path: '/productivity', patterns: ['productivity', 'focus timer', 'pomodoro'] },
  { id: 'inbox', label: 'Capture Inbox', path: '/inbox', patterns: ['inbox', 'capture inbox', 'quick capture'] },
  { id: 'achievements', label: 'Progress', path: '/achievements', patterns: ['achievements', 'progress page'] },
  { id: 'reminders', label: 'Reminders', path: '/reminders', patterns: ['reminders'] },
  { id: 'search', label: 'Search', path: '/search', patterns: ['search page'] },
  { id: 'export', label: 'Data Export', path: '/export', patterns: ['export data', 'data export', 'backup'] },
  { id: 'settings', label: 'Settings', path: '/settings', patterns: ['settings', 'preferences'] },
  { id: 'home', label: 'Home', path: '/', patterns: ['home', 'dashboard'] }
]

const FORBIDDEN_PATTERNS = [
  { id: 'money_movement', pattern: /\b(transfer|send money|wire|remit|pay\s+(?:my|the|a|bill|bills|someone|for)|make (?:a )?payment|pay now|withdraw|deposit)\b/i, reason: 'Dawn AI cannot transfer money, make payments or move funds. Use your bank or finance app directly.' },
  { id: 'deletion', pattern: /\b(delete|remove|erase|wipe|clear|purge|trash|destroy)\b/i, reason: 'Deleting or clearing records is not available through natural language control. You can delete records yourself in their module.' },
  { id: 'bulk_change', pattern: /\b(mark|complete|finish|cancel|move|reschedule|archive|edit|update|change)\s+all\b|\ball\s+(?:my\s+)?(?:tasks|habits|events|transactions|goals|journal entries)\b|\bbulk\b/i, reason: 'Bulk changes are not available through natural language control.' },
  { id: 'account_change', pattern: /\b(change|edit|update|close)\s+(?:my\s+)?(?:bank\s+)?account\s+(?:number|details|pin|password)\b/i, reason: 'Account security and credential changes are not available through natural language control.' }
]

const MUTATION_PATTERNS = [
  /^(?:please\s+)?(?:add|create|new|make|set up|start|log|record)\b/i,
  /^(?:please\s+)?(?:remind me to|remember to)\b/i,
  /^(?:please\s+)?(?:schedule|book|put)\b/i,
  /^(?:please\s+)?(?:i\s+)?(?:spent|paid|received|earned)\b/i,
  /^(?:please\s+)?(?:mark|log|complete|completed|did|done)\b/i,
  /^(?:please\s+)?(?:journal|write journal|wrote)\b/i
]

const FORBIDDEN_PAYLOAD_KEYS = /^(transfer|delete|remove|clear|bulk|pay|payment|payments|refund|withdraw|deposit|account_number|routing_number|pin|password|credential|credentials)$/i

function hasForbiddenPayloadKey(value, depth = 0) {
  if (depth > 3 || !value || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(item => hasForbiddenPayloadKey(item, depth + 1))
  return Object.entries(value).some(([key, child]) => FORBIDDEN_PAYLOAD_KEYS.test(key) || hasForbiddenPayloadKey(child, depth + 1))
}

export function checkActionPolicy(actionType, payload = {}) {
  if (!ACTION_TYPES.includes(actionType)) {
    return { allowed: false, requiresConfirmation: true, reason: `Action "${actionType}" is not available.` }
  }
  // Forbidden operations (delete/transfer/pay/bulk/account changes) are blocked
  // by the allow-list above. Payload values such as a task title or journal
  // text may legitimately contain words like "remove" or "pay", so only
  // operation-like payload keys are rejected; free-text fields are not scanned.
  if (hasForbiddenPayloadKey(payload)) {
    return { allowed: false, requiresConfirmation: true, reason: 'This request includes an operation that Dawn AI cannot perform. Only the listed safe create/log/update actions are available.' }
  }
  // Every supported action changes app data, so every one needs confirmation.
  return { allowed: true, requiresConfirmation: true, reason: 'This will change your data and needs your confirmation.' }
}

function timeToHHMM(hour, minute, meridian) {
  let h = Number(hour)
  const m = Number(minute || 0)
  if (!Number.isFinite(h) || !Number.isFinite(m) || m < 0 || m > 59 || h < 0 || h > 23) return null
  if (meridian) {
    if (h < 1 || h > 12) return null
    const lower = meridian.toLowerCase()
    if (lower === 'pm' && h < 12) h += 12
    if (lower === 'am' && h === 12) h = 0
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function addMinutes(hhmm, minutes) {
  const [h, m] = hhmm.split(':').map(Number)
  const total = Math.min(23 * 60 + 59, h * 60 + m + minutes)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function parseEventTimeRange(text) {
  const lower = String(text || '').toLowerCase()
  const range = lower.match(/\b(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/)
  if (range) {
    const endMer = range[6]
    let startMer = range[3]
    if (!startMer) startMer = endMer
    const start = timeToHHMM(range[1], range[2], startMer)
    const end = timeToHHMM(range[4], range[5], endMer)
    if (start && end && end <= start && !range[3]) {
      // Handle ranges like "11 to 1pm" where the start crosses noon.
      const adjusted = timeToHHMM(range[1], range[2], endMer.toLowerCase() === 'pm' ? 'am' : 'pm')
      if (adjusted && adjusted < end) return { start_time: adjusted, end_time: end }
    }
    return start && end && end > start ? { start_time: start, end_time: end } : null
  }
  const duration = lower.match(/\b(?:for|lasting)\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/)
  const single = lower.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/)
  if (single) {
    const start = timeToHHMM(single[1], single[2], single[3])
    if (!start) return null
    let durationMinutes = 60
    if (duration) {
      const value = Number(duration[1])
      durationMinutes = duration[2].startsWith('h') ? value * 60 : value
    }
    return { start_time: start, end_time: addMinutes(start, Math.min(360, Math.max(5, durationMinutes))) }
  }
  return null
}

function extractDate(text, now) {
  const lower = String(text || '').toLowerCase()
  const yearMatch = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (yearMatch && isValidISO(yearMatch[0])) return yearMatch[0]
  const parsed = parseTaskInput(text, { now, availableCategories: [] })
  if (parsed?.due_date) return parsed.due_date
  return null
}

function cleanEventTitle(text) {
  return String(text || '')
    .replace(/\b(?:add|create|new|schedule|book|put)\b/gi, ' ')
    .replace(/\b(?:an?\s+)?(?:calendar\s+)?event\b/gi, ' ')
    .replace(/\b(?:on|to|in)\s+my\s+calendar\b/gi, ' ')
    .replace(/\b(?:from\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:-|–|to|until|till)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, ' ')
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, ' ')
    .replace(/\bfor\s+\d{1,3}\s*(?:minutes?|mins?|hours?|hrs?)\b/gi, ' ')
    .replace(/\b(?:today|tomorrow|yesterday|next\s+\w+|this\s+\w+)\b/gi, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b(?:on|at|for)\b\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:,-]+|[\s:,-]+$/g, '')
    .trim()
}

function parseCreateEvent(text, now) {
  const input = String(text || '').trim()
  const title = cleanEventTitle(input)
  const date = extractDate(input, now) || todayISO()
  const range = parseEventTimeRange(input)
  const allDay = !range
  const startTime = range?.start_time || '09:00'
  const endTime = range?.end_time || '10:00'
  return {
    action_type: 'create_event',
    label: ACTION_LABELS.create_event,
    payload: {
      title: title || '',
      start_date: date,
      end_date: date,
      start_time: startTime,
      end_time: endTime,
      all_day: allDay,
      category: 'Personal',
      description: ''
    },
    confidence: title ? (range ? 0.85 : 0.65) : 0.2
  }
}

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

function parseCreateHabit(text, now) {
  const input = String(text || '').trim()
  const lower = input.toLowerCase()
  const timeMatch = lower.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/)
  const reminder = timeMatch ? timeToHHMM(timeMatch[1], timeMatch[2], timeMatch[3]) : null
  const timesPerWeek = lower.match(/\b(\d+)\s*(?:times?|x)\s*(?:a|per)\s*week\b/)
  const weekdaysOnly = /\bweekdays\b/.test(lower)
  const namedDays = WEEKDAY_NAMES.map((name, index) => ({ name, index })).filter(item => new RegExp(`\\b${item.name}\\b`).test(lower))
  let frequencyType = 'daily'
  let scheduleDays = [0, 1, 2, 3, 4, 5, 6]
  let targetFrequency = 1
  if (timesPerWeek) {
    frequencyType = 'weekly'
    targetFrequency = Math.min(7, Math.max(1, Number(timesPerWeek[1]) || 1))
  } else if (weekdaysOnly) {
    frequencyType = 'custom'
    scheduleDays = [1, 2, 3, 4, 5]
  } else if (namedDays.length === 1 && !/\bevery\s+day\b|\bdaily\b/.test(lower)) {
    frequencyType = 'custom'
    scheduleDays = [namedDays[0].index]
  } else if (namedDays.length > 1) {
    frequencyType = 'custom'
    scheduleDays = namedDays.map(item => item.index).sort((a, b) => a - b)
  }
  let name = input
    .replace(/^(?:please\s+)?(?:add|create|new|make|set up|start)\s+(?:a\s+|an\s+)?(?:new\s+)?habit\s*[:\-]?\s*/i, '')
    .replace(/\b\d+\s*(?:times?|x)\s*(?:a|per)\s*week\b/gi, ' ')
    .replace(/\b(?:every\s+day|daily|every\s+weekday|weekdays)\b/gi, ' ')
    .replace(new RegExp(`\\b(?:every|on)\\s+(?:${WEEKDAY_NAMES.join('|')})\\b`, 'gi'), ' ')
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:,-]+|[\s:,-]+$/g, '')
    .trim()
  if (!name) {
    // "add habit read daily" -> remove leading pattern without a "habit" keyword.
    name = input.replace(/^\/?(?:please\s+)?(?:add|create|new|make|start)\s+/i, '').trim()
  }
  return {
    action_type: 'create_habit',
    label: ACTION_LABELS.create_habit,
    payload: {
      name,
      frequency_type: frequencyType,
      schedule_days: scheduleDays,
      target_frequency: targetFrequency,
      reminder_time: reminder || ''
    },
    confidence: name ? 0.75 : 0.2
  }
}

function parseLogHabit(text, context, now) {
  const lower = String(text || '').toLowerCase()
  const date = extractDate(text, now) || toISO(now)
  const habits = context.habits || []
  let matched = null
  let bestLength = 0
  for (const habit of habits) {
    const name = String(habit?.name || '').toLowerCase()
    if (!name) continue
    if (lower.includes(name) && name.length > bestLength) {
      matched = habit
      bestLength = name.length
    }
  }
  if (!matched) {
    const after = String(text || '').replace(/^.*?\b(?:habit|did|done|completed|complete|log|mark)\b\s*[:\-]?\s*/i, '').trim()
    return {
      action_type: 'log_habit',
      label: ACTION_LABELS.log_habit,
      payload: { habit_id: null, habit_name: after, date, completed: true },
      confidence: 0.3,
      needs_habit: true
    }
  }
  return {
    action_type: 'log_habit',
    label: `Log habit: ${matched.name}`,
    payload: { habit_id: Number(matched.id), date, completed: true },
    confidence: 0.9
  }
}

function parseCreateJournalEntry(text, now) {
  const input = String(text || '').trim()
  const lower = input.toLowerCase()
  const date = extractDate(input, now) || toISO(now)
  const withoutVerb = input.replace(/^(?:please\s+)?(?:add|create|new|write|log)?\s*(?:a\s+)?journal(?:\s+entry)?\s*[:\-]?\s*/i, '').trim()
  const dateText = date !== toISO(now) ? input.toLowerCase().slice(input.toLowerCase().indexOf(date), input.toLowerCase().indexOf(date) + 10) : ''
  return {
    action_type: 'create_journal_entry',
    label: ACTION_LABELS.create_journal_entry,
    payload: {
      title: `Journal · ${date}`,
      content: withoutVerb || input,
      entry_date: date,
      category: 'Daily',
      tags: '',
      entry_type: 'text'
    },
    confidence: withoutVerb ? 0.7 : 0.2
  }
}

function parseAddTransaction(text, now) {
  const input = String(text || '').trim()
  const lower = input.toLowerCase()
  const isIncome = /^(?:please\s+)?(?:received|earned|income|got paid|salary)\b/.test(lower)
  const amountMatch = lower.match(/\b(?:spent|paid|expense|received|earned|income|got|salary)?\s*(?:₱|php|\$|usd|eur|€|£)?\s*([\d,]+(?:\.\d{1,2})?)\b/)
  const rawAmount = amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : NaN
  let rest = input
    .replace(/^(?:please\s+)?(?:i\s+)?(?:add\s+(?:an?\s+)?(?:expense|income|transaction)\s+(?:of\s+)?)?(?:spent|paid|received|earned|income|got|salary)\b/i, ' ')
    .replace(/\b(?:₱|php|\$|usd|eur|€|£)?\s*[\d,]+(?:\.\d{1,2})?\b/i, ' ')
    .replace(/\b(?:today|yesterday)\b/gi, ' ')
    .replace(/^\s*(?:on|for)\s+/i, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  let category = 'Other'
  let note = rest
  const onMatch = rest.match(/^(?:on|for)\s+(.+)$/i)
  if (onMatch) note = onMatch[1].trim()
  if (note && note.length <= 40) category = note.replace(/\b\w/g, char => char.toUpperCase())
  const date = extractDate(input, now) || toISO(now)
  const validAmount = Number.isFinite(rawAmount) && rawAmount > 0
  return {
    action_type: 'add_transaction',
    label: validAmount ? `${isIncome ? 'Record income' : 'Record expense'} of ${rawAmount}` : ACTION_LABELS.add_transaction,
    payload: {
      type: isIncome ? 'income' : 'expense',
      amount: validAmount ? rawAmount : null,
      category: category || 'Other',
      note: rest || '',
      transaction_date: date
    },
    confidence: validAmount ? 0.7 : 0.2
  }
}

function isNavigationRequest(text) {
  return /^(?:please\s+)?(?:open|go to|goto|show(?: me)?|take me to|navigate to|view|bring up)\b/i.test(String(text || '').trim())
}

function resolveNavigation(text) {
  const lower = String(text || '').toLowerCase()
  for (const target of NAVIGATION_TARGETS) {
    if (target.patterns.some(pattern => lower.includes(pattern))) return target
  }
  return null
}

export function detectQueryModule(text) {
  const lower = String(text || '').toLowerCase()
  if (/\b(spend|spent|spending|budget|expense|expenses|afford|savings|overspend|money left|bills?)\b/.test(lower)) return 'budget'
  if (/\b(habit|habits|streak|routine)\b/.test(lower)) return 'habits'
  if (/\b(journal|journaling|mood|moods)\b/.test(lower)) return 'journal'
  if (/\b(weekly review|week review|life review|summari[sz]e (?:my |the )?week|how (?:was|did) my week|my week (?:in review|summary))\b/.test(lower)) return 'weekly'
  if (/\b(this week|last week)\b/.test(lower) && !/\b(task|tasks|todo|to-do|habit|habits|event|events|spent|spend|expense|expenses)\b/.test(lower)) return 'weekly'
  if (/\b(plan my day|daily plan|today'?s plan|what should i do (?:today|first|next)|prioriti[sz]e)\b/.test(lower)) return 'daily'
  if (/\b(task|tasks|todo|to-do|due today|overdue|events?|calendar|schedule|meeting)\b/.test(lower)) return 'tasks'
  if (/\b(goal|goals|progress|milestone)\b/.test(lower)) return 'goals'
  return 'general'
}

function matchesAny(patterns, text) {
  return patterns.some(pattern => pattern.test(text))
}

function parseActionLocally(text, context, now) {
  const lower = text.toLowerCase()
  const createTaskPatterns = [
    /^(?:please\s+)?(?:add|create|new|make)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:task|todo|to-do|reminder)\b/i,
    /^(?:please\s+)?(?:remind me to|remember to)\b/i,
    /^(?:please\s+)?(?:task|todo)\s*[:\-]/i
  ]
  if (matchesAny(createTaskPatterns, text)) {
    const availableCategories = context.taskCategories || []
    const parsed = parseTaskInput(text, { availableCategories, now })
    if (!parsed.title) return { action_type: 'create_task', label: ACTION_LABELS.create_task, payload: {}, confidence: 0, requires_clarification: true }
    return {
      action_type: 'create_task',
      label: ACTION_LABELS.create_task,
      payload: {
        title: parsed.title,
        description: '',
        due_date: parsed.due_date || toISO(now),
        start_time: parsed.due_time || null,
        end_time: null,
        priority: parsed.priority || 'medium',
        category: parsed.category || (availableCategories[0]?.name || 'Personal'),
        recurrence: parsed.recurrence || 'none',
        is_recurring: Boolean(parsed.recurrence && parsed.recurrence !== 'none'),
        tags: parsed.tags || [],
        notes: '',
        status: 'pending'
      },
      confidence: parsed.confidence || 0.5,
      requires_clarification: Boolean(parsed.requires_clarification && !parsed.title)
    }
  }
  if (/^(?:please\s+)?(?:schedule|add|create|new|book|put)\b/.test(lower) && /\b(event|meeting|appointment|calendar)\b/.test(lower) || /^(?:please\s+)?schedule\s+.+\s+(?:at|on|tomorrow|today|next)\b/.test(lower)) {
    const event = parseCreateEvent(text, now)
    return { ...event, requires_clarification: !event.payload.title }
  }
  if (/^(?:please\s+)?(?:add|create|new|make|set up|start)\b/.test(lower) && /\bhabit\b/.test(lower)) {
    const habit = parseCreateHabit(text, now)
    return { ...habit, requires_clarification: !habit.payload.name }
  }
  if (/^(?:please\s+)?(?:log|mark|complete|completed|did|done)\b/.test(lower) && (/\bhabit\b/.test(lower) || (context.habits || []).some(habit => lower.includes(String(habit.name || '').toLowerCase())))) {
    const habit = parseLogHabit(text, context, now)
    return { ...habit, requires_clarification: Boolean(habit.needs_habit) }
  }
  if (/^(?:please\s+)?(?:journal|write journal|wrote)\b/i.test(text) || /^(?:please\s+)?(?:add|create)\s+(?:a\s+)?journal(?:\s+entry)?\b/i.test(lower)) {
    const entry = parseCreateJournalEntry(text, now)
    return { ...entry, requires_clarification: !entry.payload.content }
  }
  if (/^(?:please\s+)?(?:i\s+)?(?:spent|paid|received|earned)\b/i.test(text) || /^(?:please\s+)?(?:add|log|record)\s+(?:an?\s+)?(?:expense|income|transaction)\b/i.test(lower)) {
    const tx = parseAddTransaction(text, now)
    return { ...tx, requires_clarification: !tx.payload.amount }
  }
  return null
}

// Main deterministic parser. `now` may be a Date (for tests); `context` may
// include habits, taskCategories and other safe, already-filtered data.
export function parseNaturalLanguageControl(text, { context = {}, now = new Date() } = {}) {
  const input = String(text || '').trim()
  const nowDate = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  if (!input) {
    return { kind: 'empty', message: 'Type a command or question.' }
  }
  if (input.length > 1000) {
    return { kind: 'unsupported', reason: 'too_long', message: 'Please keep the request under 1000 characters.' }
  }
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.pattern.test(input)) {
      return { kind: 'unsupported', reason: rule.id, message: rule.reason, requires_confirmation: false }
    }
  }
  if (isNavigationRequest(input)) {
    const target = resolveNavigation(input)
    if (target) {
      return {
        kind: 'navigate',
        intent: 'navigate',
        path: target.path,
        label: target.label,
        requires_confirmation: false,
        message: `Opening ${target.label}.`
      }
    }
  }
  const action = parseActionLocally(input, context, nowDate)
  if (action) {
    const policy = checkActionPolicy(action.action_type, action.payload)
    if (!policy.allowed) {
      return { kind: 'unsupported', reason: 'policy', message: policy.reason, requires_confirmation: false }
    }
    if (action.requires_clarification) {
      return {
        kind: 'clarify',
        intent: 'action',
        action_type: action.action_type,
        message: action.action_type === 'log_habit'
          ? 'Which habit do you want to log? Include its exact name.'
          : action.action_type === 'add_transaction'
            ? 'Please include an amount greater than zero, for example: “spent 250 on groceries today”.'
            : 'Please add a short title or more detail so I can prepare a preview.',
        requires_confirmation: false
      }
    }
    return {
      kind: 'action',
      intent: action.action_type,
      action_type: action.action_type,
      module: action.action_type === 'add_transaction' ? 'finance' : action.action_type.replace('create_', '').replace('update_habit_plan', 'habit').replace('log_habit', 'habit'),
      label: action.label,
      payload: action.payload,
      confidence: action.confidence ?? 0.7,
      requires_confirmation: true,
      policy_reason: policy.reason
    }
  }
  const looksLikeQuestion = /^(?:what|which|how|when|where|who|why|did|do|does|is|are|can|could|should|would|am|show me|tell me|give me|summari[sz]e|explain)\b/i.test(input) || input.endsWith('?')
  if (looksLikeQuestion || /\b(plan my day|what should i do|summari[sz]e my|how am i doing|give me (?:an? )?(?:overview|summary))\b/i.test(input)) {
    return {
      kind: 'query',
      intent: 'query',
      module: detectQueryModule(input),
      question: input,
      requires_confirmation: false
    }
  }
  if (/^(?:help|what can you do|commands?)\b/i.test(input)) {
    return {
      kind: 'help',
      message: 'Ask about your tasks, budget, habits, journal or week; say “open calendar”; or ask to add a task, event, habit, habit log, journal entry or transaction. Every change shows a preview and waits for your confirmation.',
      requires_confirmation: false
    }
  }
  if (MUTATION_PATTERNS.some(pattern => pattern.test(input))) {
    return {
      kind: 'clarify',
      message: 'I could not build a safe preview from that. Try “add task …”, “schedule … at 3pm”, “log habit …”, “journal: …” or “spent 250 on groceries”.',
      requires_confirmation: false
    }
  }
  return {
    kind: 'query',
    intent: 'query',
    module: detectQueryModule(input),
    question: input,
    requires_confirmation: false
  }
}

export function summarizeActionPreview(action, context = {}) {
  const type = action?.action_type
  const payload = action?.payload || {}
  const rows = []
  const habits = context.habits || []
  if (type === 'create_task') {
    rows.push(['Title', payload.title])
    rows.push(['Due date', payload.due_date || 'Today'])
    if (payload.start_time) rows.push(['Time', payload.start_time])
    rows.push(['Priority', payload.priority || 'medium'])
    rows.push(['Category', payload.category || 'Personal'])
    if (payload.recurrence && payload.recurrence !== 'none') rows.push(['Repeats', payload.recurrence])
  } else if (type === 'create_event') {
    rows.push(['Title', payload.title])
    rows.push(['Date', payload.start_date])
    rows.push(['Time', payload.all_day ? 'All day' : `${payload.start_time} – ${payload.end_time}`])
    rows.push(['Category', payload.category || 'Personal'])
  } else if (type === 'create_habit') {
    rows.push(['Name', payload.name])
    rows.push(['Frequency', payload.frequency_type === 'weekly' ? `${payload.target_frequency}× per week` : payload.frequency_type === 'custom' ? 'Selected days' : 'Daily'])
    if (payload.reminder_time) rows.push(['Reminder', payload.reminder_time])
  } else if (type === 'log_habit') {
    const habit = habits.find(item => Number(item.id) === Number(payload.habit_id))
    rows.push(['Habit', habit?.name || payload.habit_name || `#${payload.habit_id}`])
    rows.push(['Date', payload.date])
    rows.push(['Marks as', payload.completed === false ? 'Not completed' : 'Completed'])
  } else if (type === 'create_journal_entry') {
    const content = String(payload.content || '')
    rows.push(['Title', payload.title])
    rows.push(['Date', payload.entry_date])
    rows.push(['Words', String(content.split(/\s+/).filter(Boolean).length)])
    rows.push(['Preview', content.length > 140 ? `${content.slice(0, 140)}…` : content])
  } else if (type === 'add_transaction') {
    rows.push(['Type', payload.type === 'income' ? 'Income' : 'Expense'])
    rows.push(['Amount', payload.amount !== null && payload.amount !== undefined ? String(payload.amount) : 'Missing'])
    rows.push(['Category', payload.category || 'Other'])
    rows.push(['Date', payload.transaction_date])
    if (payload.note) rows.push(['Note', payload.note])
  } else if (type === 'update_habit_plan') {
    const habit = habits.find(item => Number(item.id) === Number(payload.habit_id))
    rows.push(['Habit', habit?.name || `#${payload.habit_id}`])
    if (payload.target_frequency !== undefined) rows.push(['Weekly target', String(payload.target_frequency)])
    if (payload.reminder_time !== undefined) rows.push(['Reminder', payload.reminder_time || 'Cleared'])
    if (payload.schedule_days !== undefined) rows.push(['Schedule days', (payload.schedule_days || []).join(', ')])
  }
  const lines = rows
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([label, value]) => `${label}: ${value}`)
  return {
    title: action?.label || ACTION_LABELS[type] || 'Proposed change',
    lines,
    text: `This will change your data:\n${lines.join('\n')}\nNothing is saved until you confirm.`,
    requiresConfirmation: true
  }
}

// Validates an AI-proposed action. Only allow-listed, non-forbidden action
// types survive, and every surviving action still requires confirmation.
export function validateAiActionOutput(output, { context = {}, now = new Date() } = {}) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Action response must be a JSON object.'] }
  }
  const fallbackDate = now instanceof Date && !Number.isNaN(now.getTime()) ? toISO(now) : todayISO()
  const actionType = String(output.action_type || '')
  if (!ACTION_TYPES.includes(actionType)) {
    return { ok: false, value: null, errors: [`Unsupported action type: ${actionType || '(empty)'}.`] }
  }
  const payload = output.payload && typeof output.payload === 'object' && !Array.isArray(output.payload) ? { ...output.payload } : {}
  const policy = checkActionPolicy(actionType, payload)
  if (!policy.allowed) return { ok: false, value: null, errors: [policy.reason] }
  if (actionType === 'create_task') {
    if (!normalizedText(payload.title, 200)) errors.push('Task title is required.')
    if (!isValidISO(payload.due_date)) payload.due_date = fallbackDate
  }
  if (actionType === 'create_event') {
    if (!normalizedText(payload.title, 200)) errors.push('Event title is required.')
    if (!isValidISO(payload.start_date)) errors.push('Event start_date must be a valid date.')
    if (!isValidISO(payload.end_date)) payload.end_date = payload.start_date
    const startOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(payload.start_time || ''))
    const endOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(payload.end_time || ''))
    if (!startOk || !endOk) {
      errors.push('Event start_time and end_time must be valid 24-hour HH:MM times.')
    } else if (payload.start_date === payload.end_date && String(payload.end_time) <= String(payload.start_time)) {
      errors.push('Event end time must be after the start time.')
    }
    if (isValidISO(payload.start_date) && isValidISO(payload.end_date) && String(payload.end_date) < String(payload.start_date)) {
      errors.push('Event end date cannot be before the start date.')
    }
  }
  if (actionType === 'create_habit' && !normalizedText(payload.name, 120)) errors.push('Habit name is required.')
  if (actionType === 'log_habit') {
    const habit = (context.habits || []).find(item => Number(item.id) === Number(payload.habit_id))
    if (!habit) errors.push('Habit not found in the provided list.')
    if (!isValidISO(payload.date)) errors.push('Habit date must be a valid date.')
  }
  if (actionType === 'update_habit_plan') {
    const habit = (context.habits || []).find(item => Number(item.id) === Number(payload.habit_id))
    if (!habit) errors.push('Habit not found in the provided list.')
  }
  if (actionType === 'add_transaction') {
    const amount = Number(payload.amount)
    if (!Number.isFinite(amount) || amount <= 0) errors.push('Transaction amount must be greater than zero.')
    payload.type = payload.type === 'income' ? 'income' : 'expense'
    if (!normalizedText(payload.category, 80)) errors.push('Transaction category is required.')
    if (!isValidISO(payload.transaction_date)) payload.transaction_date = fallbackDate
  }
  if (actionType === 'create_journal_entry') {
    if (!normalizedText(payload.content, 20000)) errors.push('Journal content is required.')
    if (!isValidISO(payload.entry_date)) payload.entry_date = fallbackDate
  }
  if (errors.length) return { ok: false, value: null, errors }
  return {
    ok: true,
    errors: [],
    value: {
      action_type: actionType,
      label: normalizedText(output.label, 160) || ACTION_LABELS[actionType],
      payload,
      confidence: Number.isFinite(Number(output.confidence)) ? Math.max(0, Math.min(1, Number(output.confidence))) : 0.6,
      requires_confirmation: true,
      policy_reason: policy.reason
    }
  }
}

export function generateIdempotencyKey({ feature = 'control', now = new Date(), random = Math.random } = {}) {
  const stamp = now instanceof Date ? now.getTime() : Date.now()
  const rand = Math.floor(random() * 0xffffffff).toString(16).padStart(8, '0')
  return `${feature}:${stamp.toString(36)}:${rand}`
}

export { addDays, addMinutes }
