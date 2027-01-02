// Pure habit intelligence analytics. Uses real habit logs and schedules, and
// never claims a streak is at risk on a day the habit is not scheduled.
import { addDays, datesInRange, dayOfWeek, todayISO } from '../dates.js'
import { isHabitScheduledOn, parseScheduleDays } from '../habitStats.js'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function bool(value) {
  return Boolean(Number(value))
}

function completeDates(habit) {
  const logs = Array.isArray(habit?.logs) ? habit.logs : []
  return new Set(
    logs.filter(log => Number(log.completed ?? 1) === 1).map(log => String(log.log_date || '').slice(0, 10)).filter(Boolean)
  )
}

function habitWeeklyCount(habit) {
  if ((habit?.frequency_type || 'daily') === 'weekly') {
    return Math.max(1, Number(habit.target_frequency) || 1)
  }
  return 1
}

// Counts a habit's scheduled days versus completions over a date window.
function windowStats(habit, done, start, end) {
  let scheduled = 0
  let completed = 0
  for (const date of datesInRange(start, end)) {
    if (date < String(habit.start_date || '0000-01-01')) continue
    if (!isHabitScheduledOn(habit, date)) continue
    scheduled += 1
    if (done.has(date)) completed += 1
  }
  return {
    scheduled,
    completed,
    rate: scheduled > 0 ? Math.round((completed / scheduled) * 100) : null
  }
}

export function analyzeHabitPatterns(habits = [], { today = todayISO(), goals = [], minWindowScheduled = 7 } = {}) {
  const goalById = new Map((goals || []).map(goal => [String(goal.id), goal]))
  const windowStart = addDays(today, -27)
  const previousStart = addDays(today, -55)
  const previousEnd = addDays(today, -28)
  const weekdayTotals = WEEKDAYS.map(day => ({ day, scheduled: 0, completed: 0, rate: null }))

  const items = []
  for (const habit of habits || []) {
    if (!habit) continue
    const done = completeDates(habit)
    const current = windowStats(habit, done, windowStart, today)
    const previous = windowStats(habit, done, previousStart, previousEnd)
    const active = !bool(habit.paused) && !bool(habit.archived)
    const stats = habit.stats || {}
    const scheduledToday = typeof stats.scheduledToday === 'boolean' ? stats.scheduledToday : isHabitScheduledOn(habit, today)
    const completedToday = typeof stats.completedToday === 'boolean' ? stats.completedToday : done.has(today)
    const currentStreak = Number(stats.currentStreak) || 0
    const longestStreak = Number(stats.longestStreak) || 0

    for (let offset = 0; offset < 28; offset += 1) {
      const date = addDays(today, -offset)
      if (date < String(habit.start_date || '0000-01-01')) continue
      if (!isHabitScheduledOn(habit, date)) continue
      const weekday = dayOfWeek(date)
      weekdayTotals[weekday].scheduled += 1
      if (done.has(date)) weekdayTotals[weekday].completed += 1
    }

    const structuredDays = parseScheduleDays(habit)
    const lastCompleted = [...done].filter(date => date <= today).sort().pop() || null
    const missedRecent = active
      ? datesInRange(windowStart, addDays(today, -1)).filter(date => {
          if (date < String(habit.start_date || '0000-01-01')) return false
          return isHabitScheduledOn(habit, date) && !done.has(date)
        }).slice(-7)
      : []
    const change = current.rate !== null && previous.rate !== null ? current.rate - previous.rate : null
    const linkedGoal = habit.goal_id ? goalById.get(String(habit.goal_id)) || null : null

    items.push({
      id: habit.id,
      name: habit.name,
      category: habit.category || '',
      icon: habit.icon || 'sparkles',
      color: habit.color || '#C9EBD9',
      frequencyType: habit.frequency_type || 'daily',
      targetFrequency: habitWeeklyCount(habit),
      scheduleDays: structuredDays,
      reminderTime: habit.reminder_time || '',
      paused: bool(habit.paused),
      archived: bool(habit.archived),
      active,
      goalId: habit.goal_id ? Number(habit.goal_id) : null,
      linkedGoal: linkedGoal ? { id: linkedGoal.id, title: linkedGoal.title, progress: Number(linkedGoal.progress) || 0, targetDate: linkedGoal.target_date || null } : null,
      currentStreak,
      longestStreak,
      scheduledToday,
      completedToday,
      dueToday: Boolean(stats.dueToday),
      streakAtRisk: active && scheduledToday && !completedToday && currentStreak > 0,
      streakRiskBasis: active && scheduledToday && !completedToday && currentStreak > 0
        ? `Scheduled today and not yet completed; current streak is ${currentStreak}.`
        : 'Not at risk under the current schedule.',
      last28: { ...current, hasEnoughData: current.scheduled >= minWindowScheduled },
      previous28: previous,
      change,
      weekly: {
        completedThisWeek: Number(stats.completedThisWeek) || 0,
        scheduledThisWeek: Number(stats.scheduledThisWeek) || 0,
        weekRate: Number(stats.weekRate) || 0
      },
      lastCompleted,
      missedRecent,
      dataSufficient: current.scheduled >= minWindowScheduled
    })
  }

  const withData = items.filter(item => item.dataSufficient && !item.paused && !item.archived)
  const ranked = [...withData].sort((a, b) => (b.last28.rate - a.last28.rate) || String(a.name).localeCompare(String(b.name)))
  const bestWeekdays = weekdayTotals
    .filter(day => day.scheduled >= 3)
    .map(day => ({ ...day, rate: Math.round((day.completed / day.scheduled) * 100) }))
    .sort((a, b) => b.rate - a.rate || b.completed - a.completed)
  const goalLinks = items
    .filter(item => item.linkedGoal)
    .map(item => ({
      habitId: item.id, habitName: item.name, goalId: item.linkedGoal.id, goalTitle: item.linkedGoal.title,
      goalProgress: item.linkedGoal.progress, habitRate: item.last28.rate, currentStreak: item.currentStreak,
      note: item.last28.rate === null
        ? 'Not enough scheduled history yet to measure contribution.'
        : `${item.last28.rate}% completion over scheduled days in the last 28 days; linked goal is at ${item.linkedGoal.progress}%.`
    }))

  return {
    today,
    habits: items,
    withData,
    mostConsistent: ranked[0] || null,
    leastConsistent: ranked.length > 1 ? ranked[ranked.length - 1] : (ranked.length === 1 && ranked[0].last28.rate < 70 ? ranked[0] : null),
    streakRisks: items.filter(item => item.streakAtRisk),
    bestWeekdays,
    goalLinks,
    hasEnoughOverallData: items.some(item => item.dataSufficient)
  }
}

