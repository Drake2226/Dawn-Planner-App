import {
  addDays,
  dayOfWeek,
  diffDays,
  endOfMonth,
  isValidISO,
  startOfMonth,
  startOfWeek,
  todayISO
} from './dates.js'

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

export function parseScheduleDays(habit) {
  let days = habit?.schedule_days
  if (typeof days === 'string') {
    try {
      days = JSON.parse(days)
    } catch {
      days = []
    }
  }
  if (!Array.isArray(days)) return [...ALL_DAYS]
  const clean = [...new Set(days.map(Number).filter(day => day >= 0 && day <= 6))].sort()
  if (!clean.length) return [...ALL_DAYS]
  return clean
}

export function habitFrequency(habit) {
  return habit?.frequency_type || 'daily'
}

export function scheduleDaysFor(habit) {
  const type = habitFrequency(habit)
  if (type === 'weekly') return [...ALL_DAYS]
  return parseScheduleDays(habit)
}

export function isHabitScheduledOn(habit, iso) {
  if (habitFrequency(habit) === 'weekly') return true
  return parseScheduleDays(habit).includes(dayOfWeek(iso))
}

function completedDates(logs) {
  const set = new Set()
  for (const log of logs || []) {
    if (log && Number(log.completed ?? 1) === 1 && log.log_date) set.add(String(log.log_date).slice(0, 10))
  }
  return set
}

function countCompletedInRange(done, startISO, endISO) {
  let count = 0
  for (const date of done) {
    if (date >= startISO && date <= endISO) count += 1
  }
  return count
}

