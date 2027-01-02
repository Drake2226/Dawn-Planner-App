// Dawn AI assistant + Natural Language Control service. Answers are grounded
// in real module data and fall back to deterministic local answers. Mutating
// commands only create a pending preview; they never write here.
import * as aiRepo from 'src/database/repositories/aiRepository'
import * as habitRepo from 'src/database/repositories/habitRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { addDays, todayISO, toISO } from 'src/utils/dates'
import { buildBudgetFactsForAi } from 'src/utils/ai/budgetAnalytics'
import { answerHabitQuestionLocally, buildHabitFactsForAi } from 'src/utils/ai/habitAnalyzer'
import { parseNaturalLanguageControl, validateAiActionOutput } from 'src/utils/ai/naturalLanguage'
import { AI_PROMPT_VERSION, parseJsonResponse, validateAnswerOutput } from 'src/utils/ai/structured'
import { buildLocalDailyPlan } from 'src/utils/ai/dailyPlanner'
import { buildLocalWeeklyReport } from 'src/utils/ai/weeklyReview'
import { buildDailyContext } from './dailyPlanService'
import { answerBudgetQuestion, loadBudgetData } from './budgetService'
import { loadHabitAnalysis } from './habitService'
import { getEventsForRange } from 'src/services/EventService'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { buildWeekSnapshot, filterSnapshotForAi } from './weeklyService'
import { getJournalLocalSummaryForAssistant } from './journalService'
import { prepareAction } from './actionService'
import { runStructuredAi } from './orchestrator'
import { buildActionMessages, buildAnswerMessages } from './prompts'

export const CONTROL_EXAMPLES = [
  'What should I do today?',
  'How much did I spend on groceries this month?',
  'Which habit is most consistent?',
  'Summarize my week',
  'Open budget page',
  'Remind me to call the dentist tomorrow at 10am',
  'Schedule team sync next Monday at 2pm for 45 minutes',
  'Add habit stretch every day at 7am',
  'Log habit meditate today',
  'Journal: grateful for a calm evening walk',
  'Spent 250 on groceries today'
]

function localResult({ answer, basis, points = [], isEstimate = false, reason = 'local', module }) {
  return {
    answer: String(answer || '').trim(),
    basis,
    isEstimate: Boolean(isEstimate),
    points: points.filter(Boolean).slice(0, 6),
    source: 'local',
    module,
    meta: { usedFallback: true, reason, errors: [] }
  }
}

async function tryAnswerWithAi({ module, question, facts, local, allow, extra = '', feature = null }) {
  if (!allow) {
    return { ...local, meta: { usedFallback: true, reason: local.meta?.reason || 'ai_or_sharing_disabled', errors: [] } }
  }
  const messages = buildAnswerMessages({ question, module, facts, extra })
  const result = await runStructuredAi({
    feature: feature || `answer_${module}`,
    messages,
    maxTokens: 700,
    temperature: 0.2,
    parse: rawText => validateAnswerOutput(parseJsonResponse(rawText)),
    fallback: { answer: local.answer, basis: local.basis, isEstimate: local.isEstimate, points: local.points }
  })
  const usedAi = result.source === 'ai'
  const meta = result.meta || {}
  const value = result.value || {}
  return {
    answer: String(value.answer || local.answer || '').trim(),
    basis: String(value.basis || local.basis || '').trim(),
    isEstimate: Boolean(value.isEstimate),
    points: Array.isArray(value.points) ? value.points : local.points,
    source: usedAi ? 'ai' : 'local',
    module,
    meta: {
      usedFallback: !usedAi,
      reason: usedAi ? null : (meta.reason || meta.fallbackReason || 'local'),
      provider: usedAi ? meta.provider || '' : '',
      model: usedAi ? meta.model || '' : '',
      latencyMs: meta.latencyMs || 0,
      errors: (meta.errors || []).map(error => error.code || 'error').slice(0, 3)
    }
  }
}

function aiDisabledReason(prefs, sharingOff = false) {
  if (!prefs?.ai_enabled) return 'ai_disabled'
  if (sharingOff) return 'sharing_disabled'
  return 'local'
}

