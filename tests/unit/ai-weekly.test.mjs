import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildLocalWeeklyReport,
  buildWeeklySnapshot,
  validateWeeklyReportOutput
} from '../../src/utils/ai/weeklyReview.js'

const weekStart = '2026-01-05'
const weekEnd = '2026-01-11'
const today = '2026-01-11'

function fixtures() {
  return {
    weekStart,
    weekEnd,
    today,
    tasks: [
      { id: 1, title: 'A', status: 'completed', due_date: '2026-01-06', completed_at: '2026-01-06T10:00:00.000Z', created_at: '2026-01-05T08:00:00.000Z', priority: 'high', category: 'Work' },
      { id: 2, title: 'B', status: 'completed', due_date: '2026-01-07', completed_at: '2026-01-08T10:00:00.000Z', created_at: '2026-01-05T09:00:00.000Z', priority: 'medium', category: 'Personal' },
      { id: 3, title: 'C', status: 'pending', due_date: '2026-01-09', created_at: '2026-01-07T09:00:00.000Z', priority: 'high', category: 'Work' },
      { id: 4, title: 'Prev', status: 'completed', due_date: '2026-01-02', completed_at: '2026-01-02T10:00:00.000Z', created_at: '2025-12-30T09:00:00.000Z', priority: 'low', category: 'Work' }
    ],
    events: [
      { id: 1, title: 'Meeting', start_at: '2026-01-06T09:00', end_at: '2026-01-06T10:30' },
      { id: 2, title: 'Call', start_at: '2026-01-06T14:00', end_at: '2026-01-06T14:30' },
      { id: 3, title: 'Prev meeting', start_at: '2026-01-02T09:00', end_at: '2026-01-02T10:00' }
    ],
    habits: [
      {
        id: 10, name: 'Walk', archived: 0, paused: 0, start_date: '2025-12-01',
        frequency_type: 'daily', schedule_days: [0, 1, 2, 3, 4, 5, 6],
        logs: [
          { log_date: '2026-01-05', completed: 1 }, { log_date: '2026-01-06', completed: 1 },
          { log_date: '2026-01-07', completed: 1 }, { log_date: '2026-01-08', completed: 1 },
          { log_date: '2026-01-09', completed: 1 }, { log_date: '2026-01-10', completed: 0 },
          { log_date: '2026-01-11', completed: 0 },
          { log_date: '2026-01-01', completed: 1 }, { log_date: '2026-01-02', completed: 1 }
        ],
        stats: { currentStreak: 5 }, goal_id: 2
      }
    ],
    goals: [
      { id: 1, title: 'Launch project', status: 'active', progress: 40, target_date: '2026-01-20', milestones: [{ is_done: 1 }, { is_done: 0 }] },
      { id: 2, title: 'Stay healthy', status: 'active', progress: 80, target_date: '2026-03-01', milestones: [] },
      { id: 3, title: 'Old goal', status: 'completed', progress: 100, target_date: null, milestones: [{ is_done: 1 }] }
    ],
    transactions: [
      { id: 1, type: 'expense', amount: 300, category: 'Food', transaction_date: '2026-01-06' },
      { id: 2, type: 'expense', amount: 200, category: 'Transport', transaction_date: '2026-01-07' },
      { id: 3, type: 'income', amount: 5000, category: 'Salary', transaction_date: '2026-01-05' },
      { id: 4, type: 'expense', amount: 250, category: 'Food', transaction_date: '2026-01-02' }
    ],
    focus: { currentSeconds: 5400, currentSessions: 3, previousSeconds: 3600 },
    journal: {
      entryCount: 2, activeDays: 2, totalWords: 120, averageWords: 60,
      tags: [{ tag: 'work', count: 2 }], themes: [{ id: 'work_study', label: 'Work & study', entryCount: 2, share: 100 }],
      moodSummary: { recordedDays: 2, scoredDays: 2, hasEnoughData: false, averageScore: null, minSample: 5, mostFrequent: { mood: 'happy', days: 2 }, counts: { happy: 2 } },
      themesIncluded: true
    },
    settings: { weekStart: 1, currency: 'PHP', locale: 'en-PH' }
  }
}

test('buildWeeklySnapshot computes real counts and comparisons from passed records', () => {
  const snapshot = buildWeeklySnapshot(fixtures())
  assert.equal(snapshot.weekStart, weekStart)
  assert.equal(snapshot.weekEnd, weekEnd)
  assert.equal(snapshot.previousWeekStart, '2025-12-29')
  assert.equal(snapshot.previousWeekEnd, '2026-01-04')

  assert.equal(snapshot.tasks.completed, 2)
  assert.equal(snapshot.tasks.created, 3)
  assert.equal(snapshot.tasks.openDueByEnd, 1)
  assert.equal(snapshot.tasks.completedOnTime, 1)
  assert.equal(snapshot.tasks.previous.completed, 1)
  assert.equal(snapshot.tasks.change.completed, 1)
  assert.equal(snapshot.tasks.byCategory.find(item => item.category === 'Work').count, 1)

  assert.equal(snapshot.events.count, 2)
  assert.equal(snapshot.events.totalMinutes, 120)
  assert.equal(snapshot.events.previous.count, 1)

  assert.equal(snapshot.habits.measurableCount, 1)
  assert.equal(snapshot.habits.scheduled, 7)
  assert.equal(snapshot.habits.completed, 5)
  assert.equal(snapshot.habits.completionRate, 71)
  assert.equal(snapshot.habits.habits[0].linkedGoalTitle, 'Stay healthy')
  assert.equal(snapshot.habits.strongest.name, 'Walk')

  assert.equal(snapshot.budget.hasData, true)
  assert.equal(snapshot.budget.expenses, 500)
  assert.equal(snapshot.budget.income, 5000)
  assert.equal(snapshot.budget.net, 4500)
  assert.equal(snapshot.budget.previous.expenses, 250)
  assert.equal(snapshot.budget.change.expenses, 250)
  assert.equal(snapshot.budget.change.expensesPercent, 100)
  assert.equal(snapshot.budget.topCategories[0].category, 'Food')

  assert.equal(snapshot.goals.activeCount, 2)
  assert.equal(snapshot.goals.averageProgress, 60)
  assert.equal(snapshot.goals.milestonesDone, 2)
  assert.equal(snapshot.goals.milestonesTotal, 3)
  assert.equal(snapshot.goals.atRisk.length, 1)
  assert.equal(snapshot.goals.atRisk[0].title, 'Launch project')

  assert.equal(snapshot.focus.hasData, true)
  assert.equal(snapshot.focus.minutes, 90)
  assert.equal(snapshot.focus.previousMinutes, 60)
  assert.equal(snapshot.focus.changePercent, 50)
  assert.equal(snapshot.focus.sessions, 3)

  assert.equal(snapshot.journal.included, true)
  assert.equal(snapshot.journal.entryCount, 2)
  assert.equal(snapshot.journal.themes[0].label, 'Work & study')
  assert.equal(JSON.stringify(snapshot).includes('SECRET'), false)
})

