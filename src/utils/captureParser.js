// Natural-language parser for Global Quick Capture.
// Pure helper: no database or Vue imports so it can be unit tested in Node.
import { addDays, toISO } from './dates.js'
import { parseTaskInput } from './nlTaskParser.js'
import { normalizeTaskTags } from './taskRules.js'

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const WEEKDAY_LABELS = {
  sunday: 'Sunday', monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday',
  thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday'
}

const CATEGORY_HINTS = [
  { category: 'Food', words: ['lunch', 'dinner', 'breakfast', 'snack', 'coffee', 'food', 'grocery', 'groceries', 'restaurant', 'meal'] },
  { category: 'Transport', words: ['transport', 'fare', 'bus', 'jeep', 'taxi', 'grab', 'fuel', 'gas', 'parking'] },
  { category: 'Bills', words: ['bill', 'electricity', 'water bill', 'rent', 'internet', 'phone bill'] },
  { category: 'Shopping', words: ['shopping', 'clothes', 'shirt', 'shoes', 'supplies'] },
  { category: 'Health', words: ['medicine', 'doctor', 'pharmacy', 'dentist', 'vitamins'] }
]

function stripTags(text) {
  const tags = []
  const cleaned = String(text || '').replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (match, space, tag) => {
    tags.push(tag)
    return space
  }).replace(/\s+/g, ' ').trim()
  return { text: cleaned, tags: normalizeTaskTags(tags) }
}

function nextWeekdayDate(name, now = new Date()) {
  const target = WEEKDAYS.indexOf(name.toLowerCase())
  if (target < 0) return null
  const diff = (target - now.getDay() + 7) % 7 || 7
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseEveryWeekday(text) {
  const match = String(text || '').match(/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|day|weekday|week|month)\b/i)
  if (!match) return null
  return match[1].toLowerCase()
}

function categoryFromText(text) {
  const lower = String(text || '').toLowerCase()
  for (const hint of CATEGORY_HINTS) {
    if (hint.words.some(word => lower.includes(word))) return hint.category
  }
  return null
}

function parseExpenseAmount(text) {
  const value = String(text || '')
  const patterns = [
    /(?:₱|php\s*|\$|usd\s*)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /\b(?:spent|paid|bought|cost|expense(?:\s+of)?)\s+(?:₱|php|\$)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:pesos?|php|peso)\b/i,
    /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:on|for)\s+(?:lunch|dinner|breakfast|coffee|groceries|transport|fare|bills?)\b/i
  ]
  for (const pattern of patterns) {
    const match = value.match(pattern)
    if (match) {
      const amount = Number(String(match[1]).replace(/,/g, ''))
      if (Number.isFinite(amount) && amount > 0) return amount
    }
  }
  return null
}

function cleanExpenseDescription(text) {
  let result = String(text || '')
  result = result.replace(/^(?:i\s+)?(?:spent|paid|bought|expense(?:\s+of)?)\s+/i, '')
  result = result.replace(/(?:₱|php\s*|\$|usd\s*)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?/gi, ' ')
  result = result.replace(/\b(?:spent|paid|bought|cost|pesos?|php)\b\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?/gi, ' ')
  result = result.replace(/\b[0-9][0-9,]*(?:\.[0-9]{1,2})?\s*(?:pesos?|php)\b/gi, ' ')
  result = result.replace(/\b(today|tomorrow|yesterday)\b/gi, ' ')
  result = result.replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, ' ')
  for (const day of WEEKDAYS) result = result.replace(new RegExp(`\\b(?:next|this)?\\s*${day}\\b`, 'gi'), ' ')
  result = result.replace(/^\s*on\s+/i, '')
  result = result.replace(/[.,!?]+/g, ' ')
  return result.replace(/\s+/g, ' ').trim()
}

function firstLineTitle(text, max = 80) {
  const first = String(text || '').split(/\r?\n/).map(line => line.trim()).find(Boolean) || ''
  return first.length > max ? `${first.slice(0, max - 1)}…` : first
}

function baseResult(intent, extra = {}) {
  return {
    intent,
    title: '',
    content: '',
    date: null,
    time: null,
    amount: null,
    category: null,
    priority: null,
    recurrence: 'none',
    tags: [],
    confidence: 0.6,
    requires_clarification: false,
    requiresConfirmation: true,
    ...extra
  }
}