// Deterministic recommendations derived from real patterns. AI may rephrase
// these when configured, but never needs to invent basic numbers.
export function buildHabitRecommendations(analysis) {
  const recs = []
  if (!analysis || !analysis.hasEnoughOverallData) {
    return [{
      dedupeKey: `habit:more-data:${analysis?.today || 'today'}`,
      title: 'Keep logging for another week or two',
      explanation: 'There is not enough scheduled history yet to identify reliable habit patterns. Dawn AI will only make recommendations once a habit has at least 7 scheduled days in the last 28 days.',
      priority: 'low',
      confidence: 0.4,
      evidence: { habitCount: analysis?.habits?.length || 0 }
    }]
  }
  for (const habit of analysis.withData) {
    const rate = habit.last28.rate
    if (rate === null) continue
    if (rate < 50) {
      const rec = {
        dedupeKey: `habit:smaller:${habit.id}`,
        title: `Make "${habit.name}" easier to repeat`,
        explanation: `${habit.name} was completed on ${habit.last28.completed} of ${habit.last28.scheduled} scheduled days in the last 28 days (${rate}%). Consider a smaller starting target or fewer scheduled days, such as ${Math.max(1, Math.ceil(habit.targetFrequency * 0.6))} time${Math.max(1, Math.ceil(habit.targetFrequency * 0.6)) === 1 ? '' : 's'} per week, so consistency can build first.`,
        priority: 'medium',
        confidence: 0.72,
        actionType: 'adjust_habit_schedule',
        actionPayload: {
          habit_id: habit.id,
          target_frequency: Math.max(1, Math.ceil(habit.targetFrequency * 0.6)),
          reason: 'Reduce weekly target to build consistency'
        },
        sourceModule: 'habit',
        sourceRecordId: habit.id,
        evidence: { habitId: habit.id, name: habit.name, completed: habit.last28.completed, scheduled: habit.last28.scheduled, rate }
      }
      recs.push(rec)
    } else if (analysis.bestWeekdays.length >= 3 && rate < 85) {
      const best = analysis.bestWeekdays[0]
      const worst = analysis.bestWeekdays[analysis.bestWeekdays.length - 1]
      if (best.rate - worst.rate >= 25) {
        recs.push({
          dedupeKey: `habit:weekday:${habit.id}:${best.day}`,
          title: `Protect ${best.day}s for "${habit.name}"`,
          explanation: `Across your habits, ${best.day} is your strongest day (${best.rate}% completion) while ${worst.day} is ${worst.rate}%. If this habit allows flexible days, plan it around ${best.day} and add a recovery reminder for ${worst.day}.`,
          priority: 'low',
          confidence: 0.62,
          actionType: 'adjust_habit_reminder',
          actionPayload: { habit_id: habit.id, reason: `Your strongest weekday is ${best.day}` },
          sourceModule: 'habit',
          sourceRecordId: habit.id,
          evidence: { habitId: habit.id, bestWeekday: best.day, bestRate: best.rate, worstWeekday: worst.day, worstRate: worst.rate }
        })
      }
    }
    if (habit.streakAtRisk) {
      recs.push({
        dedupeKey: `habit:streak-risk:${habit.id}:${analysis.today}`,
        title: `Complete "${habit.name}" today to keep your ${habit.currentStreak}-day streak`,
        explanation: `${habit.name} is scheduled today and has not been logged yet. It is due today under its real schedule, so the current streak of ${habit.currentStreak} depends on today's completion.`,
        priority: 'medium',
        confidence: 0.9,
        actionType: 'log_habit',
        actionPayload: { habit_id: habit.id, date: analysis.today },
        sourceModule: 'habit',
        sourceRecordId: habit.id,
        evidence: { habitId: habit.id, currentStreak: habit.currentStreak, date: analysis.today, scheduledToday: true, completedToday: false }
      })
    }
    if (habit.currentStreak === 0 && habit.lastCompleted && habit.lastCompleted < addDays(analysis.today, -2)) {
      recs.push({
        dedupeKey: `habit:recovery:${habit.id}:${habit.lastCompleted}`,
        title: `Plan a gentle restart for "${habit.name}"`,
        explanation: `The last recorded completion for ${habit.name} was ${habit.lastCompleted}. Pick the next scheduled day and aim for a smaller version of the habit instead of trying to catch up.`,
        priority: 'low',
        confidence: 0.68,
        actionType: 'adjust_habit_reminder',
        actionPayload: { habit_id: habit.id, reason: 'Recovery plan after missed days' },
        sourceModule: 'habit',
        sourceRecordId: habit.id,
        evidence: { habitId: habit.id, lastCompleted: habit.lastCompleted, last28Rate: rate }
      })
    }
  }
  for (const link of analysis.goalLinks) {
    if (link.habitRate !== null && link.habitRate < 50 && link.goalProgress < 100) {
      recs.push({
        dedupeKey: `habit:goal-link:${link.habitId}:${link.goalId}`,
        title: `Strengthen the habit supporting "${link.goalTitle}"`,
        explanation: `${link.habitName} is linked to your goal "${link.goalTitle}" (${link.goalProgress}% progress), but its completion rate over scheduled days is ${link.habitRate}% in the last 28 days. Improving this habit is a measurable way to support the goal.`,
        priority: 'medium',
        confidence: 0.7,
        actionType: '',
        sourceModule: 'goal',
        sourceRecordId: link.goalId,
        evidence: link
      })
    }
  }
  return recs
}

