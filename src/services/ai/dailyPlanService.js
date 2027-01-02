// Daily Planning Assistant service. Deterministic data collection and local
// planning stay separate from AI orchestration. Any AI output is validated
// against real IDs, day bounds and existing commitments before it is stored.
import * as aiRepo from 'src/database/repositories/aiRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { addDays, isValidISO, todayISO } from 'src/utils/dates'
import { formatLocalDateTime, parseDateTime, rangesOverlap, timeToMinutes } from 'src/utils/calendar/time'
import { isHabitScheduledOn, parseScheduleDays } from 'src/utils/habitStats'
import { buildLocalDailyPlan, prioritizeTasksForDay } from 'src/utils/ai/dailyPlanner'
import { AI_PROMPT_VERSION, parseJsonResponse, validateDailyPlanOutput } from 'src/utils/ai/structured'
import { getEventsOnDate } from 'src/services/EventService'
import { getHabitsWithStats } from 'src/services/HabitService'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { getDailyBlocks } from 'src/services/TimeBlockService'
import { previewTaskConflicts, saveTask } from 'src/services/TaskService'
import { createBlock } from 'src/services/TimeBlockService'
import { runStructuredAi } from './orchestrator'
import { buildDailyPlanMessages } from './prompts'

function settingsSnapshot() {
  try {
    const settings = useSettingsStore(piniaInstance)
    return {
      workingHours: {
        start: String(settings.workingHoursStart || '09:00').slice(0, 5),
        end: String(settings.workingHoursEnd || '18:00').slice(0, 5),
        days: Array.isArray(settings.workingHoursDays) ? settings.workingHoursDays.map(Number) : [1, 2, 3, 4, 5]
      },
      defaultTaskMinutes: Math.max(10, Math.round(Number(settings.defaultTaskMinutes) || 30)),
      bufferMinutes: Math.max(0, Math.min(60, Math.round(Number(settings.conflictBufferMinutes) || 0))),
      weekStart: Number(settings.weekStart ?? 1),
      currency: settings.currency || 'PHP',
      locale: settings.locale || 'en-PH',
      timeFormat: settings.timeFormat || '12h'
    }
  } catch {
    return {
      workingHours: { start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5] },
      defaultTaskMinutes: 30, bufferMinutes: 0, weekStart: 1, currency: 'PHP', locale: 'en-PH', timeFormat: '12h'
    }
  }
}

function cleanTaskForContext(task) {
  return {
    id: task.id,
    title: task.title,
    due_date: task.due_date,
    start_time: task.start_time || null,
    end_time: task.end_time || null,
    priority: task.priority,
    category: task.category,
    status: task.status,
    is_urgent: Number(task.is_urgent) ? 1 : 0,
    is_important: Number(task.is_important) ? 1 : 0,
    notes: String(task.notes || '').slice(0, 200)
  }
}

function busyFromTimedTask(task, date, defaultMinutes) {
  if (!task?.start_time) return null
  const startAt = `${date}T${String(task.start_time).slice(0, 5)}`
  const start = parseDateTime(startAt)
  if (!start) return null
  const endAt = task.end_time
    ? `${date}T${String(task.end_time).slice(0, 5)}`
    : formatLocalDateTime(new Date(start.getTime() + defaultMinutes * 60000))
  if (!endAt || endAt <= startAt) return null
  return { id: task.id, start_at: startAt, end_at: endAt, title: task.title, item_type: 'task' }
}

function normalizeEvent(event, date) {
  const startAt = String(event?.start_at || '').slice(0, 16)
  const endAt = String(event?.end_at || '').slice(0, 16)
  if (String(startAt).slice(0, 10) !== date || String(endAt).slice(0, 10) !== date || endAt <= startAt) return null
  return {
    id: event.id ?? event.occurrence_key,
    occurrence_key: event.occurrence_key || '',
    title: event.title || 'Calendar event',
    start_at: startAt,
    end_at: endAt,
    all_day: false,
    category: event.category || 'Personal',
    location: String(event.location || '').slice(0, 120)
  }
}

