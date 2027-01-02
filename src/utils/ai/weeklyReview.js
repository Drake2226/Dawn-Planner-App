// Weekly Life Review: deterministic snapshot builder, comparison and local
// fallback report. Every number comes from real records passed in by services.
import { addDays, datesInRange, dayOfWeek, diffDays, isValidISO, startOfWeek, todayISO, toISO } from '../dates.js'
import { formatLocalDateTime, parseDateTime } from '../calendar/time.js'
import { isHabitScheduledOn } from '../habitStats.js'
import { hasDiagnosticClaim, normalizedText, textList } from './structured.js'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function dateOf(value) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value)
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return toISO(parsed)
}

function inRange(date, start, end) {
  return Boolean(date) && date >= start && date <= end
}

function txAmount(tx) {
  if (tx?.amount_minor !== null && tx?.amount_minor !== undefined && Number(tx.amount_minor) !== 0) {
    const currency = String(tx.currency || 'PHP').toUpperCase()
    return num(tx.amount_minor) / (['JPY', 'KRW', 'VND'].includes(currency) ? 1 : 100)
  }
  return num(tx?.amount)
}

function percentChange(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10
}

function round1(value) {
  return Math.round(num(value) * 10) / 10
}

// ---------- Tasks ----------

function taskSection(tasks, weekStart, weekEnd, prevStart, prevEnd) {
  const list = Array.isArray(tasks) ? tasks : []
  const completedRows = list.filter(task => {
    if (!task || task.status !== 'completed') return false
    return inRange(dateOf(task.completed_at || task.updated_at), weekStart, weekEnd)
  })
  const createdRows = list.filter(task => inRange(dateOf(task.created_at), weekStart, weekEnd))
  const prevCompleted = list.filter(task => task?.status === 'completed' && inRange(dateOf(task.completed_at || task.updated_at), prevStart, prevEnd)).length
  const prevCreated = list.filter(task => inRange(dateOf(task.created_at), prevStart, prevEnd)).length
  const openDueByEnd = list.filter(task => {
    if (!task || ['completed', 'cancelled'].includes(task.status)) return false
    return task.due_date && task.due_date <= weekEnd
  })
  const completedOnTime = completedRows.filter(task => task.due_date && dateOf(task.completed_at || task.updated_at) <= task.due_date).length
  const completionRate = completedRows.length + openDueByEnd.length > 0
    ? Math.round((completedRows.length / (completedRows.length + openDueByEnd.length)) * 100)
    : null
  const byCategory = {}
  const byPriority = {}
  const byDay = {}
  for (const task of completedRows) {
    const category = task.category || 'Personal'
    byCategory[category] = (byCategory[category] || 0) + 1
    const priority = task.priority || 'medium'
    byPriority[priority] = (byPriority[priority] || 0) + 1
    const day = dateOf(task.completed_at || task.updated_at)
    if (day) byDay[day] = (byDay[day] || 0) + 1
  }
  const busiestDay = Object.entries(byDay).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
  return {
    completed: completedRows.length,
    created: createdRows.length,
    openDueByEnd: openDueByEnd.length,
    completedOnTime,
    completionRate,
    byCategory: Object.entries(byCategory).map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
    byPriority,
    busiestDay: busiestDay ? { date: busiestDay[0], weekday: WEEKDAYS[dayOfWeek(busiestDay[0])], count: busiestDay[1] } : null,
    previous: { completed: prevCompleted, created: prevCreated },
    change: { completed: completedRows.length - prevCompleted, created: createdRows.length - prevCreated }
  }
}

// ---------- Events ----------

function eventSection(events, weekStart, weekEnd, prevStart, prevEnd) {
  const list = Array.isArray(events) ? events : []
  function summarize(start, end) {
    const rows = list.filter(event => {
      const date = String(event?.start_at || '').slice(0, 10)
      return inRange(date, start, end)
    })
    let totalMinutes = 0
    const byDay = {}
    for (const event of rows) {
      const from = parseDateTime(event.start_at)
      const to = parseDateTime(event.end_at)
      const minutes = from && to && to > from ? Math.min(24 * 60, Math.round((to - from) / 60000)) : 0
      totalMinutes += minutes
      const day = String(event.start_at).slice(0, 10)
      byDay[day] = (byDay[day] || 0) + 1
    }
    const busiest = Object.entries(byDay).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
    return {
      count: rows.length,
      totalMinutes,
      busiestDay: busiest ? { date: busiest[0], weekday: WEEKDAYS[dayOfWeek(busiest[0])], count: busiest[1] } : null
    }
  }
  const current = summarize(weekStart, weekEnd)
  const previous = summarize(prevStart, prevEnd)
  return {
    ...current,
    previous: { count: previous.count, totalMinutes: previous.totalMinutes },
    change: { count: current.count - previous.count, totalMinutes: current.totalMinutes - previous.totalMinutes }
  }
}

