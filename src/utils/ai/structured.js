// Structured-output parsing and validation for Dawn AI. Pure module with no
// database or UI imports so it can be unit-tested with node --test.
import { isValidISO, todayISO, toISO } from '../dates.js'
import { isValidRange, parseDateTime, rangesOverlap } from '../calendar/time.js'

export const AI_PROMPT_VERSION = 'dawn-ai-v1'

export const DAILY_BUCKETS = ['must', 'should', 'could', 'optional']
export const DAILY_ITEM_TYPES = ['task', 'break', 'habit', 'goal', 'routine', 'review', 'event']

export function stripCodeFences(text) {
  const raw = String(text || '').trim()
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fenced ? fenced[1].trim() : raw
}

export function parseJsonResponse(raw) {
  if (raw && typeof raw === 'object') return raw
  const text = stripCodeFences(raw)
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    // Some providers wrap JSON in prose. Recover the first complete object.
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

export function textList(value, maxItems = 8, maxLength = 300) {
  if (!Array.isArray(value)) return []
  return value
    .map(item => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, maxItems)
    .map(item => item.slice(0, maxLength))
}

export function normalizedText(value, maxLength = 1200) {
  return String(value ?? '').trim().slice(0, maxLength)
}

const DIAGNOSIS_PATTERNS = [
  /\byou\s+(?:likely\s+|probably\s+|definitely\s+)?have\s+(?:depression|anxiety|adhd|add|bipolar|ptsd|ocd|an eating disorder|a mental (?:health )?(?:illness|disorder))\b/i,
  /\b(?:this|it)\s+(?:is|indicates|suggests|means)\s+(?:clinical\s+)?(?:depression|anxiety disorder|adhd|bipolar disorder|ptsd|ocd)\b/i,
  /\bdiagnos(?:e|ed|is|ing)\b/i
]

// Journal AI may describe user-reported feelings, but must never diagnose.
export function hasDiagnosticClaim(text) {
  const value = String(text || '')
  return DIAGNOSIS_PATTERNS.some(pattern => pattern.test(value))
}

export function validateDailyPlanOutput(output, context = {}) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const planDate = isValidISO(context.date) ? context.date : fallbackToday(context.now)
  const taskIds = new Set((context.tasks || []).map(task => String(task.id)))
  const habitIds = new Set((context.habits || []).map(habit => String(habit.id)))
  const goalIds = new Set((context.goals || []).map(goal => String(goal.id)))
  const eventIds = new Set((context.events || []).map(event => String(event.id)))
  const summary = normalizedText(output.summary, 2400)
  if (!summary) errors.push('summary is required.')

  const priorities = []
  const seenPriorityIds = new Set()
  if (output.priorities !== undefined && !Array.isArray(output.priorities)) {
    errors.push('priorities must be an array.')
  }
  for (const raw of Array.isArray(output.priorities) ? output.priorities.slice(0, 60) : []) {
    if (!raw || typeof raw !== 'object') {
      errors.push('Each priority must be an object.')
      continue
    }
    const taskId = String(raw.task_id ?? '')
    if (!taskIds.has(taskId)) {
      errors.push(`Unknown task id in priorities: ${taskId || '(empty)'}.`)
      continue
    }
    if (seenPriorityIds.has(taskId)) continue
    seenPriorityIds.add(taskId)
    const bucket = DAILY_BUCKETS.includes(raw.bucket) ? raw.bucket : null
    if (!bucket) errors.push(`Invalid priority bucket for task ${taskId}.`)
    const rationale = normalizedText(raw.rationale, 500)
    if (!rationale) errors.push(`Priority rationale is required for task ${taskId}.`)
    priorities.push({ task_id: taskId, bucket: bucket || 'should', rationale })
  }

  const busy = (context.busyIntervals || []).filter(item => item && isValidRange(item.start_at, item.end_at))
  const schedule = []
  if (output.schedule !== undefined && !Array.isArray(output.schedule)) {
    errors.push('schedule must be an array.')
  }
  for (const raw of Array.isArray(output.schedule) ? output.schedule.slice(0, 60) : []) {
    if (!raw || typeof raw !== 'object') {
      errors.push('Each schedule item must be an object.')
      continue
    }
    const itemType = DAILY_ITEM_TYPES.includes(raw.item_type) ? raw.item_type : null
    if (!itemType) {
      errors.push(`Unsupported schedule item type: ${String(raw.item_type || '')}.`)
      continue
    }
    const startAt = normalizedText(raw.start_at, 32)
    const endAt = normalizedText(raw.end_at, 32)
    if (!isValidRange(startAt, endAt)) {
      errors.push(`Invalid time range for ${itemType}.`)
      continue
    }
    const start = parseDateTime(startAt)
    const end = parseDateTime(endAt)
    if (String(startAt).slice(0, 10) !== planDate || String(endAt).slice(0, 10) !== planDate) {
      errors.push('Daily plan items must stay within the selected day.')
      continue
    }
    if (start.getHours() < 5 || end.getHours() > 23 || (end.getHours() === 23 && end.getMinutes() > 59)) {
      errors.push('Daily plan items must fall between 05:00 and 23:59.')
      continue
    }
    if (end.getTime() - start.getTime() > 6 * 60 * 60000) {
      errors.push('A proposed block cannot be longer than 6 hours.')
      continue
    }
    const overlapBusy = busy.find(item => rangesOverlap(startAt, endAt, item.start_at, item.end_at))
    if (overlapBusy) {
      errors.push(`Proposed ${itemType} overlaps an existing commitment (${overlapBusy.title || 'busy'}).`)
      continue
    }
    const overlapProposal = schedule.find(item => rangesOverlap(startAt, endAt, item.start_at, item.end_at))
    if (overlapProposal) {
      errors.push(`Proposed ${itemType} overlaps another proposed item.`)
      continue
    }
    const sourceId = raw.source_id === undefined || raw.source_id === null ? '' : String(raw.source_id)
    if (itemType === 'task' && !taskIds.has(sourceId)) errors.push(`Unknown task id in schedule: ${sourceId || '(empty)'}.`)
    if (itemType === 'habit' && sourceId && !habitIds.has(sourceId)) errors.push(`Unknown habit id in schedule: ${sourceId}.`)
    if (itemType === 'goal' && sourceId && !goalIds.has(sourceId)) errors.push(`Unknown goal id in schedule: ${sourceId}.`)
    if (itemType === 'event' && !eventIds.has(sourceId)) errors.push(`Unknown event id in schedule: ${sourceId || '(empty)'}.`)
    const title = normalizedText(raw.title, 240)
    if (!title) errors.push(`Schedule item title is required for ${itemType}.`)
    schedule.push({
      item_type: itemType,
      source_id: sourceId,
      title: title || itemType,
      start_at: startAt,
      end_at: endAt,
      rationale: normalizedText(raw.rationale, 600),
      bucket: DAILY_BUCKETS.includes(raw.bucket) ? raw.bucket : 'should'
    })
  }

  const postponed = []
  for (const raw of Array.isArray(output.postponed) ? output.postponed.slice(0, 30) : []) {
    if (!raw || typeof raw !== 'object') continue
    const taskId = String(raw.task_id ?? '')
    if (!taskIds.has(taskId)) {
      errors.push(`Unknown task id in postponed: ${taskId || '(empty)'}.`)
      continue
    }
    postponed.push({ task_id: taskId, reason: normalizedText(raw.reason, 400) })
  }

  return {
    ok: errors.length === 0,
    errors,
    value: errors.length
      ? null
      : {
          summary,
          priorities,
          schedule,
          postponed,
          warnings: textList(output.warnings, 10, 400)
        }
  }
}