async function answerBudget(question, prefs, today, month = undefined) {
  const data = await loadBudgetData(month, today)
  const localAnswer = answerBudgetQuestion(question, data)
  const local = localResult({
    answer: localAnswer.text,
    basis: localAnswer.basis || 'recorded transactions and budgets',
    module: 'budget',
    reason: aiDisabledReason(prefs, prefs.share_finance === false)
  })
  const allow = Boolean(prefs.ai_enabled) && prefs.share_finance !== false
  const facts = allow ? buildBudgetFactsForAi(data) : null
  return tryAnswerWithAi({
    module: 'budget',
    question,
    facts,
    local,
    allow,
    extra: 'Actual figures come from recorded transactions/budgets. The forecast is an estimate: if you mention it, clearly label it as an estimate and set is_estimate to true. If the question asks about a different month or category not present in the context, say the data is not in the provided context.'
  })
}

async function answerHabits(question, prefs, today) {
  const { analysis } = await loadHabitAnalysis({ today })
  const localAnswer = answerHabitQuestionLocally(question, analysis)
  const local = localResult({
    answer: localAnswer.text,
    basis: 'recorded habit completion logs (last 28 days)',
    module: 'habits',
    reason: aiDisabledReason(prefs, prefs.share_habits === false)
  })
  const allow = Boolean(prefs.ai_enabled) && prefs.share_habits !== false
  const facts = allow ? sanitizeGoalKeys(buildHabitFactsForAi(analysis), prefs.share_goals !== false) : null
  return tryAnswerWithAi({ module: 'habits', question, facts, local, allow })
}

function sanitizeGoalKeys(value, keepGoals) {
  if (keepGoals) return value
  const walk = item => {
    if (Array.isArray(item)) return item.map(walk)
    if (item && typeof item === 'object') {
      const out = {}
      for (const [key, child] of Object.entries(item)) {
        if (/goal/i.test(key)) out[key] = null
        else out[key] = walk(child)
      }
      return out
    }
    return item
  }
  return walk(value)
}

async function answerTasks(question, prefs, today, now) {
  const lower = String(question || '').toLowerCase()
  const asksEvents = /\b(event|events|calendar|schedule|meeting|appointment|agenda)\b/.test(lower)
  const start = today
  const end = addDays(today, 7)
  const [todayTasks, overdue, upcoming, events] = await Promise.all([
    taskRepo.listTasksByDate(today).catch(() => []),
    taskRepo.listOverdueTasks(today).catch(() => []),
    taskRepo.listTasksInRange(today, end).catch(() => []),
    getEventsForRange(start, end).catch(() => [])
  ])
  const openToday = (todayTasks || []).filter(task => !['completed', 'cancelled'].includes(task.status))
  const upcomingOpen = (upcoming || []).filter(task => !['completed', 'cancelled'].includes(task.status))
  const parts = []
  const points = []
  if (overdue.length) {
    parts.push(`You have ${overdue.length} overdue ${overdue.length === 1 ? 'task' : 'tasks'}: ${overdue.slice(0, 4).map(task => task.title).join(', ')}${overdue.length > 4 ? ', and more' : ''}.`)
    points.push(...overdue.slice(0, 4).map(task => `Overdue: ${task.title} (due ${task.due_date}).`))
  }
  if (openToday.length) {
    parts.push(`${openToday.length} open ${openToday.length === 1 ? 'task is' : 'tasks are'} due today: ${openToday.slice(0, 5).map(task => task.title).join(', ')}${openToday.length > 5 ? ', and more' : ''}.`)
    points.push(...openToday.slice(0, 4).map(task => `Today: ${task.title}${task.start_time ? ` at ${task.start_time}` : ''} (${task.priority || 'medium'}).`))
  }
  if (!overdue.length && !openToday.length) parts.push('No open tasks are due today and nothing is overdue.')
  if (upcomingOpen.length) parts.push(`${upcomingOpen.length} open ${upcomingOpen.length === 1 ? 'task falls' : 'tasks fall'} within the next 7 days.`)
  if (asksEvents) {
    const todayEvents = events.filter(event => String(event.start_at || '').slice(0, 10) === today)
    if (todayEvents.length) {
      parts.push(`Calendar events today: ${todayEvents.slice(0, 4).map(event => event.title).join(', ')}.`)
      points.push(...todayEvents.slice(0, 4).map(event => `${String(event.start_at).slice(11, 16)}–${String(event.end_at).slice(11, 16)} ${event.title}.`))
    } else {
      parts.push('No calendar events are scheduled today.')
    }
  }
  const local = localResult({
    answer: parts.join(' '),
    basis: 'recorded tasks and calendar events',
    points,
    module: 'tasks',
    reason: aiDisabledReason(prefs, prefs.share_tasks === false || (asksEvents && prefs.share_calendar === false))
  })
  const allow = Boolean(prefs.ai_enabled) && prefs.share_tasks !== false && prefs.share_calendar !== false
  const facts = allow ? {
    today,
    overdue_tasks: overdue.slice(0, 15).map(task => ({ title: task.title, due_date: task.due_date, priority: task.priority, category: task.category })),
    open_tasks_due_today: openToday.slice(0, 20).map(task => ({ title: task.title, start_time: task.start_time || null, priority: task.priority, category: task.category })),
    open_tasks_next_7_days: upcomingOpen.slice(0, 25).map(task => ({ title: task.title, due_date: task.due_date, start_time: task.start_time || null, priority: task.priority })),
    events_next_7_days: events.slice(0, 20).map(event => ({ title: event.title, start_at: event.start_at, end_at: event.end_at, all_day: Boolean(Number(event.all_day)) }))
  } : null
  void now
  return tryAnswerWithAi({ module: 'tasks', question, facts, local, allow })
}