// Collects only what is needed for one day. Local planning uses the full
// context; AI sharing filters are applied later by buildAiContext.
export async function buildDailyContext(date = todayISO(), preferences = null) {
  const planDate = isValidISO(date) ? date : todayISO()
  const prefs = preferences || await aiRepo.ensurePreferences()
  const settings = settingsSnapshot()

  const [dayTasks, overdueTasks, rawEvents, rawBlocks, habits, goals] = await Promise.all([
    taskRepo.listTasksByDate(planDate),
    taskRepo.listOverdueTasks(planDate),
    getEventsOnDate(planDate).catch(() => []),
    getDailyBlocks(planDate).catch(() => []),
    getHabitsWithStats({ includeArchived: false }).catch(() => []),
    getGoalsWithMilestones({ status: 'active' }).catch(() => [])
  ])

  const events = []
  const allDayEvents = []
  for (const raw of rawEvents || []) {
    if (Number(raw.all_day)) {
      if (String(raw.start_at || '').slice(0, 10) <= planDate && String(raw.end_at || '').slice(0, 10) >= planDate) {
        allDayEvents.push({ id: raw.id, title: raw.title || 'All-day event' })
      }
      continue
    }
    const normalized = normalizeEvent(raw, planDate)
    if (normalized) events.push(normalized)
  }

  const blocks = (rawBlocks || [])
    .filter(block => block && ['planned', 'in_progress'].includes(String(block.status || 'planned')))
    .map(block => ({
      id: block.id,
      title: block.title || 'Time block',
      start_at: String(block.start_at || '').slice(0, 16),
      end_at: String(block.end_at || '').slice(0, 16),
      task_id: block.task_id ?? null
    }))
    .filter(block => String(block.start_at).slice(0, 10) === planDate && block.end_at > block.start_at)

  const tasks = (dayTasks || []).map(cleanTaskForContext)
  const overdue = (overdueTasks || []).map(cleanTaskForContext)

  const busyIntervals = []
  for (const event of events) {
    busyIntervals.push({ id: event.id, start_at: event.start_at, end_at: event.end_at, title: event.title, item_type: 'event' })
  }
  for (const block of blocks) {
    busyIntervals.push({ id: block.id, start_at: block.start_at, end_at: block.end_at, title: block.title, item_type: 'time_block' })
  }
  for (const task of [...tasks, ...overdue]) {
    if (task.due_date !== planDate) continue
    const timed = busyFromTimedTask(task, planDate, settings.defaultTaskMinutes)
    if (timed) busyIntervals.push(timed)
  }

  const habitsContext = (habits || []).filter(habit => !Number(habit.archived)).map(habit => {
    const startDate = isValidISO(habit.start_date) ? habit.start_date : ''
    const paused = Boolean(Number(habit.paused))
    const scheduledToday = !paused && (!startDate || startDate <= planDate) && isHabitScheduledOn(habit, planDate)
    const completedToday = (habit.logs || []).some(log => String(log.log_date).slice(0, 10) === planDate && Number(log.completed ?? 1) === 1)
    return {
      id: habit.id,
      name: habit.name,
      category: habit.category || '',
      icon: habit.icon || 'sparkles',
      color: habit.color || '#C9EBD9',
      frequency_type: habit.frequency_type || 'daily',
      schedule_days: parseScheduleDays(habit),
      target_frequency: Number(habit.target_frequency) || 1,
      reminder_time: habit.reminder_time ? String(habit.reminder_time).slice(0, 5) : '',
      paused,
      scheduledToday,
      completedToday,
      dueToday: scheduledToday && !completedToday
    }
  })

  const goalsContext = (goals || []).map(goal => ({
    id: goal.id,
    title: goal.title,
    progress: Number(goal.progress) || 0,
    target_date: goal.target_date || null,
    category: goal.category || ''
  }))

  return {
    date: planDate,
    isToday: planDate === todayISO(),
    preferences: {
      break_minutes: Number(prefs?.break_minutes ?? 10),
      start_routine: prefs?.start_routine || '',
      end_routine: prefs?.end_routine || '',
      focus_window: prefs?.focus_window || 'morning'
    },
    workingHours: settings.workingHours,
    defaultTaskMinutes: settings.defaultTaskMinutes,
    bufferMinutes: settings.bufferMinutes,
    timeFormat: settings.timeFormat,
    tasks,
    overdueTasks: overdue.filter(task => task.due_date < planDate),
    timedTasks: [...tasks, ...overdue.filter(task => task.due_date === planDate)]
      .map(task => busyFromTimedTask(task, planDate, settings.defaultTaskMinutes))
      .filter(Boolean),
    events,
    allDayEvents,
    blocks,
    busyIntervals,
    habits: habitsContext,
    goals: goalsContext
  }
}