export function parseCaptureInput(input, { now = new Date() } = {}) {
  const raw = String(input || '').trim()
  if (!raw) {
    return baseResult('note', { requires_clarification: true, confidence: 0, ambiguous: true })
  }
  const rawNow = now instanceof Date ? now : new Date(now ?? Date.now())
  const nowDate = Number.isNaN(rawNow.getTime()) ? new Date() : rawNow
  const today = toISO(nowDate)
  const withoutTags = stripTags(raw)
  const text = withoutTags.text
  const mergedTags = (extra = []) => normalizeTaskTags([...(withoutTags.tags || []), ...(extra || [])])
  const tags = withoutTags.tags
  const lower = text.toLowerCase()

  // ----- Journal -----
  if (/^journal\s*[:\-]/i.test(text)) {
    const content = text.replace(/^journal\s*[:\-]\s*/i, '').trim()
    const meta = parseTaskInput(text, { now })
    return baseResult('journal', {
      title: firstLineTitle(content, 80),
      content,
      date: meta.due_date || today,
      time: null,
      tags,
      confidence: 0.9
    })
  }

  // ----- Note -----
  if (/^note\s*[:\-]/i.test(text)) {
    const content = text.replace(/^note\s*[:\-]\s*/i, '').trim()
    return baseResult('note', {
      title: firstLineTitle(content, 80),
      content,
      date: null,
      tags,
      confidence: 0.9
    })
  }

  // ----- Idea -----
  if (/^idea\s*[:\-]/i.test(text) || /\bidea\b/i.test(lower) && /^idea\b/i.test(lower)) {
    const content = text.replace(/^idea\s*[:\-]\s*/i, '').trim()
    return baseResult('idea', {
      title: firstLineTitle(content, 80),
      content,
      date: null,
      tags,
      confidence: 0.9
    })
  }

  // ----- Habit -----
  if (/^(?:log\s+)?habit\s*[:\-]/i.test(text)) {
    const title = text.replace(/^(?:log\s+)?habit\s*[:\-]\s*/i, '').trim()
    return baseResult('habit', {
      title: firstLineTitle(title, 80),
      content: title,
      date: today,
      tags,
      confidence: 0.85
    })
  }

  // ----- Reminder -----
  if (/^remind(?:er)?\b/i.test(text) || /\bremind me\b/i.test(lower)) {
    let cleaned = text.replace(/^remind(?:er)?\s*(?:me\s*)?(?:to\s+)?/i, '').replace(/^reminder\s*[:\-]\s*/i, '')
    const meta = parseTaskInput(text, { now })
    const parsed = parseTaskInput(cleaned, { now })
    const title = parsed.title && parsed.title !== text ? parsed.title : cleaned
    const time = parsed.due_time || meta.due_time
    const date = parsed.due_date || meta.due_date || (time ? today : null)
    return baseResult('reminder', {
      title: firstLineTitle(title, 120),
      date,
      time,
      priority: parsed.priority || meta.priority || null,
      category: parsed.category || meta.category || null,
      tags,
      confidence: date && time ? 0.92 : 0.72,
      requires_clarification: !title,
      ambiguous: !time
    })
  }

  // ----- Expense -----
  const expenseCue = /\b(spent|paid|bought|expense|purchase|cost)\b/i.test(lower) ||
    /(?:^|\s)(?:₱|php\s*|\$|usd\s*)\s*[0-9]/i.test(text) ||
    /^[0-9][0-9,]*(?:\.[0-9]{1,2})?\s*(?:pesos?|php)\b/i.test(text)
  const amount = expenseCue ? parseExpenseAmount(text) : null
  if (expenseCue && amount !== null) {
    const meta = parseTaskInput(text, { now })
    const description = cleanExpenseDescription(text)
    const category = categoryFromText(text) || 'Other'
    return baseResult('expense', {
      title: firstLineTitle(description || 'Expense', 100),
      content: description,
      date: meta.due_date || today,
      amount,
      category,
      tags,
      confidence: meta.due_date ? 0.92 : 0.82
    })
  }

  // ----- Event / Schedule -----
  if (/^(?:schedule|event)\b/i.test(text) || /\bschedule\s+(?:a|an|the)\b/i.test(lower)) {
    const every = parseEveryWeekday(text)
    let cleaned = text.replace(/^schedule\s+(?:a\s+|an\s+|the\s+)?/i, '').replace(/^event\s*[:\-]\s*/i, '')
    let recurrence = 'none'
    let date = null
    if (every) {
      if (['day'].includes(every)) {
        recurrence = 'daily'
        date = today
      } else if (every === 'weekday' || every === 'weekdays') {
        recurrence = 'weekly'
        date = today
      } else if (every === 'week') {
        recurrence = 'weekly'
        date = null
      } else if (every === 'month') {
        recurrence = 'monthly'
        date = null
      } else {
        recurrence = 'weekly'
        date = nextWeekdayDate(every, nowDate)
      }
      cleaned = cleaned.replace(new RegExp(`\\bevery\\s+${every}\\b`, 'i'), ' ')
    }
    const parsed = parseTaskInput(cleaned, { now })
    const metaDate = parseTaskInput(text, { now }).due_date
    return baseResult('event', {
      title: firstLineTitle(parsed.title, 120),
      date: date || parsed.due_date || metaDate || null,
      time: parsed.due_time || null,
      priority: parsed.priority || null,
      recurrence,
      category: parsed.category || categoryFromText(text) || null,
      tags,
      confidence: parsed.due_time ? 0.88 : 0.75,
      requires_clarification: !parsed.title
    })
  }

  // ----- Task / Task-prefixed -----
  const taskCue = /^(?:add|create|new)\b.*\btask\b/i.test(text) ||
    /^task\s*[:\-]/i.test(text) ||
    /^add\s+(?:a\s+)?(?:high[- ]priority\s+|low[- ]priority\s+|urgent\s+|medium[- ]priority\s+)?task\b/i.test(text) ||
    /\b(?:need to|have to|to-?do|remind me to)\b/i.test(lower)
  if (taskCue) {
    const meta = parseTaskInput(text, { now })
    let cleaned = text
      .replace(/^add\s+(?:a\s+)?(?:high[- ]priority\s+|low[- ]priority\s+|urgent\s+|medium[- ]priority\s+)?task\s+(?:to\s+)?/i, '')
      .replace(/^create\s+(?:a\s+)?task\s*[:\-]?\s*/i, '')
      .replace(/^new\s+task\s*[:\-]?\s*/i, '')
      .replace(/^task\s*[:\-]\s*/i, '')
    const parsed = parseTaskInput(cleaned, { now })
    const every = parseEveryWeekday(text)
    let recurrence = parsed.recurrence !== 'none' ? parsed.recurrence : meta.recurrence
    if (every === 'weekday' || every === 'weekdays') recurrence = 'weekdays'
    else if (every && WEEKDAYS.includes(every)) recurrence = 'weekly'
    const title = parsed.title && parsed.title !== text ? parsed.title : firstLineTitle(cleaned || text)
    const date = parsed.due_date || meta.due_date
    return baseResult('task', {
      title: firstLineTitle(title, 140),
      date,
      time: parsed.due_time || meta.due_time,
      priority: parsed.priority || meta.priority || 'medium',
      category: parsed.category || meta.category,
      recurrence: recurrence || 'none',
      tags: mergedTags(parsed.tags?.length ? parsed.tags : meta.tags),
      confidence: date ? 0.9 : 0.7,
      requires_clarification: !title
    })
  }

  // ----- Fallback: short action-like text is a task, otherwise a note -----
  if (/\b(due|tomorrow|today|tonight|next|by|before|at\s+\d)\b/i.test(lower)) {
    const parsed = parseTaskInput(text, { now })
    return baseResult('task', {
      title: firstLineTitle(parsed.title, 140),
      date: parsed.due_date,
      time: parsed.due_time,
      priority: parsed.priority || 'medium',
      category: parsed.category,
      recurrence: parsed.recurrence || 'none',
      tags: mergedTags(parsed.tags),
      confidence: 0.65,
      ambiguous: true
    })
  }

  return baseResult('note', {
    title: firstLineTitle(text, 80),
    content: text,
    tags,
    confidence: 0.55,
    ambiguous: true
  })
}