async function answerGoals(question, prefs, today) {
  const goals = await getGoalsWithMilestones({ status: 'active' }).catch(() => [])
  const parts = []
  const points = []
  if (goals.length) {
    parts.push(`You have ${goals.length} active ${goals.length === 1 ? 'goal' : 'goals'}: ${goals.slice(0, 5).map(goal => `${goal.title} (${Number(goal.progress) || 0}%${goal.target_date ? `, target ${goal.target_date}` : ''})`).join('; ')}.`)
    points.push(...goals.slice(0, 5).map(goal => `${goal.title}: ${Number(goal.progress) || 0}%${goal.target_date ? `, target date ${goal.target_date}` : ', no target date'}.`))
    const atRisk = goals.filter(goal => goal.target_date && goal.target_date < today && (Number(goal.progress) || 0) < 100)
    if (atRisk.length) parts.push(`${atRisk.length} ${atRisk.length === 1 ? 'goal is' : 'goals are'} past the target date without reaching 100%.`)
  } else {
    parts.push('You have no active goals right now.')
  }
  const local = localResult({
    answer: parts.join(' '),
    basis: 'active goals and progress values',
    points,
    module: 'goals',
    reason: aiDisabledReason(prefs, prefs.share_goals === false)
  })
  const allow = Boolean(prefs.ai_enabled) && prefs.share_goals !== false
  const facts = allow ? {
    today,
    active_goals: goals.slice(0, 20).map(goal => ({
      title: goal.title, progress: Number(goal.progress) || 0, target_date: goal.target_date || null,
      milestones_done: (goal.milestones || []).filter(item => Number(item.is_done)).length,
      milestones_total: (goal.milestones || []).length
    }))
  } : null
  return tryAnswerWithAi({ module: 'goals', question, facts, local, allow })
}

async function answerDaily(question, prefs, today) {
  const context = await buildDailyContext(today, prefs)
  const plan = buildLocalDailyPlan(context)
  const taskTitle = id => [...(context.tasks || []), ...(context.overdueTasks || [])].find(task => String(task.id) === String(id))?.title || 'Task'
  const top = (plan.priorities || []).slice(0, 4)
  const parts = [plan.summary]
  const points = top.map(item => `${item.bucket === 'must' ? 'Must' : item.bucket === 'should' ? 'Should' : item.bucket === 'could' ? 'Could' : 'Optional'}: ${taskTitle(item.task_id)} — ${item.rationale}`)
  if ((plan.schedule || []).length) {
    points.push(...plan.schedule.slice(0, 4).map(item => `${String(item.start_at).slice(11, 16)}–${String(item.end_at).slice(11, 16)} ${item.title}`))
  }
  const local = localResult({
    answer: `${parts.join(' ')} This is a local deterministic planning suggestion built from your tasks and calendar; nothing is added until you accept items.`,
    basis: 'tasks due today, overdue tasks, events and habits for today',
    points,
    module: 'daily',
    reason: aiDisabledReason(prefs, prefs.share_tasks === false || prefs.share_calendar === false)
  })
  const allow = Boolean(prefs.ai_enabled) && prefs.share_tasks !== false && prefs.share_calendar !== false
  const facts = allow ? {
    date: today,
    summary: plan.summary,
    priorities: top.map(item => ({ title: taskTitle(item.task_id), bucket: item.bucket, rationale: item.rationale })),
    schedule: (plan.schedule || []).slice(0, 10).map(item => ({ title: item.title, start_at: String(item.start_at).slice(11, 16), end_at: String(item.end_at).slice(11, 16), item_type: item.item_type })),
    counts: { tasksConsidered: (context.tasks || []).length + (context.overdueTasks || []).length, events: (context.events || []).length, habitsDue: (context.habits || []).filter(habit => habit.dueToday).length },
    note: 'This is a local deterministic draft plan. Nothing is written until the user accepts a plan item on the Daily Planning page.'
  } : null
  return tryAnswerWithAi({
    module: 'daily_planning',
    question,
    facts,
    local,
    allow,
    extra: 'Tell the user what the local plan proposes and that they can review and accept items on the Daily Planning page. Do not claim anything has been scheduled.'
  })
}