// AI context respects module sharing toggles and stays compact.
export function buildAiContext(context, preferences = {}) {
  const shareCalendar = preferences.share_calendar !== false
  const shareHabits = preferences.share_habits !== false
  const shareGoals = preferences.share_goals !== false
  const shareTasks = preferences.share_tasks !== false
  const ranks = new Map(prioritizeTasksForDay([...(context.tasks || []), ...(context.overdueTasks || [])], context.date).map(row => [String(row.task_id), row.bucket]))
  const taskList = (context.tasks || []).slice(0, 40).map(task => ({ ...task, notes: String(task.notes || '').slice(0, 120) }))
  const overdueList = (context.overdueTasks || []).slice(0, 20).map(task => ({ ...task, notes: String(task.notes || '').slice(0, 120) }))
  return {
    date: context.date,
    today: todayISO(),
    time_format: context.timeFormat,
    working_hours: context.workingHours,
    default_task_minutes: context.defaultTaskMinutes,
    preferences: { ...context.preferences },
    tasks: shareTasks ? taskList : [],
    overdue_tasks: shareTasks ? overdueList : [],
    events: shareCalendar ? context.events : [],
    all_day_events: shareCalendar ? context.allDayEvents : [],
    busy_intervals: [
      ...(shareCalendar ? context.events.map(event => ({ start_at: event.start_at, end_at: event.end_at, title: event.title, item_type: 'event' })) : []),
      ...(context.blocks || []).map(block => ({ start_at: block.start_at, end_at: block.end_at, title: block.title, item_type: 'time_block' })),
      ...(shareTasks ? context.timedTasks || [] : [])
    ],
    habits: shareHabits ? context.habits.map(habit => ({
      id: habit.id, name: habit.name, frequency_type: habit.frequency_type, target_frequency: habit.target_frequency,
      reminder_time: habit.reminder_time, dueToday: habit.dueToday, scheduledToday: habit.scheduledToday, completedToday: habit.completedToday
    })) : [],
    goals: shareGoals ? context.goals.slice(0, 10) : [],
    hints: {
      local_buckets: shareTasks ? Object.fromEntries(ranks) : {},
      note: 'Tasks marked timed or in busy_intervals are already fixed; do not propose overlapping items.'
    }
  }
}

function preferredTitleFromSources(item, context) {
  const id = String(item.source_id ?? '')
  if (item.item_type === 'task') {
    const task = [...(context.tasks || []), ...(context.overdueTasks || [])].find(row => String(row.id) === id)
    return task?.title || item.title
  }
  if (item.item_type === 'event') {
    const event = (context.events || []).find(row => String(row.id) === id)
    return event?.title || item.title
  }
  if (item.item_type === 'habit') {
    const habit = (context.habits || []).find(row => String(row.id) === id)
    return habit ? `Habit: ${habit.name}` : item.title
  }
  if (item.item_type === 'goal') {
    const goal = (context.goals || []).find(row => String(row.id) === id)
    return goal ? `Goal focus: ${goal.title}` : item.title
  }
  return item.title
}

