import * as journalRepo from 'src/database/repositories/journalRepository'
import * as analyticsRepo from 'src/database/repositories/moodAnalyticsRepository'
import { listMoodOptions } from 'src/services/MoodSettingsService'
import { resolveDailyMoods } from 'src/services/YearInPixelsService'
import { WEEKDAYS_LONG } from 'src/utils/constants'
import { datesInRange, isValidISO, parseISO, toISO, todayISO } from 'src/utils/dates'

export const MIN_CORRELATION_SAMPLE = 8
export const MIN_GROUP_SAMPLE = 5
export const MIN_WEEKDAY_SAMPLE = 3

export function isFiniteNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
}

export function mean(values = []) {
  const numbers = values.filter(isFiniteNumber).map(Number)
  if (!numbers.length) return null
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length
}

function round(value, digits = 3) {
  if (!Number.isFinite(value)) return null
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export function pearson(xs = [], ys = []) {
  const n = Math.min(xs.length, ys.length)
  if (n < 2) return null
  let sumX = 0
  let sumY = 0
  for (let i = 0; i < n; i += 1) {
    sumX += Number(xs[i])
    sumY += Number(ys[i])
  }
  const meanX = sumX / n
  const meanY = sumY / n
  let covariance = 0
  let varX = 0
  let varY = 0
  for (let i = 0; i < n; i += 1) {
    const dx = Number(xs[i]) - meanX
    const dy = Number(ys[i]) - meanY
    covariance += dx * dy
    varX += dx * dx
    varY += dy * dy
  }
  if (varX <= 0 || varY <= 0) return null
  const r = covariance / Math.sqrt(varX * varY)
  if (!Number.isFinite(r)) return null
  return Math.max(-1, Math.min(1, r))
}

export function averageRanks(values = []) {
  const indexed = values.map((value, index) => ({ value: Number(value), index }))
  indexed.sort((a, b) => a.value - b.value)
  const ranks = new Array(values.length)
  let position = 0
  while (position < indexed.length) {
    let end = position + 1
    while (end < indexed.length && indexed[end].value === indexed[position].value) end += 1
    const avgRank = (position + 1 + end) / 2
    for (let i = position; i < end; i += 1) ranks[indexed[i].index] = avgRank
    position = end
  }
  return ranks
}

export function spearman(xs = [], ys = []) {
  const n = Math.min(xs.length, ys.length)
  if (n < 2) return null
  return pearson(averageRanks(xs.slice(0, n)), averageRanks(ys.slice(0, n)))
}

export function describeCorrelation(value) {
  const abs = Math.abs(value)
  if (abs < 0.15) return { strength: 'little_or_none', label: 'Little or no pattern', direction: 'none' }
  const strength = abs < 0.3 ? 'weak' : abs < 0.5 ? 'moderate' : 'strong'
  const strengthLabel = strength === 'weak' ? 'Weak' : strength === 'moderate' ? 'Moderate' : 'Strong'
  return {
    strength,
    label: `${strengthLabel} ${value > 0 ? 'positive' : 'negative'} pattern`,
    direction: value > 0 ? 'positive' : 'negative'
  }
}

function pairedCorrelation(rows, xKey, yKey, method, config) {
  const pairs = rows.filter(row => isFiniteNumber(row[xKey]) && isFiniteNumber(row[yKey]))
  const n = pairs.length
  const base = {
    id: config.id,
    variable: config.variable,
    description: config.description,
    method,
    xLabel: config.xLabel,
    xUnit: config.xUnit || '',
    n,
    required: MIN_CORRELATION_SAMPLE,
    range: config.range
  }
  if (n < MIN_CORRELATION_SAMPLE) {
    return {
      ...base,
      status: 'insufficient',
      correlation: null,
      direction: 'none',
      strength: 'insufficient',
      strengthLabel: 'Not enough data',
      explanation: `Only ${n} ${n === 1 ? 'day has' : 'days have'} both a recorded mood and ${config.xLabel.toLowerCase()}. At least ${MIN_CORRELATION_SAMPLE} paired days are needed.`
    }
  }
  const xs = pairs.map(row => Number(row[xKey]))
  const ys = pairs.map(row => Number(row[yKey]))
  const r = method === 'Spearman' ? spearman(xs, ys) : pearson(xs, ys)
  if (r === null) {
    return {
      ...base,
      status: 'insufficient',
      correlation: null,
      direction: 'none',
      strength: 'insufficient',
      strengthLabel: 'No variation',
      explanation: `The recorded values for ${config.xLabel.toLowerCase()} did not vary enough over these ${n} days to calculate a ${method} correlation.`
    }
  }
  const rounded = round(r, 3)
  const descriptor = describeCorrelation(rounded)
  let explanation
  if (descriptor.direction === 'positive') {
    explanation = `Your recorded mood tended to be higher on days with higher ${config.xLabel.toLowerCase()}.`
  } else if (descriptor.direction === 'negative') {
    explanation = `Your recorded mood tended to be lower on days with higher ${config.xLabel.toLowerCase()}.`
  } else {
    explanation = `Your recorded mood showed little consistent pattern with ${config.xLabel.toLowerCase()} in this period.`
  }
  if (descriptor.strength === 'weak') explanation += ' The pattern is weak, so treat it as a small observation rather than a clear finding.'
  explanation += ` Observational pattern only (${n} days, not proof of cause).`
  return {
    ...base,
    status: 'ready',
    correlation: rounded,
    direction: descriptor.direction,
    strength: descriptor.strength,
    strengthLabel: descriptor.label,
    explanation
  }
}

function groupedComparison(rows, predicate, config) {
  const withMood = rows.filter(row => isFiniteNumber(row.moodScore) && (!config.eligible || config.eligible(row)))
  const yes = withMood.filter(predicate)
  const no = withMood.filter(row => !predicate(row))
  const yesAvg = mean(yes.map(row => row.moodScore))
  const noAvg = mean(no.map(row => row.moodScore))
  const base = {
    id: config.id,
    variable: config.variable,
    description: config.description,
    method: 'Grouped comparison',
    n: withMood.length,
    groupA: { label: config.yesLabel, count: yes.length, averageMood: round(yesAvg, 2) },
    groupB: { label: config.noLabel, count: no.length, averageMood: round(noAvg, 2) },
    required: MIN_GROUP_SAMPLE,
    range: config.range
  }
  if (yes.length < MIN_GROUP_SAMPLE || no.length < MIN_GROUP_SAMPLE) {
    return {
      ...base,
      status: 'insufficient',
      difference: null,
      direction: 'none',
      explanation: `Needs at least ${MIN_GROUP_SAMPLE} mood days in each group (${config.yesLabel.toLowerCase()}: ${yes.length}, ${config.noLabel.toLowerCase()}: ${no.length}).`
    }
  }
  const difference = round(yesAvg - noAvg, 2)
  let explanation
  if (Math.abs(difference) < 0.3) {
    explanation = `Your recorded mood was similar on days ${config.yesLabel.toLowerCase()} and days ${config.noLabel.toLowerCase()}.`
  } else if (difference > 0) {
    explanation = `Your recorded mood tended to be higher on days ${config.yesLabel.toLowerCase()} (${round(yesAvg, 2)} vs ${round(noAvg, 2)} mood score).`
  } else {
    explanation = `Your recorded mood tended to be lower on days ${config.yesLabel.toLowerCase()} (${round(yesAvg, 2)} vs ${round(noAvg, 2)} mood score).`
  }
  explanation += ' Observational comparison only, not proof of cause.'
  return {
    ...base,
    status: 'ready',
    difference,
    direction: difference > 0 ? 'positive' : difference < 0 ? 'negative' : 'none',
    explanation
  }
}

function localDateOfTimestamp(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return toISO(date)
}

export async function getCorrelationAnalysis({
  startDate = '',
  endDate = '',
  includeFinance = false,
  today = todayISO()
} = {}) {
  const end = isValidISO(endDate) ? endDate : today
  const start = isValidISO(startDate) ? startDate : `${end.slice(0, 8)}01`
  if (start > end) throw new Error('The start date must be before the end date.')
  const range = { startDate: start, endDate: end }
  const dates = datesInRange(start, end)
  const dateSet = new Set(dates)

  const [moodOptions, moodLogs, entries, habitRows, sleepRows, stepRows, wellnessRows, journalCountRows, waterRows, eventRows, financeRows] = await Promise.all([
    listMoodOptions(),
    journalRepo.listMoodsInRange(start, end),
    journalRepo.listJournalEntriesInRange(start, end),
    analyticsRepo.dailyHabitCompletions(start, end),
    analyticsRepo.dailySleep(start, end),
    analyticsRepo.dailySteps(start, end),
    analyticsRepo.dailyWellness(start, end),
    analyticsRepo.dailyJournalCounts(start, end),
    analyticsRepo.dailyWater(start, end),
    analyticsRepo.dailyEvents(start, end),
    includeFinance ? analyticsRepo.dailyFinanceActivity(start, end) : Promise.resolve([])
  ])

  // Completed tasks are stored with UTC timestamps; group by the user's local date.
  const isoStart = new Date(parseISO(start).getTime() - 2 * 86400000).toISOString()
  const isoEnd = new Date(parseISO(end).getTime() + 2 * 86400000).toISOString()
  const completedTaskRows = await analyticsRepo.completedTasksBetween(isoStart, isoEnd)
  const taskCountByDate = new Map()
  for (const row of completedTaskRows) {
    const localDate = localDateOfTimestamp(row.completed_at)
    if (!dateSet.has(localDate)) continue
    taskCountByDate.set(localDate, (taskCountByDate.get(localDate) || 0) + 1)
  }

  const moodByKey = Object.fromEntries(moodOptions.map(mood => [mood.value, mood]))
  const dailyMoods = resolveDailyMoods({ startDate: start, endDate: end, moodLogs, entries })
  const mapByDate = rows => new Map(rows.map(row => [row.log_date, row]))
  const habitsByDate = mapByDate(habitRows)
  const sleepsByDate = mapByDate(sleepRows)
  const stepsByDate = mapByDate(stepRows)
  const wellnessByDate = mapByDate(wellnessRows)
  const journalByDate = mapByDate(journalCountRows)
  const waterByDate = mapByDate(waterRows)
  const eventsByDate = mapByDate(eventRows)
  const financeByDate = mapByDate(financeRows)

  const rows = dates.map(date => {
    const moodRecord = dailyMoods.get(date) || null
    const meta = moodRecord ? moodByKey[moodRecord.mood] : null
    const habit = habitsByDate.get(date)
    const sleep = sleepsByDate.get(date)
    const steps = stepsByDate.get(date)
    const wellness = wellnessByDate.get(date)
    const journal = journalByDate.get(date)
    const water = waterByDate.get(date)
    const events = eventsByDate.get(date)
    const finance = financeByDate.get(date)
    const weekday = parseISO(date).getDay()
    return {
      date,
      weekday,
      weekdayLabel: WEEKDAYS_LONG[weekday],
      moodKey: moodRecord?.mood || '',
      moodLabel: meta?.label || (moodRecord?.mood || ''),
      moodScore: meta ? Number(meta.score) : null,
      moodIntensity: isFiniteNumber(moodRecord?.intensity) ? Number(moodRecord.intensity) : null,
      hasMood: Boolean(meta),
      habitCount: habit ? Number(habit.total) || 0 : null,
      sleepMinutes: sleep ? Number(sleep.duration_minutes) || 0 : null,
      sleepQuality: sleep ? Number(sleep.quality) || null : null,
      steps: steps ? Number(steps.steps) || 0 : null,
      meditationMinutes: wellness ? Number(wellness.meditation_minutes) || 0 : null,
      breathingSessions: wellness ? Number(wellness.breathing_sessions) || 0 : null,
      journalEntries: journal ? Number(journal.total) || 0 : 0,
      tasksCompleted: taskCountByDate.get(date) || 0,
      events: events ? Number(events.total) || 0 : 0,
      waterMl: water ? Number(water.total_ml) || 0 : null,
      financeCount: finance ? Number(finance.total) || 0 : 0,
      financeSpent: finance ? Math.round(Number(finance.spent_minor) || 0) / 100 : 0
    }
  })

  const withMood = rows.filter(row => row.hasMood)
  const correlations = [
    pairedCorrelation(rows, 'sleepMinutes', 'moodScore', 'Pearson', {
      id: 'sleep_duration', variable: 'Sleep duration', xLabel: 'Sleep recorded (minutes)',
      description: 'Recorded sleep duration compared with daily mood score.', range
    }),
    pairedCorrelation(rows, 'sleepQuality', 'moodScore', 'Spearman', {
      id: 'sleep_quality', variable: 'Sleep quality', xLabel: 'Sleep quality rating (1–5)',
      description: 'Rank-based check of sleep quality and daily mood score.', range
    }),
    pairedCorrelation(rows, 'steps', 'moodScore', 'Pearson', {
      id: 'steps', variable: 'Daily steps', xLabel: 'Steps logged',
      description: 'Recorded step count compared with daily mood score.', range
    }),
    pairedCorrelation(rows, 'meditationMinutes', 'moodScore', 'Pearson', {
      id: 'meditation', variable: 'Meditation minutes', xLabel: 'Meditation minutes recorded',
      description: 'Recorded mindfulness minutes compared with daily mood score.', range
    }),
    pairedCorrelation(rows, 'waterMl', 'moodScore', 'Pearson', {
      id: 'water', variable: 'Water intake', xLabel: 'Water logged (ml)',
      description: 'Recorded water intake compared with daily mood score.', range
    }),
    pairedCorrelation(rows, 'habitCount', 'moodScore', 'Spearman', {
      id: 'habits_numeric', variable: 'Habits completed', xLabel: 'Habits logged on that day',
      description: 'Rank-based check using days that have a habit log.', range
    }),
    pairedCorrelation(rows, 'tasksCompleted', 'moodScore', 'Spearman', {
      id: 'tasks', variable: 'Tasks completed', xLabel: 'Tasks completed',
      description: 'Rank-based check of completed tasks and daily mood score.', range
    }),
    pairedCorrelation(rows, 'journalEntries', 'moodScore', 'Spearman', {
      id: 'journal_entries', variable: 'Journal entries', xLabel: 'Journal entries written',
      description: 'Rank-based check of journal entries and daily mood score.', range
    }),
    pairedCorrelation(rows, 'events', 'moodScore', 'Spearman', {
      id: 'events', variable: 'Calendar events', xLabel: 'Calendar events on that day',
      description: 'Rank-based check using recorded event start dates.', range
    })
  ]
  if (includeFinance) {
    correlations.push(pairedCorrelation(rows, 'financeSpent', 'moodScore', 'Pearson', {
      id: 'finance_spending', variable: 'Daily spending', xLabel: 'Spending recorded that day',
      description: 'Recorded expense activity compared with daily mood score. Enabled by you.', range
    }))
  }

  const groups = [
    groupedComparison(rows, row => row.habitCount !== null && row.habitCount > 0, {
      id: 'habits_logged', variable: 'Habit logging', yesLabel: 'with at least one habit logged',
      noLabel: 'without a habit logged', description: 'Average mood on days with or without a habit log.', range
    }),
    groupedComparison(rows, row => Number(row.journalEntries) > 0, {
      id: 'journal_written', variable: 'Journal writing', yesLabel: 'with a journal entry',
      noLabel: 'without a journal entry', description: 'Average mood on days with or without a journal entry.', range
    }),
    groupedComparison(rows, row => row.tasksCompleted > 0, {
      id: 'tasks_completed', variable: 'Task completion', yesLabel: 'with a completed task',
      noLabel: 'without a completed task', description: 'Average mood on days with or without a completed task.', range
    })
  ]

  if (rows.some(row => isFiniteNumber(row.sleepMinutes))) {
    groups.push(groupedComparison(
      rows,
      row => row.sleepMinutes >= 420,
      {
        id: 'sleep_7h', variable: 'Sleep of 7+ hours', yesLabel: 'with 7+ hours of sleep',
        noLabel: 'under 7 hours of sleep', description: 'Average mood by recorded sleep duration (only days with sleep logs).',
        eligible: row => isFiniteNumber(row.sleepMinutes), range
      }
    ))
  }
  if (rows.some(row => isFiniteNumber(row.steps))) {
    groups.push(groupedComparison(
      rows,
      row => row.steps >= 8000,
      {
        id: 'steps_8000', variable: 'Steps (8,000+)', yesLabel: 'with 8,000+ steps',
        noLabel: 'under 8,000 steps', description: 'Average mood by recorded step count (only days with step logs).',
        eligible: row => isFiniteNumber(row.steps), range
      }
    ))
  }
  if (includeFinance && rows.some(row => Number(row.financeCount) > 0)) {
    groups.push(groupedComparison(rows, row => row.financeCount > 0, {
      id: 'finance_activity', variable: 'Financial activity', yesLabel: 'with recorded spending',
      noLabel: 'without recorded spending', description: 'Average mood on days with or without recorded spending. Enabled by you.', range
    }))
  }

  const moodDays = withMood
  const averageMood = round(mean(moodDays.map(row => row.moodScore)), 2)
  const frequencyMap = new Map()
  const weekdayBuckets = Array.from({ length: 7 }, () => [])
  const monthBuckets = new Map()
  for (const row of moodDays) {
    frequencyMap.set(row.moodKey, (frequencyMap.get(row.moodKey) || 0) + 1)
    weekdayBuckets[row.weekday].push(row.moodScore)
    const month = row.date.slice(0, 7)
    if (!monthBuckets.has(month)) monthBuckets.set(month, [])
    monthBuckets.get(month).push(row.moodScore)
  }
  const moodFrequency = [...frequencyMap.entries()]
    .map(([mood, count]) => ({
      mood,
      count,
      percent: moodDays.length ? Math.round((count / moodDays.length) * 100) : 0,
      meta: moodByKey[mood] || null
    }))
    .sort((a, b) => b.count - a.count)

  const weekdayStats = weekdayBuckets.map((scores, weekday) => ({
    weekday,
    label: WEEKDAYS_LONG[weekday],
    short: WEEKDAYS_LONG[weekday].slice(0, 3),
    count: scores.length,
    averageMood: round(mean(scores), 2)
  }))
  const eligibleWeekdays = weekdayStats.filter(item => item.count >= MIN_WEEKDAY_SAMPLE && item.averageMood !== null)
  const mostPositiveWeekday = eligibleWeekdays.length
    ? eligibleWeekdays.reduce((best, item) => (item.averageMood > best.averageMood ? item : best))
    : null

  const monthStats = [...monthBuckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, scores]) => ({
      month,
      label: new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      count: scores.length,
      averageMood: round(mean(scores), 2)
    }))

  let trend = null
  if (moodDays.length >= MIN_CORRELATION_SAMPLE) {
    const x = moodDays.map((row, index) => index)
    const y = moodDays.map(row => row.moodScore)
    const r = spearman(x, y)
    if (r !== null) {
      const descriptor = describeCorrelation(round(r, 3))
      let explanation
      if (descriptor.strength === 'little_or_none' || descriptor.strength === 'weak') {
        explanation = 'Your recorded mood stayed fairly steady across this period.'
      } else if (r > 0) {
        explanation = 'Your recorded mood tended to rise across this period.'
      } else {
        explanation = 'Your recorded mood tended to fall across this period.'
      }
      trend = {
        status: 'ready',
        method: 'Spearman',
        n: moodDays.length,
        correlation: round(r, 3),
        direction: descriptor.direction,
        strength: descriptor.strength,
        strengthLabel: descriptor.label,
        explanation: `${explanation} Observational pattern only.`
      }
    }
  }
  if (!trend) {
    trend = {
      status: 'insufficient',
      method: 'Spearman',
      n: moodDays.length,
      correlation: null,
      explanation: `Needs at least ${MIN_CORRELATION_SAMPLE} recorded mood days to describe a trend (${moodDays.length} so far).`
    }
  }

  const intensityDays = withMood.filter(row => isFiniteNumber(row.moodIntensity))
  let intensityTrend = null
  if (intensityDays.length >= MIN_CORRELATION_SAMPLE) {
    const x = intensityDays.map((row, index) => index)
    const y = intensityDays.map(row => row.moodIntensity)
    const r = spearman(x, y)
    intensityTrend = {
      status: r === null ? 'insufficient' : 'ready',
      n: intensityDays.length,
      averageIntensity: round(mean(y), 2),
      correlation: r === null ? null : round(r, 3),
      description: r === null
        ? 'Mood intensity did not vary enough to measure a trend.'
        : describeCorrelation(round(r, 3)).label
    }
  } else {
    intensityTrend = {
      status: 'insufficient',
      n: intensityDays.length,
      required: MIN_CORRELATION_SAMPLE,
      averageIntensity: intensityDays.length ? round(mean(intensityDays.map(row => row.moodIntensity)), 2) : null,
      description: `Add a mood intensity to at least ${MIN_CORRELATION_SAMPLE} mood days to see an intensity trend (${intensityDays.length} so far).`
    }
  }

  const readyGroups = groups.filter(group => group.status === 'ready' && group.difference >= 0.3)
  const positiveAssociations = readyGroups
    .map(group => ({
      label: group.groupA.label,
      difference: group.difference,
      explanation: group.explanation
    }))
    .sort((a, b) => b.difference - a.difference)

  const sources = [
    { id: 'journal', label: 'Journal entries', status: entries.length ? 'available' : 'empty' },
    { id: 'habits', label: 'Habits', status: habitRows.length ? 'available' : 'empty' },
    { id: 'sleep', label: 'Sleep', status: sleepRows.length ? 'available' : 'empty' },
    { id: 'steps', label: 'Steps', status: stepRows.length ? 'available' : 'empty' },
    { id: 'wellness', label: 'Meditation & breathing', status: wellnessRows.length ? 'available' : 'empty' },
    { id: 'tasks', label: 'Completed tasks', status: completedTaskRows.some(row => dateSet.has(localDateOfTimestamp(row.completed_at))) ? 'available' : 'empty' },
    { id: 'events', label: 'Calendar events', status: eventRows.length ? 'available' : 'empty' },
    { id: 'water', label: 'Water intake', status: waterRows.length ? 'available' : 'empty' },
    { id: 'finance', label: 'Financial activity', status: includeFinance ? (financeRows.length ? 'available' : 'empty') : 'off' },
    { id: 'exercise', label: 'Exercise log', status: 'unavailable', note: 'No dedicated exercise module yet. Habit logs can cover exercise habits.' },
    { id: 'goals', label: 'Personal goals', status: 'unavailable', note: 'Goals do not store dated progress history, so they cannot be correlated over time yet.' }
  ]

  return {
    range,
    includeFinance: Boolean(includeFinance),
    dayCount: dates.length,
    moodDayCount: moodDays.length,
    averageMood,
    averageIntensity: intensityDays.length ? round(mean(intensityDays.map(row => row.moodIntensity)), 2) : null,
    mostFrequentMood: moodFrequency[0] || null,
    moodFrequency,
    weekdayStats,
    mostPositiveWeekday,
    monthStats,
    correlations,
    groups,
    trend,
    intensityTrend,
    positiveAssociations,
    insights: {
      mostPositiveWeekday: mostPositiveWeekday
        ? `${mostPositiveWeekday.label} had your highest average recorded mood (${mostPositiveWeekday.averageMood}, ${mostPositiveWeekday.count} days).`
        : `Not enough data per weekday yet. Each weekday needs at least ${MIN_WEEKDAY_SAMPLE} mood days.`,
      mostFrequentMood: moodFrequency[0]
        ? `${moodFrequency[0].meta?.label || moodFrequency[0].mood} was your most frequently recorded mood (${moodFrequency[0].count} ${moodFrequency[0].count === 1 ? 'day' : 'days'}).`
        : 'No moods recorded in this period.',
      averageMood: averageMood !== null
        ? `Your average mood score was ${averageMood} across ${moodDays.length} recorded ${moodDays.length === 1 ? 'day' : 'days'}.`
        : 'No moods recorded in this period.',
      positiveAssociations: positiveAssociations.length
        ? `Recorded mood tended to be higher on days ${positiveAssociations.map(item => item.label).join(', ')}.`
        : 'No activity had a clear positive mood difference with enough data yet.',
      trend: trend.explanation
    },
    sources
  }
}