// ---------- Habits ----------

function habitWeekStats(habit, weekStart, weekEnd, today) {
  const effectiveEnd = weekEnd > today ? today : weekEnd
  const startDate = isValidISO(habit.start_date) ? habit.start_date : ''
  const windowStart = startDate && startDate > weekStart ? startDate : weekStart
  if (windowStart > effectiveEnd) return { scheduled: 0, completed: 0, rate: null, targetMet: null }
  const done = new Set(
    (Array.isArray(habit.logs) ? habit.logs : [])
      .filter(log => Number(log.completed ?? 1) === 1 && log.log_date)
      .map(log => String(log.log_date).slice(0, 10))
  )
  if ((habit.frequency_type || 'daily') === 'weekly') {
    const target = Math.max(1, Number(habit.target_frequency) || 1)
    const elapsedDays = Math.max(1, diffDays(windowStart, effectiveEnd) + 1)
    const expected = Math.max(1, Math.min(target, Math.ceil((target * elapsedDays) / 7)))
    // Count completions inside the window only. Do not cap completed below
    // expected because doing extra is real progress.
    let completed = 0
    for (const date of done) if (inRange(date, windowStart, effectiveEnd)) completed += 1
    return {
      scheduled: expected,
      completed,
      rate: Math.min(100, Math.round((completed / expected) * 100)),
      targetMet: completed >= target
    }
  }
  let scheduled = 0
  let completed = 0
  for (const date of datesInRange(windowStart, effectiveEnd)) {
    if (!isHabitScheduledOn(habit, date)) continue
    scheduled += 1
    if (done.has(date)) completed += 1
  }
  return {
    scheduled,
    completed,
    rate: scheduled > 0 ? Math.round((completed / scheduled) * 100) : null,
    targetMet: null
  }
}

function habitSection(habits, goalsById, weekStart, weekEnd, today, prevStart, prevEnd) {
  const list = (Array.isArray(habits) ? habits : []).filter(habit => habit && !Number(habit.archived))
  const rows = []
  for (const habit of list) {
    const active = !Number(habit.paused)
    const current = habitWeekStats(habit, weekStart, weekEnd, today)
    const previous = habitWeekStats(habit, prevStart, prevEnd, prevEnd)
    const goal = habit.goal_id ? goalsById.get(String(habit.goal_id)) || null : null
    rows.push({
      id: habit.id,
      name: habit.name || 'Habit',
      active,
      frequencyType: habit.frequency_type || 'daily',
      scheduled: active ? current.scheduled : 0,
      completed: current.completed,
      rate: active ? current.rate : null,
      targetMet: current.targetMet,
      currentStreak: Number(habit.stats?.currentStreak) || 0,
      previousRate: previous.rate,
      rateChange: current.rate !== null && previous.rate !== null ? current.rate - previous.rate : null,
      linkedGoalTitle: goal?.title || null
    })
  }
  const measured = rows.filter(row => row.active && row.rate !== null)
  const totalScheduled = measured.reduce((sum, row) => sum + row.scheduled, 0)
  const normalizedCompleted = measured.reduce((sum, row) => sum + Math.min(row.completed, row.scheduled), 0)
  const overallRate = totalScheduled > 0 ? Math.round((normalizedCompleted / totalScheduled) * 100) : null
  const previousMeasured = rows.filter(row => row.previousRate !== null)
  const prevScheduledTotal = previousMeasured.length ? previousMeasured.length : 0
  // Compare average per-habit rates so changing active habit sets are clearer.
  const prevRate = previousMeasured.length
    ? Math.round(previousMeasured.reduce((sum, row) => sum + row.previousRate, 0) / prevScheduledTotal)
    : null
  const ranked = [...measured].sort((a, b) => b.rate - a.rate || b.completed - a.completed || a.name.localeCompare(b.name))
  return {
    activeCount: rows.filter(row => row.active).length,
    trackedCount: rows.length,
    measurableCount: measured.length,
    scheduled: totalScheduled,
    completed: normalizedCompleted,
    completionRate: overallRate,
    previousCompletionRate: prevRate,
    habits: rows,
    strongest: ranked[0] || null,
    weakest: ranked.length > 1 && ranked[ranked.length - 1].rate < 70 ? ranked[ranked.length - 1] : null,
    belowTarget: rows.filter(row => row.active && row.rate !== null && row.rate < 50).slice(0, 4)
  }
}