async function answerWeekly(question, prefs, today) {
  const { snapshot } = await buildWeekSnapshot({ today })
  const report = buildLocalWeeklyReport(snapshot)
  const local = localResult({
    answer: report.summary,
    basis: `recorded app data for ${snapshot.weekStart} to ${snapshot.weekEnd}`,
    points: report.highlights.slice(0, 4),
    module: 'weekly',
    reason: aiDisabledReason(prefs, false)
  })
  const filtered = filterSnapshotForAi(snapshot, prefs)
  const majorOmitted = ['tasks', 'events', 'habits', 'goals', 'budget'].every(key => filtered.omitted.includes(key))
  const allow = Boolean(prefs.ai_enabled) && !majorOmitted
  const facts = allow ? filtered.snapshot : null
  return tryAnswerWithAi({
    module: 'weekly_review',
    question,
    facts,
    local,
    allow,
    extra: 'Use only the snapshot numbers for the week shown. Mention omitted modules only as not shared.'
  })
}

async function answerJournal(question, prefs, today) {
  const result = await getJournalLocalSummaryForAssistant({ today })
  return {
    ...localResult({
      answer: result.answer,
      basis: result.enabled ? 'your non-excluded journal entries (local deterministic analysis)' : 'journal privacy settings',
      module: 'journal',
      reason: 'local_only'
    }),
    journalEnabled: Boolean(result.enabled)
  }
}

async function answerGeneral(question, prefs, today) {
  const [todayTasks, overdue, habits, goals, budgetRows] = await Promise.all([
    taskRepo.listTasksByDate(today).catch(() => []),
    taskRepo.listOverdueTasks(today).catch(() => []),
    loadHabitAnalysis({ today }).then(result => result.analysis).catch(() => null),
    getGoalsWithMilestones({ status: 'active' }).catch(() => []),
    financeRepo.getTransactionsInRange(`${today.slice(0, 7)}-01`, today, 'expense').catch(() => [])
  ])
  const openToday = (todayTasks || []).filter(task => !['completed', 'cancelled'].includes(task.status))
  const dueHabits = (habits?.habits || []).filter(habit => habit.dueToday && !habit.completedToday)
  const spent = (budgetRows || []).reduce((sum, tx) => {
    const minor = Number(tx.amount_minor)
    if (Number.isFinite(minor) && minor !== 0) return sum + minor / (['JPY', 'KRW', 'VND'].includes(String(tx.currency || '').toUpperCase()) ? 1 : 100)
    return sum + (Number(tx.amount) || 0)
  }, 0)
  const parts = [
    `Today (${today}): ${openToday.length} open ${openToday.length === 1 ? 'task' : 'tasks'} due, ${overdue.length} overdue, ${dueHabits.length} habit${dueHabits.length === 1 ? '' : 's'} still to log.`,
    `You have ${goals.length} active goal${goals.length === 1 ? '' : 's'}.`
  ]
  if (budgetRows.length) parts.push(`Recorded expenses this month so far: ${spent.toFixed(2)} across ${budgetRows.length} transactions.`)
  else parts.push('No expenses have been recorded this month yet.')
  const journal = await getJournalLocalSummaryForAssistant({ today })
  parts.push(journal.enabled ? 'Journal analysis is on for your non-excluded entries.' : 'Journal analysis is off, so journal content is excluded.')
  const local = localResult({
    answer: parts.join(' '),
    basis: 'recorded tasks, habits, goals, expenses and privacy settings',
    module: 'general',
    reason: aiDisabledReason(prefs, ['share_tasks', 'share_habits', 'share_goals', 'share_finance'].some(key => prefs[key] === false))
  })
  const allow = Boolean(prefs.ai_enabled) && ['share_tasks', 'share_habits', 'share_goals', 'share_finance'].every(key => prefs[key] !== false)
  const facts = allow ? {
    today,
    open_tasks_due_today: openToday.slice(0, 15).map(task => task.title),
    overdue_tasks: overdue.slice(0, 10).map(task => ({ title: task.title, due_date: task.due_date })),
    habits: {
      due_today_not_logged: dueHabits.slice(0, 10).map(habit => habit.name),
      most_consistent: habits?.mostConsistent ? { name: habits.mostConsistent.name, rate: habits.mostConsistent.last28.rate } : null
    },
    active_goals: goals.slice(0, 8).map(goal => ({ title: goal.title, progress: Number(goal.progress) || 0, target_date: goal.target_date || null })),
    month_expense_actual: { total: Math.round(spent * 100) / 100, transaction_count: budgetRows.length },
    journal_analysis_enabled: Boolean(journal.enabled)
  } : null
  return tryAnswerWithAi({
    module: 'general',
    question,
    facts,
    local,
    allow,
    extra: 'Give a brief, kind overview based only on the supplied facts. Do not mention journal content at all.'
  })
}

