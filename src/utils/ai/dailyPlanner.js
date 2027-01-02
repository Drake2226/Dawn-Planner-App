// Deterministic daily planning helpers. AI may explain and propose a plan,
// but task ranking, availability and validation stay grounded in real records.
import { isValidISO, todayISO } from '../dates.js'
import { formatLocalDateTime, parseDateTime, rangesOverlap } from '../calendar/time.js'
import { findAvailableSlots } from '../calendar/availability.js'

export const DAILY_BUCKET_LABELS = {
  must: 'Must do',
  should: 'Should do',
  could: 'Could do',
  optional: 'Optional'
}

export function activeTasksForPlan(context = {}) {
  const seen = new Map()
  for (const task of [...(context.tasks || []), ...(context.overdueTasks || [])]) {
    if (!task || ['completed', 'cancelled'].includes(task.status)) continue
    seen.set(String(task.id), task)
  }
  return [...seen.values()]
}

export function scoreTask(task, today = todayISO()) {
  let score = 0
  const reasons = []
  const due = task.due_date || ''
  if (due && due < today) {
    score += 100
    reasons.push('overdue')
  } else if (due === today) {
    score += 55
    reasons.push('due today')
  } else if (due && due <= addDaysSafe(today, 3)) {
    score += 20
    reasons.push('due soon')
  }
  if (task.priority === 'urgent') {
    score += 35
    reasons.push('urgent priority')
  } else if (task.priority === 'high') {
    score += 25
    reasons.push('high priority')
  } else if (task.priority === 'low') {
    score -= 10
  }
  if (Number(task.is_urgent)) {
    score += 20
    reasons.push('marked urgent')
  }
  if (Number(task.is_important)) {
    score += 15
    reasons.push('marked important')
  }
  if (task.start_time) {
    score += 5
    reasons.push('already scheduled')
  }
  return { score, reasons }
}

function addDaysSafe(iso, amount) {
  const date = parseDateTime(iso)
  if (!date) return iso
  date.setDate(date.getDate() + amount)
  return formatLocalDateTime(date).slice(0, 10)
}

export function prioritizeTasksForDay(tasks = [], today = todayISO()) {
  const rows = tasks
    .filter(task => task && !['completed', 'cancelled'].includes(task.status))
    .map(task => ({ task, ...scoreTask(task, today) }))
    .sort((a, b) => b.score - a.score || String(a.task.due_date || '').localeCompare(String(b.task.due_date || '')) || Number(a.task.id) - Number(b.task.id))
  return rows.map(({ task, score, reasons }) => {
    let bucket = 'optional'
    if (score >= 85) bucket = 'must'
    else if (score >= 45) bucket = 'should'
    else if (score >= 15) bucket = 'could'
    const reasonParts = reasons.length ? reasons : ['no deadline pressure today']
    return {
      task,
      task_id: Number(task.id),
      bucket,
      score,
      rationale: `Ranked as ${DAILY_BUCKET_LABELS[bucket].toLowerCase()} because it is ${reasonParts.join(', ')}${task.due_date ? ` (due ${task.due_date})` : ''}.`
    }
  })
}

function durationForTask(task, defaultMinutes) {
  if (!task) return defaultMinutes
  const explicit = Number(task.estimated_minutes ?? task.est_minutes ?? task.duration_minutes)
  const base = Number.isFinite(explicit) && explicit > 0 ? explicit : defaultMinutes
  return Math.min(180, Math.max(10, Math.round(base)))
}

function slotFor(busy, { date, earliest = '00:00', latest = '23:59', durationMinutes, workingHours, bufferMinutes, maxSlots = 1 }) {
  const rangeStart = `${date}T${earliest}`
  const rangeEnd = `${date}T${latest}`
  const slots = findAvailableSlots({
    busy,
    rangeStart,
    rangeEnd,
    durationMinutes,
    workingHours,
    bufferMinutes,
    stepMinutes: 15,
    maxSlots
  })
  return slots[0] || null
}

function addBusy(busy, startAt, endAt, title, itemType = 'planned') {
  if (!startAt || !endAt || !rangesOverlap(startAt, endAt, startAt, endAt)) return
  busy.push({ start_at: startAt, end_at: endAt, title, item_type: itemType })
}

function overlapsAny(busy, startAt, endAt) {
  return busy.some(item => rangesOverlap(startAt, endAt, item.start_at, item.end_at))
}

