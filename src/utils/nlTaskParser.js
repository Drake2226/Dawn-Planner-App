import { addDays, isValidISO, toISO } from './dates.js'
import { normalizeTaskTags } from './taskRules.js'

const PRIORITY_KEYWORDS = {
  urgent: ['urgent', 'asap', 'immediately', 'critical'],
  high: ['high priority', 'high', 'important'],
  low: ['low priority', 'low', 'whenever'],
  medium: ['medium']
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
}
const MONTH_PATTERN = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'

function pad(value) {
  return String(value).padStart(2, '0')
}

function resolveNow(now) {
  const date = now instanceof Date ? new Date(now.getTime()) : new Date(now ?? Date.now())
  return Number.isNaN(date.getTime()) ? new Date() : date
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function extractTaskTags(text) {
  const rawTags = []
  const cleaned = String(text || '').replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (match, space, tag) => {
    rawTags.push(tag)
    return space
  }).replace(/\s+/g, ' ').trim()
  return { text: cleaned, tags: normalizeTaskTags(rawTags) }
}

function parseTime(text) {
  const m = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i)
  if (m) {
    let h = parseInt(m[1], 10)
    const min = m[2] ? parseInt(m[2], 10) : 0
    const mer = m[3].toLowerCase()
    if (h > 12 || min > 59) return null
    if (mer === 'pm' && h < 12) h += 12
    if (mer === 'am' && h === 12) h = 0
    return `${pad(h)}:${pad(min)}`
  }
  const m2 = text.match(/\b(?:at\s+)?(\d{1,2}):(\d{2})\b/)
  if (m2) {
    const h = parseInt(m2[1], 10)
    const min = parseInt(m2[2], 10)
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      return `${pad(h)}:${pad(min)}`
    }
  }
  return null
}

// Builds a local YYYY-MM-DD for a month/day pair, rolling to next year when the
// date has already passed. Returns null for impossible calendar dates.
function monthDayISO(month, day, today, now) {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) {
    return null
  }
  const year = now.getFullYear()
  const candidate = `${year}-${pad(month)}-${pad(day)}`
  if (!isValidISO(candidate)) return null
  if (candidate < today) {
    const next = `${year + 1}-${pad(month)}-${pad(day)}`
    return isValidISO(next) ? next : candidate
  }
  return candidate
}

function parseDate(text, now) {
  const lower = text.toLowerCase()
  const nowDate = resolveNow(now)
  const today = toISO(nowDate)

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
      const currentDay = nowDate.getDay()
      let diff = i - currentDay
      const isNext = new RegExp(`\\bnext\\s+${WEEKDAYS[i]}\\b`, 'i').test(lower)
      if (isNext) {
        if (diff <= 0) diff += 7
      } else {
        if (diff < 0) diff += 7
        if (diff === 0) diff = 7
      }
      return addDays(today, diff)
    }
  }

  const md = lower.match(new RegExp(`\\b(${MONTH_PATTERN})\\s+(\\d{1,2})\\b`))
  if (md) {
    const month = MONTHS[md[1].toLowerCase()]
    return monthDayISO(month, parseInt(md[2], 10), today, nowDate)
  }
  const dm = lower.match(new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_PATTERN})\\b`))
  if (dm) {
    const month = MONTHS[dm[2].toLowerCase()]
    return monthDayISO(month, parseInt(dm[1], 10), today, nowDate)
  }
  return null
}

function parsePriority(text) {
  const lower = text.toLowerCase()
  for (const [prio, words] of Object.entries(PRIORITY_KEYWORDS)) {
    for (const w of words) {
      if (new RegExp(`\\b${escapeRegExp(w)}\\b`, 'i').test(lower)) return prio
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

function cleanTitle(input, sourceWithTags) {
  const { text } = extractTaskTags(input)
  let title = text
  title = title.replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, '')
  title = title.replace(/\b(?:at\s+)?\d{1,2}:\d{2}\b/g, '')
  title = title.replace(/\btoday\b|\btomorrow\b|\byesterday\b/gi, '')
  title = title.replace(/\bin\s+\d+\s+days?\b/gi, '')
  title = title.replace(/\bnext\s+week\b/gi, '')
  for (const wd of WEEKDAYS) title = title.replace(new RegExp(`\\b(?:next|this)?\\s*${wd}\\b`, 'gi'), '')
  title = title.replace(new RegExp(`\\b(?:${MONTH_PATTERN})\\s+\\d{1,2}\\b`, 'gi'), '')
  title = title.replace(new RegExp(`\\b\\d{1,2}\\s+(?:${MONTH_PATTERN})\\b`, 'gi'), '')
  for (const words of Object.values(PRIORITY_KEYWORDS)) {
    for (const w of words) title = title.replace(new RegExp(`\\b${escapeRegExp(w)}\\b`, 'gi'), '')
  }
  title = title.replace(/\bevery\s+day\b|\bdaily\b|\bevery\s+weekday\b|\bweekdays\b|\bevery\s+week\b|\bweekly\b|\bevery\s+month\b|\bmonthly\b/gi, '')
  title = title.replace(/\b(?:remind me to|remember to|please|task:?)\b/gi, '')
  title = title.replace(/,/g, ' ')
  title = title.replace(/[.!?]+(?=\s|$)/g, '')
  title = title.replace(/\s+/g, ' ').trim()
  title = title.replace(/^to\s+/i, '').trim()
  if (!title) {
    // Keep the original words (minus hashtags) when everything was a keyword.
    return extractTaskTags(sourceWithTags).text.trim()
  }
  return title
}

export function parseTaskInput(text, { availableCategories = [], now = new Date() } = {}) {
  const input = String(text || '').trim()
  const nowDate = resolveNow(now)
  if (!input) {
    return {
      title: '',
      due_date: null,
      due_time: null,
      priority: null,
      category: null,
      recurrence: 'none',
      tags: [],
      confidence: 0,
      requires_clarification: true
    }
  }

  const { text: textWithoutTags, tags } = extractTaskTags(input)
  const date = parseDate(textWithoutTags, nowDate)
  const time = parseTime(textWithoutTags)
  const priority = parsePriority(textWithoutTags)
  const recurrence = parseRecurrence(textWithoutTags)
  const category = suggestCategory(textWithoutTags, availableCategories)
  const title = cleanTitle(textWithoutTags, input)

  let confidence = 0.5
  if (date) confidence += 0.2
  if (time) confidence += 0.1
  if (priority) confidence += 0.1
  if (tags.length) confidence += 0.05
  if (title && title !== input) confidence += 0.1
  confidence = Math.min(1, confidence)

  const requires_clarification = !title || (!date && !time && !tags.length && !/\d/.test(input))

  return {
    title,
    due_date: date,
    due_time: time,
    priority: priority || null,
    category,
    recurrence,
    tags,
    confidence,
    requires_clarification
  }
}
