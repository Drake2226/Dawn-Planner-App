import { todayISO, addDays } from './dates.js'

const PRIORITY_KEYWORDS = {
  urgent: ['urgent', 'asap', 'immediately', 'critical'],
  high: ['high priority', 'high', 'important'],
  low: ['low priority', 'low', 'whenever'],
  medium: ['medium']
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

function parseTime(text) {
  const m = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i)
  if (m) {
    let h = parseInt(m[1], 10)
    const min = m[2] ? parseInt(m[2], 10) : 0
    const mer = m[3].toLowerCase()
    if (mer === 'pm' && h < 12) h += 12
    if (mer === 'am' && h === 12) h = 0
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
  }
  const m2 = text.match(/\b(?:at\s+)?(\d{1,2}):(\d{2})\b/)
  if (m2) {
    const h = parseInt(m2[1], 10)
    const min = parseInt(m2[2], 10)
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
    }
  }
  return null
}

function parseDate(text, now = new Date()) {
  const lower = text.toLowerCase()
  const today = todayISO()
  if (/\btoday\b/.test(lower)) return today
  if (/\btomorrow\b/.test(lower)) return addDays(today, 1)
  if (/\byesterday\b/.test(lower)) return addDays(today, -1)
  const inDays = lower.match(/\bin\s+(\d+)\s+days?\b/)
  if (inDays) return addDays(today, parseInt(inDays[1], 10))
  const nextWeek = lower.match(/\bnext\s+week\b/)
  if (nextWeek) return addDays(today, 7)
  for (let i = 0; i < WEEKDAYS.length; i += 1) {
    const re = new RegExp(`\\b(?:next|this)?\\s*${WEEKDAYS[i]}\\b`, 'i')
    if (re.test(lower)) {
      const targetDay = i
      const d = new Date(now)
      const currentDay = d.getDay()
      let diff = targetDay - currentDay
      const isNext = /next\s+\w+/.test(lower)
      if (isNext) {
        if (diff <= 0) diff += 7
      } else {
        if (diff < 0) diff += 7
        if (diff === 0) diff = 7
      }
      d.setDate(d.getDate() + diff)
      return d.toISOString().slice(0, 10)
    }
  }
  const months = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 }
  const md = lower.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/)
  if (md) {
    const month = months[md[1].slice(0, 3)]
    const day = parseInt(md[2], 10)
    const year = now.getFullYear()
    const d = new Date(year, month - 1, day)
    if (d < now) d.setFullYear(year + 1)
    return d.toISOString().slice(0, 10)
  }
  const dm = lower.match(/\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/)
  if (dm) {
    const day = parseInt(dm[1], 10)
    const month = months[dm[2].slice(0, 3)]
    const year = now.getFullYear()
    const d = new Date(year, month - 1, day)
    if (d < now) d.setFullYear(year + 1)
    return d.toISOString().slice(0, 10)
  }
  return null
}

function parsePriority(text) {
  const lower = text.toLowerCase()
  for (const [prio, words] of Object.entries(PRIORITY_KEYWORDS)) {
    for (const w of words) {
      if (lower.includes(w)) return prio
    }
  }
  return null
}

function parseRecurrence(text) {
  const lower = text.toLowerCase()
  if (/\bevery\s+day\b|\bdaily\b/.test(lower)) return 'daily'
  if (/\bevery\s+weekday|\bweekdays\b/.test(lower)) return 'weekdays'
  if (/\bevery\s+week\b|\bweekly\b/.test(lower)) return 'weekly'
  if (/\bevery\s+month\b|\bmonthly\b/.test(lower)) return 'monthly'
  return 'none'
}

const CATEGORY_HINTS = {
  finance: ['bill', 'electricity', 'water', 'rent', 'payment', 'bank', 'money', 'groceries', 'grocery'],
  health: ['dentist', 'doctor', 'medicine', 'workout', 'exercise', 'gym'],
  work: ['report', 'project', 'meeting', 'deadline', 'email'],
  learning: ['study', 'read', 'course', 'vue', 'react', 'learn'],
  personal: ['call', 'family', 'friend']
}

function suggestCategory(text, availableCategories = []) {
  const lower = text.toLowerCase()
  const names = availableCategories.map(c => c.name)
  for (const [hint, words] of Object.entries(CATEGORY_HINTS)) {
    if (words.some(w => lower.includes(w))) {
      const match = names.find(n => n.toLowerCase() === hint || n.toLowerCase().includes(hint))
      if (match) return match
    }
  }
  return null
}

export function parseTaskInput(text, { availableCategories = [], now = new Date() } = {}) {
  const input = String(text || '').trim()
  if (!input) return { title: '', due_date: null, due_time: null, priority: null, category: null, recurrence: 'none', confidence: 0, requires_clarification: true }

  const date = parseDate(input, now)
  const time = parseTime(input)
  const priority = parsePriority(input)
  const recurrence = parseRecurrence(input)
  const category = suggestCategory(input, availableCategories)

  let title = input
  title = title.replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, '')
  title = title.replace(/\b(?:at\s+)?\d{1,2}:\d{2}\b/g, '')
  title = title.replace(/\btoday\b|\btomorrow\b|\byesterday\b/gi, '')
  title = title.replace(/\bin\s+\d+\s+days?\b/gi, '')
  title = title.replace(/\bnext\s+week\b/gi, '')
  for (const wd of WEEKDAYS) title = title.replace(new RegExp(`\\b(?:next|this)?\\s*${wd}\\b`, 'gi'), '')
  title = title.replace(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\b/gi, '')
  title = title.replace(/\b\d{1,2}\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi, '')
  for (const words of Object.values(PRIORITY_KEYWORDS)) {
    for (const w of words) title = title.replace(new RegExp(`\\b${w}\\b`, 'gi'), '')
  }
  title = title.replace(/\bevery\s+day\b|\bdaily\b|\bevery\s+weekday\b|\bweekdays\b|\bevery\s+week\b|\bweekly\b|\bevery\s+month\b|\bmonthly\b/gi, '')
  title = title.replace(/\b(?:remind me to|remember to|please|task:?)\b/gi, '')
  title = title.replace(/,/g, ' ')
  title = title.replace(/[.!?]+(?=\s|$)/g, '')
  title = title.replace(/\s+/g, ' ').trim()
  title = title.replace(/^to\s+/i, '').trim()
  if (!title) title = input

  let confidence = 0.5
  if (date) confidence += 0.2
  if (time) confidence += 0.1
  if (priority) confidence += 0.1
  if (title && title !== input) confidence += 0.1
  confidence = Math.min(1, confidence)

  const requires_clarification = !title || (!date && !/\d/.test(input))

  return {
    title,
    due_date: date,
    due_time: time,
    priority: priority || null,
    category,
    recurrence,
    confidence,
    requires_clarification
  }
}