test('buildWeeklySnapshot excludes journal when not provided and handles empty weeks', () => {
  const snapshot = buildWeeklySnapshot({ weekStart, weekEnd, today, tasks: [], events: [], habits: [], goals: [], transactions: [], focus: null, journal: null, settings: { weekStart: 1 } })
  assert.equal(snapshot.journal.included, false)
  assert.match(snapshot.journal.reason, /off|not included/i)
  assert.equal(snapshot.tasks.completed, 0)
  assert.equal(snapshot.habits.completionRate, null)
  assert.equal(snapshot.budget.hasData, false)
  assert.equal(snapshot.focus.hasData, false)

  const report = buildLocalWeeklyReport(snapshot)
  assert.equal(report.source, 'local')
  assert.match(report.summary, /0 tasks/)
  assert.match(report.summary, /No spending was recorded/)
  assert.match(report.summary, /Journal content was excluded/)
  assert.ok(report.highlights.length >= 1)
  assert.ok(report.reflectionQuestions.length >= 2)
})

test('buildLocalWeeklyReport uses snapshot numbers without inventing data', () => {
  const snapshot = buildWeeklySnapshot(fixtures())
  const report = buildLocalWeeklyReport(snapshot)
  assert.equal(report.source, 'local')
  assert.match(report.summary, /2 tasks/)
  assert.match(report.summary, /71% habit completion/)
  assert.match(report.summary, /₱500\.00/)
  assert.match(report.summary, /2 included journal entries/)
  assert.equal(report.highlights.some(item => /Task completions were up by 1/.test(item)), true)
  assert.equal(report.highlights.some(item => /Habit completion averaged 71%/.test(item)), true)
  assert.equal(report.challenges.some(item => /Launch project|approaching its target date/.test(item)), true)
  assert.equal(report.suggestions.some(item => /Launch project/.test(item.title)), true)
  assert.ok(report.reflectionQuestions.length >= 3)
})

test('validateWeeklyReportOutput validates structure, modules, priorities and diagnoses', () => {
  const valid = validateWeeklyReportOutput({
    summary: 'A solid week with two completed tasks.',
    highlights: ['Completed 2 tasks', '', 'Finished project'],
    challenges: ['One task carried over'],
    suggestions: [
      { title: 'Plan carry-over', explanation: 'One task is open.', module: 'tasks', priority: 'high' },
      { title: 'Unknown module', module: 'invented', priority: 'extreme' },
      'Keep the routine'
    ],
    focus_next_week: ['Protect Wednesday morning'],
    reflection_questions: ['What felt energising?']
  })
  assert.equal(valid.ok, true, valid.errors.join('; '))
  assert.equal(valid.value.source, 'ai')
  assert.equal(valid.value.highlights.length, 2)
  assert.equal(valid.value.suggestions.length, 3)
  assert.equal(valid.value.suggestions[0].module, 'tasks')
  assert.equal(valid.value.suggestions[0].priority, 'high')
  assert.equal(valid.value.suggestions[1].module, '')
  assert.equal(valid.value.suggestions[1].priority, 'medium')
  assert.deepEqual(valid.value.focusNextWeek, ['Protect Wednesday morning'])

  assert.equal(validateWeeklyReportOutput({ summary: '' }).ok, false)
  assert.equal(validateWeeklyReportOutput(null).ok, false)
  const diagnostic = validateWeeklyReportOutput({ summary: 'You have depression.', highlights: [], challenges: [], suggestions: [] })
  assert.equal(diagnostic.ok, false)
  assert.match(diagnostic.errors.join(' '), /diagnostic/i)
})

test('buildWeeklySnapshot respects custom week start and week end dates', () => {
  const snapshot = buildWeeklySnapshot({ weekStart: '2026-01-07', weekEnd: '2026-01-13', today: '2026-01-10', tasks: [], events: [], habits: [], goals: [], transactions: [], focus: null, journal: null, settings: { weekStart: 1 } })
  assert.equal(snapshot.weekStart, '2026-01-07')
  assert.equal(snapshot.weekEnd, '2026-01-13')
  assert.equal(snapshot.previousWeekStart, '2025-12-31')
  assert.equal(snapshot.previousWeekEnd, '2026-01-06')
})