// ---------- Budget ----------

function budgetSection(transactions, weekStart, weekEnd, prevStart, prevEnd) {
  const list = Array.isArray(transactions) ? transactions : []
  function windowStats(start, end) {
    const rows = list.filter(tx => tx && inRange(String(tx.transaction_date || '').slice(0, 10), start, end))
    const expenses = rows.filter(tx => tx.type === 'expense')
    const incomeRows = rows.filter(tx => tx.type === 'income')
    const expenseTotal = expenses.reduce((sum, tx) => sum + txAmount(tx), 0)
    const incomeTotal = incomeRows.reduce((sum, tx) => sum + txAmount(tx), 0)
    const byCategory = new Map()
    for (const tx of expenses) {
      const category = tx.category || 'Other'
      byCategory.set(category, (byCategory.get(category) || 0) + txAmount(tx))
    }
    return {
      expenses: round1(expenseTotal),
      income: round1(incomeTotal),
      transactionCount: rows.length,
      categories: byCategory
    }
  }
  const current = windowStats(weekStart, weekEnd)
  const previous = windowStats(prevStart, prevEnd)
  const hasData = current.transactionCount > 0 || previous.transactionCount > 0
  const topCategories = [...current.categories.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([category, amount]) => {
      const prevAmount = previous.categories.get(category) || 0
      return {
        category,
        amount: round1(amount),
        previousAmount: round1(prevAmount),
        changePercent: percentChange(amount, prevAmount)
      }
    })
  return {
    hasData,
    expenses: current.expenses,
    income: current.income,
    net: round1(current.income - current.expenses),
    transactionCount: current.transactionCount,
    topCategories,
    previous: { expenses: previous.expenses, income: previous.income, transactionCount: previous.transactionCount },
    change: {
      expenses: round1(current.expenses - previous.expenses),
      expensesPercent: percentChange(current.expenses, previous.expenses)
    },
    note: 'Actual recorded transactions only. Not a forecast.'
  }
}

// ---------- Goals ----------

function goalSection(goals, today) {
  const list = Array.isArray(goals) ? goals : []
  const active = list.filter(goal => goal?.status === 'active')
  const atRisk = []
  let milestonesDone = 0
  let milestonesTotal = 0
  for (const goal of list) {
    for (const milestone of goal.milestones || []) {
      milestonesTotal += 1
      if (Number(milestone.is_done)) milestonesDone += 1
    }
  }
  for (const goal of active) {
    const progress = num(goal.progress)
    const horizon = addDays(today, 14)
    if (goal.target_date && goal.target_date <= horizon && progress < 70) {
      const daysLeft = diffDays(today, goal.target_date)
      atRisk.push({
        id: goal.id,
        title: goal.title,
        progress,
        targetDate: goal.target_date,
        daysLeft,
        note: daysLeft < 0
          ? `Target date passed ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago at ${progress}% progress.`
          : `Target date is in ${daysLeft} day${daysLeft === 1 ? '' : 's'} at ${progress}% progress.`
      })
    }
  }
  return {
    activeCount: active.length,
    completedCount: list.filter(goal => goal?.status === 'completed').length,
    averageProgress: active.length ? Math.round(active.reduce((sum, goal) => sum + num(goal.progress), 0) / active.length) : null,
    milestonesDone,
    milestonesTotal,
    atRisk: atRisk.slice(0, 5),
    activeGoals: active.slice(0, 8).map(goal => ({
      id: goal.id, title: goal.title, progress: num(goal.progress), targetDate: goal.target_date || null
    }))
  }
}

// ---------- Focus ----------