// Generic validator used by feature services that expect a JSON object with
// a summary plus arrays of short text items.
export function validateInsightOutput(output, { maxPoints = 10 } = {}) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const summary = normalizedText(output.summary, 4000)
  if (!summary) errors.push('summary is required.')
  const points = Array.isArray(output.points)
    ? output.points.slice(0, maxPoints).map(point => normalizedText(point, 600)).filter(Boolean)
    : []
  const recommendations = []
  for (const raw of Array.isArray(output.recommendations) ? output.recommendations.slice(0, 12) : []) {
    if (typeof raw === 'string') {
      const title = normalizedText(raw, 240)
      if (title) recommendations.push({ title, explanation: '', priority: 'medium' })
      continue
    }
    if (!raw || typeof raw !== 'object') continue
    const title = normalizedText(raw.title, 240)
    if (!title) continue
    recommendations.push({
      title,
      explanation: normalizedText(raw.explanation, 1200),
      priority: ['low', 'medium', 'high', 'critical'].includes(raw.priority) ? raw.priority : 'medium'
    })
  }
  const text = `${summary}\n${points.join('\n')}\n${recommendations.map(item => `${item.title} ${item.explanation}`).join('\n')}`
  if (hasDiagnosticClaim(text)) errors.push('Response contains a diagnostic claim, which is not allowed.')
  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : { summary, points, recommendations, raw: output }
  }
}

// Answers to natural-language questions. `basis` is a short label describing
// which records were used; `isEstimate` must be true when the answer includes
// a projection or forecast.
export function validateAnswerOutput(output, { allowEmpty = false } = {}) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const answer = normalizedText(output.answer ?? output.summary, 4000)
  if (!answer && !allowEmpty) errors.push('answer is required.')
  const text = `${answer}\n${normalizedText(output.explanation, 1200)}`
  if (hasDiagnosticClaim(text)) errors.push('Response contains a diagnostic claim, which is not allowed.')
  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : {
      answer,
      basis: normalizedText(output.basis, 200) || 'provided app context',
      isEstimate: Boolean(output.is_estimate ?? output.isEstimate),
      points: textList(output.points, 6, 300)
    }
  }
}

function fallbackToday(now) {
  if (now instanceof Date && !Number.isNaN(now.getTime())) return toISO(now)
  return todayISO()
}

export function validateTaskClassificationOutput(output, context = {}) {
  const errors = []
  if (!output || typeof output !== 'object') {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const taskIds = new Set((context.tasks || []).map(task => String(task.id)))
  const items = []
  for (const raw of Array.isArray(output.items) ? output.items.slice(0, 50) : []) {
    if (!raw || typeof raw !== 'object') continue
    const taskId = String(raw.task_id ?? '')
    if (!taskIds.has(taskId)) {
      errors.push(`Unknown task id: ${taskId}.`)
      continue
    }
    if (!['low', 'medium', 'high', 'urgent'].includes(raw.priority)) {
      errors.push(`Invalid priority for task ${taskId}.`)
      continue
    }
    items.push({
      task_id: taskId,
      priority: raw.priority,
      urgent: raw.urgent === undefined ? null : Boolean(raw.urgent),
      important: raw.important === undefined ? null : Boolean(raw.important),
      reason: normalizedText(raw.reason, 400)
    })
  }
  if (errors.length) return { ok: false, value: null, errors }
  return { ok: true, value: { items }, errors: [] }
}