// Read-only question handling with local deterministic fallback.
export async function answerQuestion(question, { module = 'general', prefs = null, today = todayISO(), now = new Date(), month = undefined } = {}) {
  const preferences = prefs || await aiRepo.ensurePreferences()
  const text = String(question || '').trim()
  if (!text) throw new Error('Ask a question first.')
  let result
  switch (module) {
    case 'budget': result = await answerBudget(text, preferences, today, month); break
    case 'habits': result = await answerHabits(text, preferences, today); break
    case 'tasks': result = await answerTasks(text, preferences, today, now); break
    case 'goals': result = await answerGoals(text, preferences, today); break
    case 'daily': result = await answerDaily(text, preferences, today); break
    case 'weekly': result = await answerWeekly(text, preferences, today); break
    case 'journal': result = await answerJournal(text, preferences, today); break
    default: result = await answerGeneral(text, preferences, today); break
  }
  return result
}

async function controlContext() {
  const [habits, categories] = await Promise.all([
    habitRepo.listHabits({ includeArchived: false }).catch(() => []),
    listCategories('task').catch(() => [])
  ])
  return {
    habits: (habits || []).map(habit => ({ id: habit.id, name: habit.name, paused: Boolean(Number(habit.paused)) })),
    taskCategories: (categories || []).map(category => ({ name: category.name }))
  }
}

async function maybeAiAction(text, context, prefs, nowDate) {
  if (!prefs?.ai_enabled) return null
  const localNow = `${toISO(nowDate)}T${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`
  const messages = buildActionMessages({ text, context, now: localNow })
  const result = await runStructuredAi({
    feature: 'control_action',
    messages,
    maxTokens: 700,
    temperature: 0.1,
    parse: rawText => {
      const parsed = parseJsonResponse(rawText)
      if (parsed && parsed.action_type === 'none') {
        return { ok: false, value: null, errors: [String(parsed.clarification || 'The request needs clarification.').slice(0, 300)] }
      }
      return validateAiActionOutput(parsed, { context, now: nowDate })
    },
    fallback: null
  })
  if (result.source !== 'ai' || !result.value) return null
  return result.value
}

async function persistExchange({ conversationId, text, response, prefs, feature = 'assistant' }) {
  if (!prefs?.save_conversations) return { conversationId: conversationId ?? null, persisted: false }
  let id = conversationId ? Number(conversationId) : null
  if (id) {
    const existing = await aiRepo.getConversation(id).catch(() => null)
    if (!existing) id = null
  }
  if (!id) {
    const title = String(text || 'New conversation').replace(/\s+/g, ' ').trim().slice(0, 60) || 'New conversation'
    const created = await aiRepo.createConversation({ feature, title, context: { lastModule: response.module || null } })
    id = created.id
  }
  await aiRepo.addMessage({ conversationId: id, role: 'user', content: String(text || '').slice(0, 2000) })
  const assistantContent = response.kind === 'action'
    ? (response.preview?.text || response.message || 'Preview ready')
    : response.kind === 'answer'
      ? [response.answer, response.source === 'ai' ? `\n\nSource: AI (${response.meta?.provider || response.meta?.model || 'gateway'})` : '\n\nSource: Local deterministic analysis'].join('')
      : (response.message || '')
  const structured = response.kind === 'answer'
    ? { kind: 'answer', module: response.module, source: response.source, basis: response.basis, isEstimate: response.isEstimate, points: response.points || [], meta: response.meta || {} }
    : response.kind === 'action'
      ? { kind: 'action', action_id: response.action?.id ?? null, action_type: response.action?.action_type || null, requires_confirmation: true, preview: response.preview || null }
      : { kind: response.kind || 'info', message: response.message || '', path: response.path || null }
  await aiRepo.addMessage({
    conversationId: id,
    role: 'assistant',
    content: assistantContent.slice(0, 6000),
    structured,
    providerName: response.kind === 'answer' && response.source === 'ai' ? response.meta?.provider || '' : '',
    model: response.kind === 'answer' && response.source === 'ai' ? response.meta?.model || '' : ''
  })
  await aiRepo.touchConversation(id).catch(() => {})
  return { conversationId: id, persisted: true }
}