export function buildHabitFactsForAi(analysis) {
  return {
    today: analysis.today,
    hasEnoughData: analysis.hasEnoughOverallData,
    mostConsistent: analysis.mostConsistent
      ? { habitId: analysis.mostConsistent.id, name: analysis.mostConsistent.name, rate: analysis.mostConsistent.last28.rate, currentStreak: analysis.mostConsistent.currentStreak }
      : null,
    leastConsistent: analysis.leastConsistent
      ? { habitId: analysis.leastConsistent.id, name: analysis.leastConsistent.name, rate: analysis.leastConsistent.last28.rate, currentStreak: analysis.leastConsistent.currentStreak }
      : null,
    bestWeekdays: analysis.bestWeekdays.slice(0, 7),
    streakRisks: analysis.streakRisks.map(item => ({
      habitId: item.id, name: item.name, currentStreak: item.currentStreak, scheduledToday: item.scheduledToday, completedToday: item.completedToday
    })),
    habits: analysis.habits.map(item => ({
      habitId: item.id, name: item.name, category: item.category, active: item.active,
      frequencyType: item.frequencyType, targetFrequency: item.targetFrequency,
      scheduleDays: item.scheduleDays, reminderTime: item.reminderTime,
      currentStreak: item.currentStreak, longestStreak: item.longestStreak,
      scheduledToday: item.scheduledToday, completedToday: item.completedToday,
      last28Completed: item.last28.completed, last28Scheduled: item.last28.scheduled, last28Rate: item.last28.rate,
      previous28Rate: item.previous28.rate, change: item.change,
      lastCompleted: item.lastCompleted, linkedGoal: item.linkedGoal
    })),
    goalLinks: analysis.goalLinks,
    note: 'A habit can only be at risk on a day its schedule requires completion. Use null rates as insufficient data, never as 0%.'
  }
}

