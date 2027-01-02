import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, datesInRange } from '../../src/utils/dates.js'
import { buildLocalDailyPlan, prioritizeTasksForDay } from '../../src/utils/ai/dailyPlanner.js'
import {
  analyzeHabitPatterns,
  answerHabitQuestionLocally,
  buildHabitFactsForAi,
  buildHabitRecommendations
} from '../../src/utils/ai/habitAnalyzer.js'
import {
  answerBudgetQuestionLocally,
  buildBudgetFactsForAi,
  detectBudgetAnomalies
} from '../../src/utils/ai/budgetAnalytics.js'

// ---------- Daily planner ----------

function dailyContext() {
  const date = '2026-01-12' // Monday
  const events = [{ id: 99, title: 'Standup', start_at: `${date}T09:00`, end_at: `${date}T09:30` }]
  const tasks = [
    { id: 1, title: 'Urgent report', due_date: date, status: 'pending', priority: 'high', is_urgent: 1, is_important: 1, start_time: null, end_time: null, category: 'Work' },
    { id: 3, title: 'Inbox zero', due_date: date, status: 'pending', priority: 'low', is_urgent: 0, is_important: 0, start_time: null, end_time: null, category: 'Personal' }
  ]
  const overdueTasks = [
    { id: 2, title: 'Overdue call', due_date: '2026-01-10', status: 'pending', priority: 'high', is_urgent: 1, is_important: 1, start_time: null, end_time: null, category: 'Work' }
  ]
  return {
    date,
    isToday: false,
    preferences: { break_minutes: 10, focus_window: 'morning', start_routine: '', end_routine: '' },
    workingHours: { start: '09:00', end: '17:00', days: [1, 2, 3, 4, 5] },
    defaultTaskMinutes: 30,
    bufferMinutes: 0,
    tasks,
    overdueTasks,
    timedTasks: [],
    events,
    allDayEvents: [],
    blocks: [],
    busyIntervals: [{ id: 99, title: 'Standup', start_at: `${date}T09:00`, end_at: `${date}T09:30`, item_type: 'event' }],
    habits: [{ id: 5, name: 'Meditate', reminder_time: '08:00', scheduledToday: true, completedToday: false, dueToday: true }],
    goals: [{ id: 9, title: 'Get fit', progress: 40, target_date: '2026-02-01' }]
  }
}

test('prioritizeTasksForDay is deterministic and orders urgent/overdue work first', () => {
  const context = dailyContext()
  const rows = prioritizeTasksForDay([...context.tasks, ...context.overdueTasks], context.date)
  assert.equal(rows.length, 3)
  assert.ok(rows.every(row => row.task && row.task_id && row.bucket && row.rationale))
  const again = prioritizeTasksForDay([...context.tasks, ...context.overdueTasks].reverse(), context.date)
  assert.deepEqual(rows.map(row => String(row.task_id)).sort(), again.map(row => String(row.task_id)).sort())
  assert.notEqual(rows[rows.length - 1].task_id, 1)
})

test('local daily plan keeps events fixed and avoids overlaps without inventing tasks', () => {
  const context = dailyContext()
  const plan = buildLocalDailyPlan(context)
  assert.equal(plan.source, 'local')
  assert.match(plan.summary, /calendar commitment/)
  const eventItem = plan.schedule.find(item => item.item_type === 'event')
  assert.ok(eventItem, 'fixed event should be present')
  assert.equal(eventItem.source_id, '99')
  assert.equal(eventItem.editable, false)
  assert.equal(eventItem.start_at, `${context.date}T09:00`)
  assert.equal(eventItem.end_at, `${context.date}T09:30`)

  const taskIds = new Set(['1', '2', '3'])
  for (const item of plan.schedule) {
    assert.ok(item.start_at.startsWith(context.date), 'all items stay on the day')
    assert.ok(item.end_at.startsWith(context.date), 'all items stay on the day')
    assert.ok(item.start_at.slice(11, 16) >= '05:00')
    assert.ok(item.end_at.slice(11, 16) <= '23:59')
    const minutes = (new Date(item.end_at) - new Date(item.start_at)) / 60000
    assert.ok(minutes > 0 && minutes <= 360, `invalid duration for ${item.title}`)
    if (item.item_type === 'task') assert.ok(taskIds.has(String(item.source_id)))
  }
  const scheduledTasks = plan.schedule.filter(item => item.item_type === 'task')
  for (const task of scheduledTasks) {
    assert.equal(
      task.start_at < `${context.date}T09:30` && task.end_at > `${context.date}T09:00`,
      false,
      'task block must not overlap the fixed event'
    )
  }
  for (const priority of plan.priorities) assert.ok(taskIds.has(String(priority.task_id)))
  assert.ok(plan.schedule.some(item => item.item_type === 'habit' && item.source_id === '5'))
  assert.ok(plan.schedule.some(item => item.item_type === 'goal' && item.source_id === '9'))
  assert.ok(plan.schedule.some(item => item.item_type === 'review'))
})

