import * as habitRepo from 'src/database/repositories/habitRepository'
import { listProtectionUsage } from 'src/database/repositories/gamificationRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { ALL_DAYS, computeHabitStats, parseScheduleDays } from 'src/utils/habitStats'
import { isValidISO, todayISO } from 'src/utils/dates'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'

const FREQUENCY_TYPES = ['daily', 'weekly', 'custom']

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

export function groupLogsByHabit(logs = []) {
  const grouped = {}
  for (const log of logs) {
    if (!grouped[log.habit_id]) grouped[log.habit_id] = []
    grouped[log.habit_id].push(log)
  }
  return grouped
}

export async function getHabitsWithStats({ includeArchived = false } = {}) {
  const habits = await habitRepo.listHabits({ includeArchived })
  const logs = await habitRepo.getAllHabitLogs()
  const grouped = groupLogsByHabit(logs)
  const settings = settingsRef()
  const today = todayISO()
  let protectedDatesByHabit = {}
  try {
    const usage = await listProtectionUsage()
    for (const row of usage) {
      if (row.streak_type !== 'habit' || !String(row.streak_key).startsWith('habit:')) continue
      const habitId = String(row.streak_key).slice('habit:'.length)
      if (!protectedDatesByHabit[habitId]) protectedDatesByHabit[habitId] = []
      protectedDatesByHabit[habitId].push(row.protected_date)
    }
  } catch {
    protectedDatesByHabit = {}
  }
  return habits.map(habit => {
    const habitLogs = grouped[habit.id] || []
    return {
      ...habit,
      scheduleDays: parseScheduleDays(habit),
      logs: habitLogs,
      protectedDates: protectedDatesByHabit[String(habit.id)] || [],
      stats: computeHabitStats(habit, habitLogs, {
        today,
        weekStart: settings.weekStart,
        protectedDatesByHabit
      })
    }
  })
}