// Converts validated plan output into persistable plan items. Fixed events
// and already-timed tasks are always included as non-editable commitments.
export function materializePlanItems(planValue, context) {
  const priorities = new Map((planValue.priorities || []).map(row => [String(row.task_id), row]))
  const items = []
  const seen = new Set()
  const addItem = (item) => {
    const key = item.item_type === 'task' || item.item_type === 'event' || item.item_type === 'habit' || item.item_type === 'goal'
      ? `${item.item_type}:${item.source_id}`
      : `${item.item_type}:${item.proposed_start || ''}:${item.title}`
    if (item.item_type !== 'task' && seen.has(key)) return
    if (seen.has(key)) return
    seen.add(key)
    items.push(item)
  }

  for (const event of context.events || []) {
    addItem({
      item_type: 'event', source_module: 'event', source_id: String(event.id), title: event.title,
      rationale: 'Existing calendar commitment — kept fixed and never moved automatically.',
      proposed_start: event.start_at, proposed_end: event.end_at, bucket: 'must', editable: false
    })
  }
  for (const timed of context.timedTasks || []) {
    const task = [...(context.tasks || []), ...(context.overdueTasks || [])].find(row => String(row.id) === String(timed.id))
    addItem({
      item_type: 'task', source_module: 'task', source_id: String(timed.id), title: task?.title || timed.title,
      rationale: 'Already scheduled on this task for the selected day.',
      proposed_start: timed.start_at, proposed_end: timed.end_at, bucket: priorities.get(String(timed.id))?.bucket || 'must', editable: false
    })
  }
  for (const raw of planValue.schedule || []) {
    if (raw.item_type === 'event') continue
    const taskId = raw.item_type === 'task' ? String(raw.source_id) : ''
    if (taskId && seen.has(`task:${taskId}`)) continue
    const priority = taskId ? priorities.get(taskId) : null
    addItem({
      item_type: raw.item_type,
      source_module: raw.item_type === 'task' ? 'task' : raw.item_type === 'habit' ? 'habit' : raw.item_type === 'goal' ? 'goal' : '',
      source_id: raw.source_id ? String(raw.source_id) : '',
      title: preferredTitleFromSources(raw, context),
      rationale: raw.rationale || priority?.rationale || '',
      proposed_start: raw.start_at, proposed_end: raw.end_at,
      bucket: raw.bucket || priority?.bucket || 'should',
      editable: true
    })
  }
  for (const row of planValue.priorities || []) {
    if (seen.has(`task:${String(row.task_id)}`)) continue
    const task = [...(context.tasks || []), ...(context.overdueTasks || [])].find(item => String(item.id) === String(row.task_id))
    if (!task) continue
    const postponed = (planValue.postponed || []).find(item => String(item.task_id) === String(row.task_id))
    addItem({
      item_type: 'task', source_module: 'task', source_id: String(task.id), title: task.title,
      rationale: postponed ? `${row.rationale} Postponed: ${postponed.reason}` : row.rationale,
      proposed_start: null, proposed_end: null, bucket: row.bucket || 'should', editable: true
    })
  }
  return items.map((item, index) => ({ ...item, sort_order: index }))
}

function normalizePlanValue(planValue, context) {
  const priorities = (planValue.priorities || []).map(row => ({
    task_id: Number(row.task_id),
    bucket: row.bucket,
    rationale: row.rationale
  }))
  const postponed = (planValue.postponed || []).map(row => ({ task_id: Number(row.task_id), reason: row.reason }))
  return {
    summary: String(planValue.summary || ''),
    priorities,
    schedule: planValue.schedule || [],
    postponed,
    warnings: planValue.warnings || [],
    source: planValue.source || 'ai'
  }
}