function focusSection(focus) {
  if (!focus) return { hasData: false, sessions: 0, minutes: 0, previousMinutes: 0, changePercent: null }
  const currentSeconds = num(focus.currentSeconds ?? focus.weekSeconds ?? (num(focus.minutes) * 60))
  const previousSeconds = num(focus.previousSeconds ?? focus.previousWeekSeconds ?? (num(focus.previousMinutes) * 60))
  const sessions = num(focus.currentSessions ?? focus.sessions ?? focus.weekSessions)
  return {
    hasData: currentSeconds > 0 || previousSeconds > 0 || sessions > 0,
    sessions,
    minutes: Math.round(currentSeconds / 60),
    previousMinutes: Math.round(previousSeconds / 60),
    changePercent: percentChange(currentSeconds, previousSeconds)
  }
}

// ---------- Journal (pre-filtered and already consent-gated by the service) ----------

function journalSection(journal) {
  if (!journal) {
    return { included: false, reason: 'Journal analysis is off or was not included in this review.' }
  }
  const emotion = Boolean(journal.themesIncluded)
  return {
    included: true,
    entryCount: num(journal.entryCount),
    activeDays: num(journal.activeDays),
    totalWords: num(journal.totalWords),
    averageWords: num(journal.averageWords),
    topTags: (journal.tags || []).slice(0, 5),
    themes: emotion ? (journal.themes || []).slice(0, 5) : null,
    moodSummary: emotion ? journal.moodSummary : null,
    note: 'Only non-excluded entries were analyzed. No journal text is stored in this weekly snapshot.'
  }
}