export async function getHabitDays(habit, logs, year, monthIndex) {
  // Returns completed dates for the month, ready for the habit calendar.
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`
  return (logs || []).filter(log => Number(log.completed) === 1 && String(log.log_date).startsWith(prefix)).map(log => log.log_date)
}

function normalizeHabitForm(form, existing = null) {
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Habit name is required.')

  const frequencyType = FREQUENCY_TYPES.includes(form.frequency_type) ? form.frequency_type : 'daily'
  let days = Array.isArray(form.schedule_days) ? form.schedule_days.map(Number).filter(day => day >= 0 && day <= 6) : parseScheduleDays(existing || {})
  days = [...new Set(days)].sort((a, b) => a - b)

  if (frequencyType === 'weekly') {
    if (!days.length) days = [...ALL_DAYS]
  } else if (!days.length) {
    throw new Error('Choose at least one day for this habit.')
  }

  let target = Math.max(1, Math.round(Number(form.target_frequency) || 1))
  if (frequencyType === 'weekly') target = Math.min(7, target)
  else target = 1

  const reminderTime = form.reminder_time ? String(form.reminder_time).slice(0, 5) : null
  if (reminderTime && !/^\d{2}:\d{2}$/.test(reminderTime)) throw new Error('Choose a valid reminder time.')

  const startDate = existing?.start_date && isValidISO(existing.start_date)
    ? existing.start_date
    : (isValidISO(form.start_date) ? form.start_date : todayISO())

  return {
    name,
    description: String(form.description ?? existing?.description ?? '').trim(),
    category: String(form.category || existing?.category || 'Health').trim() || 'Health',
    icon: form.icon || existing?.icon || 'sparkles',
    color: form.color || existing?.color || '#C9EBD9',
    frequency_type: frequencyType,
    schedule_days: JSON.stringify(days),
    target_frequency: target,
    reminder_time: reminderTime,
    start_date: startDate,
    paused: form.paused !== undefined ? (form.paused ? 1 : 0) : Number(existing?.paused || 0),
    archived: form.archived !== undefined ? (form.archived ? 1 : 0) : Number(existing?.archived || 0),
    goal_id: normalizeGoalLink(form.goal_id, existing)
  }
}

function normalizeGoalLink(value, existing = null) {
  if (value === null || value === '' || value === undefined) {
    // Editing other fields never silently removes an existing goal link.
    if (value === undefined && existing?.goal_id) return Number(existing.goal_id)
    return null
  }
  const id = Number(value)
  return Number.isFinite(id) && id > 0 ? Math.round(id) : null
}

export async function syncHabitReminder(habit) {
  if (!habit) return
  if (!habit.reminder_time || Number(habit.paused) || Number(habit.archived)) {
    await cancelRecord('habit', habit.id)
    return
  }
  await scheduleNotification({
    module: 'habit',
    recordId: habit.id,
    title: `Habit: ${habit.name}`,
    body: 'A small step keeps your streak alive.',
    at: `1970-01-01T${habit.reminder_time}`,
    repeatRule: 'daily'
  })
}

export async function saveHabit(form, { id = null } = {}) {
  const existing = id ? await habitRepo.getHabit(id) : null
  if (id && !existing) throw new Error('Habit not found.')
  const payload = normalizeHabitForm(form, existing)
  const habitId = existing ? id : await habitRepo.createHabit(payload)
  if (existing) {
    // Only editable fields are updated. Existing habit_logs are never touched.
    const { start_date, ...editable } = payload
    await habitRepo.updateHabit(id, editable)
  }
  const saved = await habitRepo.getHabit(habitId)
  await syncHabitReminder(saved)
  uiRef().notify(existing ? 'Habit updated. Your history is safe.' : 'Habit created')
  uiRef().bump()
  return habitId
}

export async function toggleHabitLog(habitId, date = todayISO(), completed = null) {
  const habit = await habitRepo.getHabit(habitId)
  if (!habit) throw new Error('Habit not found.')
  if (!isValidISO(date)) throw new Error('Invalid habit date.')
  const existing = await habitRepo.getHabitLog(habitId, date)
  const isCompleted = existing ? Number(existing.completed) === 1 : false
  const target = completed === null ? !isCompleted : Boolean(completed)

  await habitRepo.setHabitLog(habitId, date, target)

  const activity = {
    activityType: 'habit_completed',
    sourceType: 'habit',
    sourceId: `${habitId}:${date}`,
    title: `Habit: ${habit.name} · ${date}`
  }
  if (target && !isCompleted) {
    if (settingsRef().gamification) {
      await trackActivity(activity)
      await evaluateAchievements()
    }
  } else if (!target && isCompleted) {
    await revokeActivity(activity)
  }

  uiRef().bump()
  return target
}

export async function setHabitPaused(id, paused) {
  const habit = await habitRepo.getHabit(id)
  if (!habit) throw new Error('Habit not found.')
  await habitRepo.updateHabit(id, { paused: paused ? 1 : 0 })
  const saved = await habitRepo.getHabit(id)
  await syncHabitReminder(saved)
  uiRef().notify(paused ? 'Habit paused' : 'Habit resumed', 'info')
  uiRef().bump()
}

export async function setHabitArchived(id, archived) {
  const habit = await habitRepo.getHabit(id)
  if (!habit) throw new Error('Habit not found.')
  await habitRepo.updateHabit(id, { archived: archived ? 1 : 0 })
  const saved = await habitRepo.getHabit(id)
  await syncHabitReminder(saved)
  uiRef().notify(archived ? 'Habit archived' : 'Habit restored', 'info')
  uiRef().bump()
}

export async function deleteHabitById(id) {
  await cancelRecord('habit', id)
  // Remove this habit's activity markers (source ids are `${habitId}:${date}`).
  try {
    const logs = await habitRepo.getHabitLogs(id)
    for (const log of logs || []) {
      await revokeActivity({
        activityType: 'habit_completed',
        sourceType: 'habit',
        sourceId: `${id}:${log.log_date}`
      })
    }
  } catch {
    // Revoking markers is best-effort and must never block deletion.
  }
  await habitRepo.deleteHabit(id)
  uiRef().notify('Habit and its history deleted', 'info')
  uiRef().bump()
}