export async function generateDailyPlan({ date = todayISO() } = {}) {
  const planDate = isValidISO(date) ? date : todayISO()
  const prefs = await aiRepo.ensurePreferences()
  const context = await buildDailyContext(planDate, prefs)
  const localPlan = buildLocalDailyPlan(context)
  const canUseAi = Boolean(prefs.ai_enabled) && prefs.share_tasks !== false && prefs.share_calendar !== false

  let result
  if (!canUseAi) {
    result = {
      ok: true,
      source: 'local',
      value: localPlan,
      meta: {
        usedFallback: true,
        reason: !prefs.ai_enabled ? 'ai_disabled' : 'sharing_disabled',
        provider: '', model: '', latencyMs: 0, errors: []
      }
    }
  } else {
    const aiContext = buildAiContext(context, prefs)
    const messages = buildDailyPlanMessages({ context: aiContext, date: planDate })
    result = await runStructuredAi({
      feature: 'daily_plan',
      messages,
      maxTokens: 2200,
      parse: rawText => {
        const parsed = parseJsonResponse(rawText)
        return validateDailyPlanOutput(parsed, aiContext)
      },
      fallback: localPlan
    })
  }

  const planValue = normalizePlanValue(result.value || localPlan, context)
  const usedAi = result.source === 'ai'
  if (!usedAi) {
    // Local fallback schedules already use the same snake_case keys as the
    // validated AI shape; materialize keeps fixed events/timed tasks and maps
    // proposed items into persistable plan items.
    planValue.priorities = localPlan.priorities || []
    planValue.postponed = localPlan.postponed || []
    planValue.warnings = localPlan.warnings || []
    planValue.summary = localPlan.summary || planValue.summary
  }
  const items = materializePlanItems({ ...planValue, schedule: planValue.schedule || [] }, context)

  const latest = await aiRepo.getLatestDailyPlan(planDate)
  if (latest && latest.status === 'draft') {
    await aiRepo.deleteDailyPlan(latest.id)
  }
  const meta = result.meta || {}
  const source = usedAi ? 'ai' : 'local'
  const contextSummary = {
    source,
    usedFallback: !usedAi,
    fallbackReason: usedAi ? null : (meta.reason || meta.fallbackReason || 'local'),
    provider: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    generated_at: new Date().toISOString(),
    date: planDate,
    counts: {
      tasksConsidered: (context.tasks || []).length + (context.overdueTasks || []).length,
      events: (context.events || []).length,
      habitsDue: (context.habits || []).filter(habit => habit.dueToday).length,
      goals: (context.goals || []).length,
      scheduled: items.filter(item => item.proposed_start).length
    },
    priorities: planValue.priorities,
    postponed: planValue.postponed,
    warnings: planValue.warnings,
    latencyMs: meta.latencyMs || 0,
    errors: (meta.errors || []).map(error => error.code || 'error').slice(0, 3)
  }
  const plan = await aiRepo.createDailyPlan({
    plan_date: planDate,
    summary: planValue.summary,
    provider_name: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    prompt_version: AI_PROMPT_VERSION,
    context_summary: contextSummary
  }, items)
  return plan
}

export async function getLatestPlan(date = todayISO()) {
  return aiRepo.getLatestDailyPlan(date)
}

export async function listRecentPlans(limit = 14) {
  return aiRepo.listDailyPlans({ limit })
}

export async function deletePlan(id) {
  return aiRepo.deleteDailyPlan(id)
}

function combineLocal(date, value) {
  if (!value) return ''
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return text.slice(0, 16)
  if (/^\d{2}:\d{2}/.test(text)) return `${date}T${text.slice(0, 5)}`
  return ''
}

function validateItemTimes(date, startAt, endAt) {
  if (!startAt || !endAt) throw new Error('Choose both a start and end time for this item.')
  if (String(startAt).slice(0, 10) !== date || String(endAt).slice(0, 10) !== date) {
    throw new Error('Plan items must stay within the selected day.')
  }
  const start = parseDateTime(startAt)
  const end = parseDateTime(endAt)
  if (!start || !end || end <= start) throw new Error('End time must be after start time.')
  if (start.getHours() < 5 || end.getHours() > 23) throw new Error('Plan items must fall between 05:00 and 23:59.')
  if (end - start > 6 * 60 * 60000) throw new Error('A proposed block cannot be longer than 6 hours.')
}