export function buildWeeklySnapshot({
  weekStart,
  weekEnd,
  today = todayISO(),
  tasks = [],
  events = [],
  habits = [],
  goals = [],
  transactions = [],
  focus = null,
  journal = null,
  settings = {}
} = {}) {
  const start = isValidISO(weekStart) ? weekStart : startOfWeek(today, Number(settings.weekStart ?? 1))
  const end = isValidISO(weekEnd) ? weekEnd : addDays(start, 6)
  const prevStart = addDays(start, -7)
  const prevEnd = addDays(end, -7)
  const goalsById = new Map((goals || []).filter(Boolean).map(goal => [String(goal.id), goal]))
  return {
    generatedAt: new Date().toISOString(),
    weekStart: start,
    weekEnd: end,
    previousWeekStart: prevStart,
    previousWeekEnd: prevEnd,
    today,
    actualsNote: 'All figures are computed from recorded app data for the date ranges shown. Forecasts are labeled separately.',
    tasks: taskSection(tasks, start, end, prevStart, prevEnd),
    events: eventSection(events, start, end, prevStart, prevEnd),
    habits: habitSection(habits, goalsById, start, end, today, prevStart, prevEnd),
    budget: budgetSection(transactions, start, end, prevStart, prevEnd),
    goals: goalSection(goals, today),
    focus: focusSection(focus),
    journal: journalSection(journal),
    settings: {
      weekStart: Number(settings.weekStart ?? 1),
      currency: settings.currency || 'PHP',
      locale: settings.locale || 'en-PH'
    }
  }
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

function moneyLabel(value, snapshot) {
  const { formatCurrency } = { formatCurrency: null }
  // Avoid locale-dependent Intl surprises in unit tests by formatting plainly.
  const currency = snapshot?.settings?.currency || 'PHP'
  const symbols = { PHP: '₱', USD: '$', EUR: '€', GBP: '£', JPY: '¥' }
  const symbol = symbols[String(currency).toUpperCase()] || `${currency} `
  const amount = Number(value) || 0
  return `${symbol}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// Deterministic local report used offline and as a fallback if AI output
// fails validation. It only describes the snapshot's real numbers.
export function buildLocalWeeklyReport(snapshot) {
  if (!snapshot || !snapshot.tasks) {
    throw new Error('A weekly snapshot is required.')
  }
  const { tasks, events, habits, budget, goals, focus, journal } = snapshot
  const highlights = []
  const challenges = []
  const suggestions = []
  const focusNextWeek = []
  const reflectionQuestions = []

  if (tasks.completed > 0) {
    highlights.push(`Completed ${plural(tasks.completed, 'task')} this week${tasks.completedOnTime ? ` (${tasks.completedOnTime} completed on or before the due date)` : ''}.`)
  } else {
    challenges.push('No tasks were marked completed in this week.')
  }
  if (tasks.created > 0) {
    highlights.push(`Captured ${plural(tasks.created, 'new task')}.`)
  }
  if (tasks.openDueByEnd > 0) {
    challenges.push(`${plural(tasks.openDueByEnd, 'task')} due by the end of the week are still open.`)
    suggestions.push({
      title: 'Review carry-over tasks',
      explanation: `${plural(tasks.openDueByEnd, 'task')} due by ${snapshot.weekEnd} remain open. Decide whether to reschedule, split, or drop each one.`,
      module: 'tasks',
      priority: tasks.openDueByEnd >= 5 ? 'high' : 'medium'
    })
  }
  if (tasks.change.completed > 0) {
    highlights.push(`Task completions were up by ${tasks.change.completed} compared with the previous week (${tasks.previous.completed}).`)
  } else if (tasks.change.completed < 0) {
    challenges.push(`Task completions were down by ${Math.abs(tasks.change.completed)} compared with the previous week (${tasks.previous.completed}).`)
  }
  if (events.count > 0) {
    const hours = Math.round((events.totalMinutes / 60) * 10) / 10
    highlights.push(`${plural(events.count, 'calendar event')} (${hours}h) were scheduled this week.`)
    if (events.busiestDay) {
      focusNextWeek.push(`Check that the ${events.busiestDay.weekday} load (${plural(events.busiestDay.count, 'event')}) leaves enough open time.`)
    }
  }
  if (habits.measurableCount > 0) {
    highlights.push(`Habit completion averaged ${habits.completionRate}% across ${plural(habits.measurableCount, 'habit')} with scheduled days.`)
    if (habits.strongest) {
      highlights.push(`"${habits.strongest.name}" was your most consistent habit with data (${habits.strongest.rate}%).`)
    }
    if (habits.weakest) {
      challenges.push(`"${habits.weakest.name}" had the lowest measured completion rate (${habits.weakest.rate}%).`)
      suggestions.push({
        title: `Plan a smaller version of "${habits.weakest.name}"`,
        explanation: `It was completed on ${habits.weakest.completed} of ${habits.weakest.scheduled} scheduled days this week. Consider reducing the target or protecting a specific time for it.`,
        module: 'habits',
        priority: 'medium'
      })
    }
    if (habits.previousCompletionRate !== null && habits.completionRate !== null) {
      const delta = habits.completionRate - habits.previousCompletionRate
      if (delta >= 5) highlights.push(`Habit consistency rose ${delta} percentage points from last week.`)
      if (delta <= -5) challenges.push(`Habit consistency fell ${Math.abs(delta)} percentage points from last week.`)
    }
  } else {
    challenges.push('There are no scheduled habit days with data for this week yet.')
  }
  if (budget.hasData) {
    const spent = moneyLabel(budget.expenses, snapshot)
    const prevSpent = moneyLabel(budget.previous.expenses, snapshot)
    highlights.push(`Recorded spending was ${spent} this week against ${prevSpent} the previous week.`)
    if (budget.change.expensesPercent !== null && budget.change.expensesPercent > 15) {
      challenges.push(`Recorded spending increased ${budget.change.expensesPercent}% versus the previous week.`)
    }
    if (budget.topCategories.length) {
      const top = budget.topCategories[0]
      focusNextWeek.push(`Watch ${top.category}, your largest recorded spending category this week at ${moneyLabel(top.amount, snapshot)}.`)
    }
    if (budget.change.expenses > 0) {
      suggestions.push({
        title: 'Review this week’s spending changes',
        explanation: `Recorded expenses are ${moneyLabel(budget.change.expenses, snapshot)} higher than the previous week. Open the budget breakdown to see which categories moved.`,
        module: 'budget',
        priority: 'medium'
      })
    }
  } else {
    highlights.push('No transactions were recorded in this week or the week before, so no spending comparison is available.')
  }
  if (goals.atRisk.length) {
    challenges.push(`${plural(goals.atRisk.length, 'active goal')} approaching its target date below 70% progress.`)
    for (const goal of goals.atRisk.slice(0, 2)) {
      suggestions.push({
        title: `Check in on "${goal.title}"`,
        explanation: goal.note,
        module: 'goals',
        priority: 'high'
      })
    }
  }
  if (goals.activeCount > 0) {
    highlights.push(`Average active goal progress is ${goals.averageProgress}% across ${plural(goals.activeCount, 'goal')}.`)
  }
  if (focus.hasData && focus.minutes > 0) {
    highlights.push(`Completed ${plural(focus.sessions, 'focus session')} (${plural(focus.minutes, 'minute')}).`)
  }
  if (journal.included) {
    if (journal.entryCount > 0) {
      highlights.push(`Journaling: ${plural(journal.entryCount, 'included entry', 'included entries')} across ${plural(journal.activeDays, 'day')}.`)
      if (journal.topTags?.length) {
        focusNextWeek.push(`Journal tags used this week: ${journal.topTags.slice(0, 3).map(item => `${item.tag} (${item.count})`).join(', ')}.`)
      }
    } else {
      challenges.push('No included journal entries were recorded this week.')
    }
  } else {
    focusNextWeek.push('Journal content was not included in this review because journal analysis is off.')
  }

  if (!focusNextWeek.length) {
    focusNextWeek.push('Choose one priority for next week and reserve a realistic block for it.')
  }
  if (!suggestions.length && habits.completionRate !== null && habits.completionRate >= 80) {
    suggestions.push({
      title: 'Keep the routine that is working',
      explanation: `Habit consistency was ${habits.completionRate}% this week. Protect the time you already set aside rather than adding more commitments.`,
      module: 'habits',
      priority: 'low'
    })
  }
  reflectionQuestions.push('Which completed task or habit this week made the biggest difference, and why?')
  reflectionQuestions.push('What took more time or energy than expected, and what would you change next week?')
  if (journal.included && journal.entryCount > 0) {
    reflectionQuestions.push('Looking only at your included entries, what would future-you want to remember from this week?')
  }
  if (goals.atRisk.length) {
    reflectionQuestions.push(`What is one concrete step that would move "${goals.atRisk[0].title}" forward this week?`)
  }

  const summaryParts = [
    `You completed ${plural(tasks.completed, 'task')}${tasks.openDueByEnd ? ` with ${plural(tasks.openDueByEnd, 'task')} still open` : ''} and averaged ${habits.completionRate === null ? 'no measurable' : `${habits.completionRate}%`} habit completion.`,
    budget.hasData ? `Recorded spending was ${moneyLabel(budget.expenses, snapshot)}.` : 'No spending was recorded for this week.',
    journal.included ? `${plural(journal.entryCount, 'included journal entry', 'included journal entries')} were counted.` : 'Journal content was excluded by your privacy settings.'
  ]

  return {
    source: 'local',
    summary: summaryParts.join(' '),
    highlights: highlights.slice(0, 8),
    challenges: challenges.slice(0, 8),
    suggestions: suggestions.slice(0, 5),
    focusNextWeek: focusNextWeek.slice(0, 5),
    reflectionQuestions: reflectionQuestions.slice(0, 5)
  }
}

export function validateWeeklyReportOutput(output, snapshot = null) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const summary = normalizedText(output.summary, 3000)
  if (!summary) errors.push('summary is required.')
  const highlights = textList(output.highlights, 8, 500)
  const challenges = textList(output.challenges, 8, 500)
  const focusNextWeek = textList(output.focusNextWeek ?? output.focus_next_week, 6, 400)
  const reflectionQuestions = textList(output.reflectionQuestions ?? output.reflection_questions, 6, 400)
  const suggestions = []
  for (const raw of Array.isArray(output.suggestions) ? output.suggestions.slice(0, 6) : []) {
    if (typeof raw === 'string') {
      const title = normalizedText(raw, 240)
      if (title) suggestions.push({ title, explanation: '', module: '', priority: 'medium' })
      continue
    }
    if (!raw || typeof raw !== 'object') continue
    const title = normalizedText(raw.title, 240)
    if (!title) continue
    suggestions.push({
      title,
      explanation: normalizedText(raw.explanation ?? raw.detail, 1200),
      module: ['tasks', 'habits', 'goals', 'budget', 'journal', 'focus', 'events', 'wellness'].includes(raw.module) ? raw.module : '',
      priority: ['low', 'medium', 'high'].includes(raw.priority) ? raw.priority : 'medium'
    })
  }
  const combined = [summary, ...highlights, ...challenges, ...focusNextWeek, ...reflectionQuestions, ...suggestions.map(item => `${item.title} ${item.explanation}`)].join('\n')
  if (hasDiagnosticClaim(combined)) errors.push('Response contains a diagnostic claim, which is not allowed.')
  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : {
      source: 'ai',
      summary,
      highlights,
      challenges,
      suggestions,
      focusNextWeek,
      reflectionQuestions
    }
  }
}

// Client-side guard used by tests: formats a timestamp in local wall-clock.
export function localDateTime(value) {
  const parsed = parseDateTime(value)
  return parsed ? formatLocalDateTime(parsed) : null
}