export function computeHabitStats(habit, logs = [], options = {}) {
  const today = options.today || todayISO()
  const weekStartDay = Number(options.weekStart ?? 1)
  const done = completedDates(logs)
  // Protected days act as an overlay only for streak calculations; totals,
  // weekly rates and completion flags still reflect real records.
  const rawProtected = options.protectedDates
    || (options.protectedDatesByHabit && habit?.id !== undefined ? options.protectedDatesByHabit[habit.id] : [])
    || []
  const protectedDates = new Set(
    (Array.isArray(rawProtected) ? rawProtected : [])
      .map(value => String(value || '').slice(0, 10))
      .filter(isValidISO)
  )
  const streakDone = protectedDates.size ? new Set([...done, ...protectedDates]) : done
  const type = habitFrequency(habit)
  const startDate = isValidISO(habit?.start_date) ? habit.start_date : today
  const targetFrequency = Math.max(1, Number(habit?.target_frequency) || 1)
  const paused = Boolean(Number(habit?.paused))
  const archived = Boolean(Number(habit?.archived))

  const weekStart = startOfWeek(today, weekStartDay)
  const weekEnd = addDays(weekStart, 6)
  const effectiveWeekStart = startDate > weekStart ? startDate : weekStart
  const weekCount = countCompletedInRange(done, weekStart, weekEnd)

  const monthStart = startOfMonth(today)
  const monthEnd = endOfMonth(today)
  const monthCount = countCompletedInRange(done, monthStart, monthEnd)
  const elapsedMonthEnd = today < monthEnd ? today : monthEnd

  const startInMonth = startDate > monthStart ? startDate : monthStart
  const startInWeek = startDate > weekStart ? startDate : weekStart

  let currentStreak = 0
  let longestStreak = 0
  let scheduledThisWeek = 0
  let completedScheduledThisWeek = 0
  let scheduledThisMonth = 0
  let completedScheduledThisMonth = 0
  let missedThisMonth = 0
  let scheduledToday = false
  let completedToday = done.has(today)

  if (type === 'weekly') {
    scheduledToday = !archived && startDate <= today
    // Consecutive weeks where the target was met.
    const firstWeek = startOfWeek(startDate, weekStartDay)
    const currentWeek = weekStart
    const weeks = []
    let cursor = firstWeek
    let guard = 0
    while (cursor <= currentWeek && guard < 2000) {
      const weekBegin = cursor < startDate ? startDate : cursor
      const weekFinish = addDays(cursor, 6)
      const count = countCompletedInRange(done, weekBegin, weekFinish)
      const streakCount = protectedDates.size
        ? countCompletedInRange(streakDone, weekBegin, weekFinish)
        : count
      const isCurrent = cursor === currentWeek
      const met = streakCount >= targetFrequency
      weeks.push({ cursor, count, met, isCurrent })
      cursor = addDays(cursor, 7)
      guard += 1
    }

    let running = 0
    for (const week of weeks) {
      if (week.met) {
        running += 1
        if (running > longestStreak) longestStreak = running
      } else {
        running = 0
      }
    }

    currentStreak = 0
    for (let i = weeks.length - 1; i >= 0; i -= 1) {
      const week = weeks[i]
      if (week.met) {
        currentStreak += 1
      } else if (week.isCurrent) {
        continue
      } else {
        break
      }
    }

    const elapsedWeekDays = Math.max(1, Math.min(7, diffDays(startInWeek, today) + 1))
    const expectedWeek = Math.max(1, Math.min(targetFrequency, Math.ceil((targetFrequency * elapsedWeekDays) / 7)))
    const weekDone = countCompletedInRange(done, weekStart, weekEnd)
    const weeklyRate = Math.min(100, Math.round((weekDone / expectedWeek) * 100))

    const elapsedMonthDays = Math.max(1, diffDays(startInMonth, elapsedMonthEnd) + 1)
    const expectedMonth = Math.max(1, (targetFrequency * elapsedMonthDays) / 7)
    const monthlyRate = Math.min(100, Math.round((monthCount / expectedMonth) * 100))
    missedThisMonth = Math.max(0, Math.floor((targetFrequency * elapsedMonthDays) / 7) - monthCount)

    return {
      habitId: habit?.id ?? null,
      frequencyType: type,
      targetFrequency,
      currentStreak,
      longestStreak,
      weekCount,
      weekTarget: targetFrequency,
      weekRate: weeklyRate,
      monthRate: monthlyRate,
      total: done.size,
      dueToday: !paused && !archived && scheduledToday && weekCount < targetFrequency,
      scheduledToday,
      completedToday,
      missedThisMonth,
      progressToday: Math.min(100, Math.round((weekCount / targetFrequency) * 100)),
      scheduledThisWeek: expectedWeek,
      completedThisWeek: weekDone
    }
  }

  // Daily and custom schedules.
  for (let offset = 0; offset <= 6; offset += 1) {
    const date = addDays(today, -offset)
    if (date < startDate) break
    if (date > today) continue
    if (!isHabitScheduledOn(habit, date)) continue
    scheduledToday = date === today ? true : scheduledToday
    if (date <= today) {
      scheduledThisWeek += 1
      if (done.has(date)) completedScheduledThisWeek += 1
    }
  }

  for (let date = startInMonth; date <= elapsedMonthEnd; date = addDays(date, 1)) {
    if (!isHabitScheduledOn(habit, date)) continue
    scheduledThisMonth += 1
    if (done.has(date)) completedScheduledThisMonth += 1
    else if (date < today) missedThisMonth += 1
  }

  scheduledToday = startDate <= today && isHabitScheduledOn(habit, today)

  // Current streak: walk backwards over scheduled days. Today is still "open"
  // when it is scheduled and not yet complete, so it does not break the streak.
  let cursor = today
  let guard = 0
  while (cursor >= startDate && guard < 4000) {
    if (isHabitScheduledOn(habit, cursor)) {
      if (streakDone.has(cursor)) {
        currentStreak += 1
      } else if (cursor !== today) {
        break
      }
    }
    cursor = addDays(cursor, -1)
    guard += 1
  }

  // Longest streak: consecutive scheduled days that were completed.
  let running = 0
  for (let date = startDate; date <= today; date = addDays(date, 1)) {
    if (!isHabitScheduledOn(habit, date)) continue
    if (streakDone.has(date)) {
      running += 1
      if (running > longestStreak) longestStreak = running
    } else {
      running = 0
    }
  }

  const weeklyRate = scheduledThisWeek > 0
    ? Math.min(100, Math.round((completedScheduledThisWeek / scheduledThisWeek) * 100))
    : 0
  const monthlyRate = scheduledThisMonth > 0
    ? Math.min(100, Math.round((completedScheduledThisMonth / scheduledThisMonth) * 100))
    : 0

  return {
    habitId: habit?.id ?? null,
    frequencyType: type,
    targetFrequency,
    currentStreak,
    longestStreak,
    weekCount,
    weekTarget: Math.max(1, scheduledThisWeek),
    weekRate: weeklyRate,
    monthRate: monthlyRate,
    total: done.size,
    dueToday: !paused && !archived && scheduledToday && !completedToday,
    scheduledToday,
    completedToday,
    missedThisMonth,
    progressToday: scheduledToday ? (completedToday ? 100 : 0) : 0,
    scheduledThisWeek,
    completedThisWeek: completedScheduledThisWeek
  }
}

export function habitDayState(habit, iso, logs, options = {}) {
  const today = options.today || todayISO()
  const startDate = isValidISO(habit?.start_date) ? habit.start_date : today
  if (iso < startDate) return 'off'
  const done = completedDates(logs)
  if (done.has(iso)) return 'done'
  if (!isHabitScheduledOn(habit, iso)) return 'off'
  if (iso > today) return 'upcoming'
  if (iso === today) return 'due'
  return 'missed'
}

export function bestStreakAcrossHabits(habits = [], logsByHabit = {}, options = {}) {
  let best = 0
  for (const habit of habits) {
    const stats = computeHabitStats(habit, logsByHabit[habit.id] || [], options)
    best = Math.max(best, stats.longestStreak, stats.currentStreak)
  }
  return best
}