export async function acceptDailyPlanItem(itemId, { start_at = null, end_at = null, force = false } = {}) {
  const item = await aiRepo.getDailyPlanItem(itemId)
  if (!item) throw new Error('Plan item not found.')
  const plan = await aiRepo.getDailyPlan(item.plan_id)
  if (!plan) throw new Error('Plan not found.')
  if (!item.editable) throw new Error('This item is a fixed commitment and cannot be changed from the plan.')
  if (['accepted', 'completed'].includes(item.status)) return { item, alreadyAccepted: true }
  const date = plan.plan_date
  const startAt = combineLocal(date, start_at || item.proposed_start)
  const endAt = combineLocal(date, end_at || item.proposed_end)
  if (!startAt || !endAt) {
    throw new Error('This item has no proposed time. Choose a start and end time before adding it.')
  }
  validateItemTimes(date, startAt, endAt)

  // Check against current commitments right before writing.
  const context = await buildDailyContext(date)
  const ownTaskId = item.item_type === 'task' && item.source_id ? String(item.source_id) : ''
  const busy = (context.busyIntervals || []).filter(slot => !(ownTaskId && slot.item_type === 'task' && String(slot.id) === ownTaskId))
  const overlap = busy.find(slot => rangesOverlap(startAt, endAt, slot.start_at, slot.end_at))
  if (overlap) throw new Error(`That time overlaps ${overlap.title || 'an existing commitment'}. Choose another time.`)

  const startTime = startAt.slice(11, 16)
  const endTime = endAt.slice(11, 16)

  if (item.item_type === 'task') {
    if (!ownTaskId) throw new Error('This plan item is not linked to a task.')
    const task = await taskRepo.getTask(Number(ownTaskId))
    if (!task) throw new Error('The task for this plan item no longer exists.')
    if (['completed', 'cancelled'].includes(task.status)) throw new Error('This task is already finished or cancelled.')
    const conflicts = await previewTaskConflicts({
      title: task.title, due_date: date, start_time: startTime, end_time: endTime,
      priority: task.priority, status: task.status
    }, task.id).catch(() => [])
    if (conflicts.length && !force) {
      const first = conflicts[0]
      throw new Error(`Time conflict: ${first.title || first.conflict_type || 'another scheduled item'}. Adjust the time or confirm the conflict manually in the task editor.`)
    }
    await saveTask({
      ...task,
      due_date: date,
      start_time: startTime,
      end_time: endTime
    }, { id: task.id, saveAnyway: Boolean(force), notify: true })
  } else {
    await createBlock({
      title: item.title,
      description: `Scheduled from Dawn AI Daily Plan (${plan.plan_date}). ${item.rationale || ''}`.trim(),
      start_at: startAt,
      end_at: endAt,
      color: item.item_type === 'habit' ? '#C9EBD9' : item.item_type === 'goal' ? '#DCD2FF' : item.item_type === 'break' ? '#FDE6C4' : '#C9E1FA'
    })
  }
  const updated = await aiRepo.updateDailyPlanItem(itemId, {
    status: 'accepted',
    proposed_start: startAt,
    proposed_end: endAt
  })
  await aiRepo.refreshPlanStatus(plan.id)
  return { item: updated, planId: plan.id }
}

export async function editDailyPlanItem(itemId, patch = {}) {
  const item = await aiRepo.getDailyPlanItem(itemId)
  if (!item) throw new Error('Plan item not found.')
  if (!item.editable) throw new Error('This item is a fixed commitment and cannot be edited.')
  if (['accepted', 'completed'].includes(item.status)) throw new Error('This item was already accepted. Edit the task or time block directly in its module.')
  const plan = await aiRepo.getDailyPlan(item.plan_id)
  const data = {}
  if (patch.title !== undefined) {
    const title = String(patch.title || '').trim()
    if (!title) throw new Error('Title cannot be empty.')
    data.title = title.slice(0, 240)
  }
  if (patch.rationale !== undefined) data.rationale = String(patch.rationale).slice(0, 600)
  if (patch.bucket !== undefined) {
    if (!['must', 'should', 'could', 'optional'].includes(patch.bucket)) throw new Error('Invalid priority bucket.')
    data.bucket = patch.bucket
  }
  if (patch.proposed_start !== undefined || patch.proposed_end !== undefined) {
    const startAt = combineLocal(plan.plan_date, patch.proposed_start ?? item.proposed_start)
    const endAt = combineLocal(plan.plan_date, patch.proposed_end ?? item.proposed_end)
    if (startAt && endAt) validateItemTimes(plan.plan_date, startAt, endAt)
    data.proposed_start = startAt || null
    data.proposed_end = endAt || null
  }
  const updated = await aiRepo.updateDailyPlanItem(itemId, { ...data, status: item.status === 'proposed' ? 'edited' : item.status })
  return updated
}

export async function dismissDailyPlanItem(itemId) {
  const item = await aiRepo.getDailyPlanItem(itemId)
  if (!item) throw new Error('Plan item not found.')
  if (['accepted', 'completed'].includes(item.status)) throw new Error('This item was already accepted. Remove the task or time block in its module instead.')
  const updated = await aiRepo.updateDailyPlanItem(itemId, { status: 'dismissed' })
  return updated
}

export { addDays, timeToMinutes }