export function answerHabitQuestionLocally(question, analysis) {
  const text = String(question || '').toLowerCase()
  if (!analysis?.hasEnoughOverallData) {
    return {
      text: 'There is not enough scheduled habit history yet for a reliable pattern. Keep logging for a week or two, then ask again.',
      grounded: true
    }
  }
  if (/most consistent|best habit|strongest habit/.test(text)) {
    const item = analysis.mostConsistent
    return item
      ? {
          text: `${item.name} is your most consistent habit with data: ${item.last28.rate}% of scheduled days completed in the last 28 days${item.currentStreak ? ` and a current streak of ${item.currentStreak}` : ''}.`,
          grounded: true
        }
      : { text: 'No habit has enough scheduled history yet to rank consistency.', grounded: true }
  }
  if (/which habit should i improve|least consistent|worst habit|improve/.test(text)) {
    const item = analysis.leastConsistent
    return item
      ? {
          text: `Focus on ${item.name}: it was completed on ${item.last28.completed} of ${item.last28.scheduled} scheduled days in the last 28 days (${item.last28.rate}%). ${analysis.bestWeekdays[0] ? `${analysis.bestWeekdays[0].day} is currently your strongest weekday (${analysis.bestWeekdays[0].rate}%).` : ''}`.trim(),
          grounded: true
        }
      : { text: 'All habits with enough data are currently at 70% or above. Keep protecting the routines that are working.', grounded: true }
  }
  const named = analysis.habits.find(item => item.name && text.includes(item.name.toLowerCase()))
  if (named && /(why|miss|missing|struggl)/.test(text)) {
    const missed = named.missedRecent.length
    const rate = named.last28.rate
    return {
      text: `${named.name} was completed on ${named.last28.completed} of ${named.last28.scheduled} scheduled days in the last 28 days${rate === null ? '' : ` (${rate}%)`}. ${missed ? `It was missed on ${missed} scheduled day${missed === 1 ? '' : 's'} in the last 4 weeks.` : 'There are no missed scheduled days in the last 4 weeks.'} ${named.reminderTime ? `Its reminder is set for ${named.reminderTime}.` : 'No reminder time is set, which may make it easier to miss.'}`,
      grounded: true
    }
  }
  if (/morning routine/.test(text)) {
    const morning = analysis.habits.filter(item => item.reminderTime && item.reminderTime < '12:00')
    return {
      text: morning.length
        ? `Your morning habits are ${morning.map(item => `${item.name} (${item.reminderTime}, ${item.last28.rate ?? 'not enough data'}${item.last28.rate === null ? '' : '%'})`).join(', ')}. Anchor a new habit right after one that already has a strong completion rate, and keep the first version under 10 minutes.`
        : 'You have no habits with a morning reminder yet. Start by attaching one small action to something you already do after waking up, and set a reminder time that matches it.',
      grounded: true
    }
  }
  if (/goal/.test(text)) {
    return {
      text: analysis.goalLinks.length
        ? analysis.goalLinks.map(link => `${link.habitName} → ${link.goalTitle}: ${link.note}`).join(' ')
        : 'No habits are linked to goals yet. You can link a habit to a goal in the habit editor.',
      grounded: true
    }
  }
  return null
}