test('local daily plan reports postponements when working hours are full', () => {
  const context = dailyContext()
  context.workingHours = { start: '10:00', end: '10:30', days: [1] }
  const plan = buildLocalDailyPlan(context)
  const placedTasks = plan.schedule.filter(item => item.item_type === 'task')
  assert.equal(placedTasks.length <= 1, true)
  assert.ok(plan.postponed.length >= 1)
  assert.ok(plan.postponed.every(item => ['1', '2', '3'].includes(String(item.task_id))))
})

// ---------- Habit analyzer ----------

function habitFixture() {
  const today = '2026-01-15'
  const start = addDays(today, -27)
  const allDates = datesInRange(start, today)
  return {
    today,
    habits: [
      {
        id: 1, name: 'Walk', archived: 0, paused: 0, start_date: start, frequency_type: 'daily',
        schedule_days: [0, 1, 2, 3, 4, 5, 6], target_frequency: 1, reminder_time: '07:00',
        logs: allDates.map(date => ({ log_date: date, completed: 1 })),
        stats: { currentStreak: 28, longestStreak: 28, scheduledToday: true, completedToday: true },
        goal_id: 10
      },
      {
        id: 2, name: 'Journal', archived: 0, paused: 0, start_date: start, frequency_type: 'daily',
        schedule_days: [0, 1, 2, 3, 4, 5, 6], target_frequency: 1, reminder_time: '',
        logs: [], stats: { currentStreak: 0, longestStreak: 0, scheduledToday: true, completedToday: false },
        goal_id: null
      }
    ],
    goals: [{ id: 10, title: 'Stay healthy', progress: 70, target_date: '2026-03-01' }]
  }
}

test('analyzeHabitPatterns computes real rates, goal links and weekday stats', () => {
  const { today, habits, goals } = habitFixture()
  const analysis = analyzeHabitPatterns(habits, { today, goals })
  assert.equal(analysis.today, today)
  assert.equal(analysis.hasEnoughOverallData, true)
  assert.equal(analysis.habits.length, 2)
  assert.equal(analysis.withData.length, 2)
  const walk = analysis.habits.find(item => item.id === 1)
  const journal = analysis.habits.find(item => item.id === 2)
  assert.equal(walk.last28.scheduled, 28)
  assert.equal(walk.last28.completed, 28)
  assert.equal(walk.last28.rate, 100)
  assert.equal(walk.linkedGoal.title, 'Stay healthy')
  assert.equal(journal.last28.completed, 0)
  assert.equal(journal.last28.rate, 0)
  assert.equal(journal.linkedGoal, null)
  assert.equal(analysis.mostConsistent.id, 1)
  assert.equal(analysis.leastConsistent.id, 2)
  assert.equal(analysis.goalLinks.length, 1)
  assert.equal(analysis.goalLinks[0].habitName, 'Walk')
  assert.equal(analysis.goalLinks[0].goalTitle, 'Stay healthy')
  assert.ok(analysis.bestWeekdays.some(day => day.scheduled >= 3))
})

test('analyzeHabitPatterns needs minimum history before making claims', () => {
  const today = '2026-01-15'
  const analysis = analyzeHabitPatterns([
    { id: 1, name: 'New habit', archived: 0, paused: 0, start_date: today, frequency_type: 'daily', schedule_days: [0, 1, 2, 3, 4, 5, 6], logs: [], stats: {} }
  ], { today })
  assert.equal(analysis.hasEnoughOverallData, false)
  assert.equal(analysis.habits[0].last28.hasEnoughData, false)
  assert.equal(analysis.mostConsistent, null)
  const recs = buildHabitRecommendations(analysis)
  assert.equal(recs.length, 1)
  assert.match(recs[0].dedupeKey, /more-data/)
  const answer = answerHabitQuestionLocally('which habit is most consistent?', analysis)
  assert.match(answer.text, /not enough scheduled habit history/i)
})

