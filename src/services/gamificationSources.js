// Read-only helpers that derive streak sources from the real records of each
// module. Protected days only overlay streak calculations; source records are
// never modified.
import { query } from 'src/database/connection'
import { addDays, datesInRange, isValidISO, todayISO } from 'src/utils/dates'
import { computeHabitStats } from 'src/utils/habitStats'
import { routineScheduledOn, routineStreak } from 'src/utils/wellness'
import { localDateOf } from 'src/utils/gamification/periods'
import {
  protectedStreakStats,
  protectedOverlay,
  STREAK_TYPE_LABELS
} from 'src/utils/gamification/streakProtection'
import { listHabits, getAllHabitLogs } from 'src/database/repositories/habitRepository'

function cleanDates(values = []) {
  const set = new Set()
  for (const value of values) {
    const day = localDateOf(value)
    if (isValidISO(day)) set.add(day)
  }
  return [...set].sort()
}

async function safeQuery(sql, params = []) {
  try {
    return await query(sql, params)
  } catch {
    return []
  }
}

function groupProtected(usageRows = []) {
  const map = new Map()
  for (const row of usageRows) {
    const key = `${row.streak_type}|${row.streak_key}`
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(row.protected_date)
  }
  return map
}

function longestRoutineStreak(routine, coveredDates, today) {
  if (!routine || !coveredDates.length) return 0
  const sorted = [...coveredDates].sort()
  const earliest = sorted[0]
  const floor = addDays(today, -730)
  const start = earliest < floor ? floor : earliest
  const set = new Set(coveredDates)
  let longest = 0
  let run = 0
  for (const date of datesInRange(start, today)) {
    if (!routineScheduledOn(routine, date)) continue
    if (set.has(date)) {
      run += 1
      if (run > longest) longest = run
    } else if (date !== today) {
      run = 0
    }
  }
  return longest
}