// Builds a realistic local plan without any AI provider. Used for offline
// fallback and as the deterministic baseline when AI output fails validation.
export function buildLocalDailyPlan(context = {}) {
  const date = isValidISO(context.date) ? context.date : todayISO()
  const preferences = context.preferences || {}
  const workingHours = {
    start: context.workingHours?.start || '09:00',
    end: context.workingHours?.end || '18:00',
    days: Array.isArray(context.workingHours?.days) && context.workingHours.days.length
      ? context.workingHours.days
      : [1, 2, 3, 4, 5]
  }
  const defaultTaskMinutes = Math.max(10, Math.round(Number(context.defaultTaskMinutes) || 30))
  const breakMinutes = Math.max(0, Math.min(60, Math.round(Number(preferences.break_minutes ?? context.breakMinutes ?? 10))))
  const bufferMinutes = Math.max(0, Math.min(60, Math.round(Number(context.bufferMinutes) || 0)))

  const events = (context.events || []).filter(event => event && event.start_at && event.end_at)
  const busy = []
  for (const event of events) {
    if (String(event.start_at).slice(0, 10) === date) {
      busy.push({ start_at: event.start_at, end_at: event.end_at, title: event.title, item_type: 'event' })
    }
  }
  for (const block of context.blocks || []) {
    if (block?.start_at && block?.end_at && String(block.start_at).slice(0, 10) === date) {
      busy.push({ start_at: block.start_at, end_at: block.end_at, title: block.title || 'Time block', item_type: 'time_block' })
    }
  }
  for (const item of context.busyIntervals || []) {
    if (item?.start_at && item?.end_at && String(item.start_at).slice(0, 10) === date) {
      busy.push({ ...item })
    }
  }
  for (const task of activeTasksForPlan(context)) {
    if (String(task.due_date) !== date || !task.start_time) continue
    const startAt = `${date}T${String(task.start_time).slice(0, 5)}`
    const endAt = task.end_time
      ? `${date}T${String(task.end_time).slice(0, 5)}`
      : formatLocalDateTime(new Date(parseDateTime(startAt).getTime() + durationForTask(task, defaultTaskMinutes) * 60000))
    if (!overlapsAny(busy, startAt, endAt)) {
      busy.push({ start_at: startAt, end_at: endAt, title: task.title, item_type: 'task' })
    }
  }

  const scheduled = []
  const postponed = []
  const priorities = prioritizeTasksForDay(activeTasksForPlan(context), date)
  let itemOrder = 0

  for (const event of events) {
    if (String(event.start_at).slice(0, 10) !== date) continue
    scheduled.push({
      item_type: 'event',
      source_id: String(event.id),
      title: event.title || 'Calendar event',
      rationale: 'Existing calendar commitment — kept fixed and never moved automatically.',
      start_at: event.start_at,
      end_at: event.end_at,
      bucket: 'must',
      editable: false,
      sort_order: itemOrder++
    })
  }

  if (String(preferences.start_routine || '').trim()) {
    const slot = slotFor(busy, { date, earliest: '05:00', latest: '11:00', durationMinutes: 20, workingHours, bufferMinutes: 0 })
    if (slot) {
      scheduled.push({
        item_type: 'routine', source_id: '', title: 'Start routine', rationale: String(preferences.start_routine).trim(),
        start_at: slot.start_at, end_at: slot.end_at, bucket: 'should', sort_order: itemOrder++
      })
      addBusy(busy, slot.start_at, slot.end_at, 'Start routine', 'routine')
    }
  }

  let focusBlockCount = 0
  const maxTaskBlocks = 10
  for (const entry of priorities) {
    const task = entry.task
    if (scheduled.filter(item => item.item_type === 'task').length >= maxTaskBlocks || entry.bucket === 'optional') {
      postponed.push({ task_id: entry.task_id, reason: entry.bucket === 'optional' ? 'Optional — defer unless time opens up.' : 'No realistic free slot left today.' })
      continue
    }
    const alreadyTimed = context.busyIntervals?.some(item => item.item_type === 'task' && String(item.id ?? '') === String(task.id))
    if (alreadyTimed) {
      scheduled.push({
        item_type: 'task', source_id: String(task.id), title: task.title, rationale: entry.rationale,
        start_at: `${date}T${String(task.start_time).slice(0, 5)}`,
        end_at: task.end_time ? `${date}T${String(task.end_time).slice(0, 5)}` : null,
        bucket: entry.bucket, sort_order: itemOrder++
      })
      continue
    }
    const duration = durationForTask(task, defaultTaskMinutes)
    const slot = slotFor(busy, { date, earliest: workingHours.start, latest: workingHours.end, durationMinutes: duration, workingHours, bufferMinutes })
    if (!slot) {
      postponed.push({ task_id: entry.task_id, reason: 'No realistic open slot inside working hours today.' })
      continue
    }
    scheduled.push({
      item_type: 'task', source_id: String(task.id), title: task.title, rationale: entry.rationale,
      start_at: slot.start_at, end_at: slot.end_at, bucket: entry.bucket, sort_order: itemOrder++
    })
    addBusy(busy, slot.start_at, slot.end_at, task.title, 'task')
    focusBlockCount += 1
    if (focusBlockCount % 2 === 0 && breakMinutes > 0) {
      const breakStart = formatLocalDateTime(new Date(parseDateTime(slot.end_at).getTime() + 5 * 60000))
      const breakEnd = formatLocalDateTime(new Date(parseDateTime(breakStart).getTime() + breakMinutes * 60000))
      if (breakEnd.slice(0, 10) === date && !overlapsAny(busy, breakStart, breakEnd)) {
        scheduled.push({
          item_type: 'break', source_id: '', title: 'Recharge break',
          rationale: `A ${breakMinutes}-minute break after two focus blocks helps sustain attention.`,
          start_at: breakStart, end_at: breakEnd, bucket: 'should', sort_order: itemOrder++
        })
        addBusy(busy, breakStart, breakEnd, 'Recharge break', 'break')
      }
    }
  }

  for (const habit of context.habits || []) {
    if (!habit || (!habit.dueToday && !habit.scheduledToday)) continue
    const preferred = habit.reminder_time ? String(habit.reminder_time).slice(0, 5) : '08:00'
    let slot = slotFor(busy, { date, earliest: preferred, latest: '21:00', durationMinutes: 15, workingHours: { ...workingHours, days: [0, 1, 2, 3, 4, 5, 6], start: '06:00', end: '21:30' }, bufferMinutes: 0 })
    if (slot) {
      scheduled.push({
        item_type: 'habit', source_id: String(habit.id), title: `Habit: ${habit.name}`,
        rationale: habit.reminder_time ? `Scheduled near your ${preferred} habit reminder.` : 'Scheduled on a day this habit is due.',
        start_at: slot.start_at, end_at: slot.end_at, bucket: 'should', sort_order: itemOrder++
      })
      addBusy(busy, slot.start_at, slot.end_at, `Habit: ${habit.name}`, 'habit')
    }
  }

  for (const goal of (context.goals || []).slice(0, 2)) {
    if (!goal || Number(goal.progress) >= 100) continue
    const slot = slotFor(busy, { date, earliest: workingHours.start, latest: workingHours.end, durationMinutes: 25, workingHours, bufferMinutes })
    if (!slot) break
    scheduled.push({
      item_type: 'goal', source_id: String(goal.id), title: `Goal focus: ${goal.title}`,
      rationale: `Active goal at ${Math.round(Number(goal.progress) || 0)}% progress${goal.target_date ? `, target ${goal.target_date}` : ''}.`,
      start_at: slot.start_at, end_at: slot.end_at, bucket: 'could', sort_order: itemOrder++
    })
    addBusy(busy, slot.start_at, slot.end_at, `Goal focus: ${goal.title}`, 'goal')
  }

  const reviewSlot = slotFor(busy, { date, earliest: '19:00', latest: '22:00', durationMinutes: 15, workingHours: { ...workingHours, days: [0, 1, 2, 3, 4, 5, 6], start: '19:00', end: '22:00' }, bufferMinutes: 0 })
  if (reviewSlot) {
    scheduled.push({
      item_type: 'review', source_id: '', title: 'End-of-day review',
      rationale: 'A short review closes the day and helps tomorrow start smoothly.',
      start_at: reviewSlot.start_at, end_at: reviewSlot.end_at, bucket: 'should', sort_order: itemOrder++
    })
  }

  scheduled.sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)))
  scheduled.forEach((item, index) => { item.sort_order = index })

  const taskCount = scheduled.filter(item => item.item_type === 'task').length
  const scheduledHabits = scheduled.filter(item => item.item_type === 'habit').length
  const summaryParts = [
    `${priorities.length} active ${priorities.length === 1 ? 'task' : 'tasks'} reviewed for ${date}.`,
    taskCount ? `${taskCount} task${taskCount === 1 ? '' : 's'} placed into realistic time blocks.` : 'No tasks could be placed into open slots today.',
    events.length ? `${events.length} calendar commitment${events.length === 1 ? '' : 's'} kept fixed.` : 'No calendar events on this day.',
    scheduledHabits ? `${scheduledHabits} habit reminder${scheduledHabits === 1 ? '' : 's'} included.` : ''
  ].filter(Boolean)

  return {
    summary: summaryParts.join(' '),
    priorities: priorities.map(({ task_id, bucket, rationale }) => ({ task_id, bucket, rationale })),
    schedule: scheduled,
    postponed,
    warnings: postponed.some(item => item.reason.includes('No realistic')) ? ['Some tasks were postponed because there is not enough open time today.'] : [],
    source: 'local'
  }
}