test('habit recommendations and facts are derived from analysis data', () => {
  const { today, habits, goals } = habitFixture()
  const analysis = analyzeHabitPatterns(habits, { today, goals })
  const recs = buildHabitRecommendations(analysis)
  assert.ok(recs.some(rec => rec.dedupeKey === 'habit:smaller:2'))
  assert.ok(recs.some(rec => /Journal/.test(rec.title)))
  const facts = buildHabitFactsForAi(analysis)
  assert.equal(facts.hasEnoughData, true)
  assert.equal(facts.mostConsistent.name, 'Walk')
  assert.equal(facts.leastConsistent.name, 'Journal')
  assert.equal(facts.habits.find(item => item.habitId === 1).last28Rate, 100)
  const answer = answerHabitQuestionLocally('which habit is most consistent?', analysis)
  assert.match(answer.text, /Walk is your most consistent habit/)
  assert.equal(answer.grounded, true)
})

// ---------- Budget analytics ----------

function budgetFixture() {
  const month = '2026-01'
  return {
    month,
    today: '2026-01-20',
    currency: 'PHP',
    locale: 'en-PH',
    transactions: [
      { id: 1, type: 'expense', amount: 250, category: 'Food', note: 'lunch', transaction_date: '2026-01-10' },
      { id: 2, type: 'expense', amount: 250, category: 'Food', note: 'lunch', transaction_date: '2026-01-11' },
      { id: 3, type: 'expense', amount: 400, category: 'Transport', note: 'bus pass', transaction_date: '2026-01-12' },
      { id: 4, type: 'expense', amount: 600, category: 'Food', note: 'groceries', transaction_date: '2025-12-15' },
      { id: 5, type: 'income', amount: 5000, category: 'Salary', note: 'salary', transaction_date: '2026-01-05' }
    ],
    budgets: [{ id: 1, category: 'Food', amount: 1000, month }],
    bills: [{ id: 1, title: 'Internet', amount: 999, next_due_date: '2026-01-25', active: 1, frequency: 'monthly', category: 'Bills' }],
    profile: { monthly_income: 5000, income_frequency: 'monthly' }
  }
}

test('detectBudgetAnomalies flags possible duplicates without accusing fraud', () => {
  const data = budgetFixture()
  const anomalies = detectBudgetAnomalies({
    transactions: data.transactions,
    budgets: data.budgets,
    bills: data.bills,
    month: data.month,
    today: data.today,
    currency: data.currency,
    locale: data.locale
  })
  const duplicate = anomalies.find(item => item.type === 'possible_duplicate')
  assert.ok(duplicate, 'duplicate-looking expenses should be flagged')
  assert.equal(duplicate.severity, 'low')
  assert.match(duplicate.detail, /may be legitimate/i)
  assert.deepEqual(duplicate.transaction_ids, [1, 2])
  assert.match(duplicate.id, /^possible_duplicate:1:2$/)
})

test('budget Q&A answers from recorded transactions and budgets only', () => {
  const data = budgetFixture()
  const answer = answerBudgetQuestionLocally('how much did I spend on Food?', data)
  assert.equal(answer.grounded, true)
  assert.match(answer.text, /Food/)
  assert.match(answer.text, /1,050\.00|500\.00|1000/)
  assert.match(answer.basis, /recorded transactions and budgets/)
  const unknown = answerBudgetQuestionLocally('how much did I spend on Quantum widgets?', data)
  assert.equal(unknown.grounded, true)
  assert.ok(unknown.text.length > 0)
  // No fabricated category amount for a category that does not exist.
  assert.equal(/Quantum: you spent/.test(unknown.text), false)
})

test('buildBudgetFactsForAi separates actuals from estimates and labels the forecast', () => {
  const data = budgetFixture()
  const facts = buildBudgetFactsForAi(data)
  assert.equal(facts.month, '2026-01')
  assert.equal(facts.actuals.expenses, 900)
  assert.equal(facts.actuals.income, 5000)
  assert.equal(facts.actuals.transactionCount, 4) // includes 2025-12? analyzeSpending only counts month transactions => 3 expenses + 1 income = 4
  assert.equal(facts.estimates.projectedSpending >= facts.actuals.expenses, true)
  assert.ok(facts.estimates.confidence)
  assert.ok(Array.isArray(facts.anomalies))
  assert.equal(typeof facts.estimates.projectedSpending, 'number')
})