// Single entry point for Natural Language Control + read-only questions.
// Returns a structured response for the UI to render.
export async function handleControlText(text, { conversationId = null, now = new Date() } = {}) {
  const input = String(text || '').trim()
  const prefs = await aiRepo.ensurePreferences()
  const nowDate = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const today = toISO(nowDate)
  const context = await controlContext()
  const parsed = parseNaturalLanguageControl(input, { context, now: nowDate })
  let response

  if (parsed.kind === 'action') {
    const prepared = await prepareAction({
      actionType: parsed.action_type,
      label: parsed.label,
      payload: parsed.payload,
      confidence: parsed.confidence,
      conversationId: conversationId ? Number(conversationId) : null
    })
    response = {
      kind: 'action',
      intent: parsed.action_type,
      requires_confirmation: true,
      message: prepared.preview.text,
      action: prepared.action,
      preview: prepared.preview
    }
  } else if (parsed.kind === 'query') {
    const answer = await answerQuestion(parsed.question || input, { module: parsed.module || 'general', prefs, today, now: nowDate })
    response = { kind: 'answer', intent: 'query', requires_confirmation: false, ...answer }
  } else if (parsed.kind === 'navigate') {
    response = { kind: 'navigate', intent: 'navigate', path: parsed.path, label: parsed.label, requires_confirmation: false, message: parsed.message }
  } else if (parsed.kind === 'clarify') {
    // Complex commands can optionally be interpreted by the AI action builder,
    // but its output is validated and still only becomes a pending preview.
    let aiAction = null
    try {
      aiAction = await maybeAiAction(input, context, prefs, nowDate)
    } catch {
      aiAction = null
    }
    if (aiAction) {
      try {
        const prepared = await prepareAction({
          actionType: aiAction.action_type,
          label: aiAction.label,
          payload: aiAction.payload,
          confidence: aiAction.confidence,
          conversationId: conversationId ? Number(conversationId) : null
        })
        response = {
          kind: 'action',
          intent: aiAction.action_type,
          requires_confirmation: true,
          message: prepared.preview.text,
          action: prepared.action,
          preview: prepared.preview,
          interpretedBy: 'ai'
        }
      } catch (error) {
        response = { kind: 'clarify', requires_confirmation: false, message: String(error?.message || parsed.message || 'Please add more detail so I can prepare a preview.') }
      }
    } else {
      response = { kind: 'clarify', requires_confirmation: false, message: parsed.message || 'Please add more detail so I can prepare a preview.' }
    }
  } else {
    response = {
      kind: parsed.kind || 'info',
      requires_confirmation: false,
      message: parsed.message || 'Type a question or command.',
      path: parsed.path || null,
      label: parsed.label || null
    }
  }

  const saved = await persistExchange({ conversationId, text: input, response, prefs, feature: 'assistant' }).catch(() => ({ conversationId: conversationId ?? null, persisted: false }))
  if (saved.conversationId) response.conversationId = saved.conversationId
  response.saved = saved.persisted
  return response
}

// Re-reads an action after confirm/cancel so the chat UI can show its final state.
export async function getActionsReferencedByConversations(limit = 50) {
  return aiRepo.listActions({ limit })
}

export async function listConversations(limit = 30) {
  return aiRepo.listConversations({ limit })
}

export async function getConversationMessages(conversationId) {
  const conversation = await aiRepo.getConversation(conversationId)
  if (!conversation) return { conversation: null, messages: [] }
  const messages = await aiRepo.listMessages(conversationId)
  return { conversation, messages }
}

export async function deleteConversation(conversationId) {
  return aiRepo.deleteConversation(conversationId)
}

export async function clearConversations() {
  return aiRepo.clearConversations()
}

export { AI_PROMPT_VERSION }