export function capturePreviewRows(parsed) {
  const rows = []
  if (!parsed) return rows
  if (parsed.title) rows.push({ label: 'Title', value: parsed.title })
  if (parsed.content && parsed.content !== parsed.title) rows.push({ label: 'Content', value: parsed.content })
  if (parsed.amount !== null && parsed.amount !== undefined) rows.push({ label: 'Amount', value: String(parsed.amount) })
  if (parsed.date) rows.push({ label: 'Date', value: parsed.date })
  if (parsed.time) rows.push({ label: 'Time', value: parsed.time })
  if (parsed.priority) rows.push({ label: 'Priority', value: parsed.priority })
  if (parsed.category) rows.push({ label: 'Category', value: parsed.category })
  if (parsed.recurrence && parsed.recurrence !== 'none') {
    rows.push({
      label: 'Repeats',
      value: parsed.recurrence === 'weekly' && parsed.date ? `Weekly (${WEEKDAY_LABELS[new Date(`${parsed.date}T12:00:00`).getDay()] || ''})`.trim() : parsed.recurrence
    })
  }
  if (parsed.tags?.length) rows.push({ label: 'Tags', value: parsed.tags.join(', ') })
  if (parsed.requires_clarification) rows.push({ label: 'Needs review', value: 'Add missing details in the form below.' })
  return rows
}