// Returns every streak source (habits, gratitude, journal, workouts, self-care
// routines and overall) with actual and protected overlay stats.
export async function getStreakSources({ today = todayISO(), usageRows = null } = {}) {
  const usage = usageRows || await safeQuery('SELECT * FROM streak_protection_usage ORDER BY protected_date ASC')
  const protectedMap = groupProtected(usage)
  const protectedFor = (type, key) => protectedMap.get(`${type}|${key}`) || []

  const [
    habits,
    habitLogs,
    gratitudeRows,
    journalRows,
    workoutRows,
    routineRows,
    completionRows,
    taskRows,
    readingRows,
    focusRows
  ] = await Promise.all([
    listHabits({ includeArchived: true }),
    getAllHabitLogs(),
    safeQuery('SELECT DISTINCT entry_date AS date FROM gratitude_entries WHERE entry_date IS NOT NULL'),
    safeQuery("SELECT DISTINCT entry_date AS date FROM journal_entries WHERE entry_type != 'gratitude' AND entry_date IS NOT NULL"),
    safeQuery("SELECT DISTINCT workout_date AS date FROM workout_sessions WHERE status = 'completed' AND workout_date IS NOT NULL"),
    safeQuery('SELECT * FROM self_care_routines WHERE COALESCE(is_archived, 0) = 0 ORDER BY is_favorite DESC, id ASC'),
    safeQuery("SELECT routine_id, log_date AS date FROM self_care_completions WHERE status = 'completed'"),
    safeQuery("SELECT completed_at FROM tasks WHERE status = 'completed' AND completed_at IS NOT NULL"),
    safeQuery('SELECT DISTINCT log_date AS date FROM reading_logs'),
    safeQuery("SELECT ended_at FROM focus_sessions WHERE status = 'completed' AND ended_at IS NOT NULL")
  ])

  const logsByHabit = {}
  for (const log of habitLogs || []) {
    if (!logsByHabit[log.habit_id]) logsByHabit[log.habit_id] = []
    logsByHabit[log.habit_id].push(log)
  }

  const sources = []

  for (const habit of habits || []) {
    if (Number(habit.archived)) continue
    const logs = logsByHabit[habit.id] || []
    const dates = cleanDates(logs.filter(log => Number(log.completed ?? 1) === 1).map(log => log.log_date))
    const key = `habit:${habit.id}`
    const protectedDates = protectedFor('habit', key)
    const stats = computeHabitStats(habit, logs, { today, protectedDates })
    const actualSet = new Set(dates)
    sources.push({
      id: key,
      type: 'habit',
      typeLabel: STREAK_TYPE_LABELS.habit,
      key,
      label: habit.name,
      icon: habit.icon || 'sprout',
      color: habit.color || '#C9EBD9',
      dates,
      protectedDates,
      current: stats.currentStreak,
      longest: stats.longestStreak,
      totalDays: actualSet.size,
      protectedDays: protectedDates.filter(day => !actualSet.has(day)).length,
      frequency: stats.frequencyType
    })
  }

  const dateSources = [
    { type: 'gratitude', key: 'gratitude', label: 'Gratitude', icon: 'heart', color: '#F5C9D9', dates: cleanDates(gratitudeRows.map(row => row.date)) },
    { type: 'journal', key: 'journal', label: 'Journal', icon: 'pen-line', color: '#DCD2FF', dates: cleanDates(journalRows.map(row => row.date)) },
    { type: 'workout', key: 'workout', label: 'Workout', icon: 'dumbbell', color: '#FFE8A8', dates: cleanDates(workoutRows.map(row => row.date)) }
  ]
  for (const source of dateSources) {
    if (!source.dates.length) continue
    const protectedDates = protectedFor(source.type, source.key)
    const stats = protectedStreakStats(source.dates, protectedDates, today)
    sources.push({
      id: `${source.type}:${source.key}`,
      type: source.type,
      typeLabel: STREAK_TYPE_LABELS[source.type],
      key: source.key,
      label: source.label,
      icon: source.icon,
      color: source.color,
      dates: source.dates,
      protectedDates,
      current: stats.current,
      longest: stats.longest,
      totalDays: stats.totalDays,
      protectedDays: stats.protectedDays
    })
  }

  const completionsByRoutine = new Map()
  for (const row of completionRows || []) {
    if (!completionsByRoutine.has(row.routine_id)) completionsByRoutine.set(row.routine_id, [])
    completionsByRoutine.get(row.routine_id).push(row.date)
  }
  for (const routine of routineRows || []) {
    const dates = cleanDates(completionsByRoutine.get(routine.id) || [])
    if (!dates.length) continue
    const key = `routine:${routine.id}`
    const protectedDates = protectedFor('selfcare', key)
    const overlay = protectedOverlay(dates, protectedDates)
    const current = routineStreak(routine, overlay, today)
    const longest = Math.max(current, longestRoutineStreak(routine, overlay, today))
    const actualSet = new Set(dates)
    sources.push({
      id: `selfcare:${key}`,
      type: 'selfcare',
      typeLabel: STREAK_TYPE_LABELS.selfcare,
      key,
      label: routine.name,
      icon: 'heart',
      color: '#F5C9D9',
      dates,
      protectedDates,
      current,
      longest,
      totalDays: actualSet.size,
      protectedDays: protectedDates.filter(day => !actualSet.has(day)).length
    })
  }

  // Overall activity streak across modules.
  const overallDates = cleanDates([
    ...(habitLogs || []).filter(log => Number(log.completed ?? 1) === 1).map(log => log.log_date),
    ...(gratitudeRows || []).map(row => row.date),
    ...(journalRows || []).map(row => row.date),
    ...(workoutRows || []).map(row => row.date),
    ...(completionRows || []).map(row => row.date),
    ...(taskRows || []).map(row => row.completed_at),
    ...(readingRows || []).map(row => row.date),
    ...(focusRows || []).map(row => row.ended_at),
    ...(typeof logsByHabit === 'object' ? [] : [])
  ])
  const overallProtected = protectedFor('overall', 'overall')
  const overallStats = protectedStreakStats(overallDates, overallProtected, today)
  sources.unshift({
    id: 'overall:overall',
    type: 'overall',
    typeLabel: STREAK_TYPE_LABELS.overall,
    key: 'overall',
    label: 'Overall',
    icon: 'star',
    color: '#DCD2FF',
    dates: overallDates,
    protectedDates: overallProtected,
    current: overallStats.current,
    longest: overallStats.longest,
    totalDays: overallStats.totalDays,
    protectedDays: overallStats.protectedDays
  })

  return sources.filter(source => source.dates.length > 0 || source.protectedDates.length > 0)
}
