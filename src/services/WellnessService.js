import * as wellnessRepo from 'src/database/repositories/wellnessRepository'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { clamp } from 'src/utils/format'
import { WATER_CUP_ML } from 'src/utils/constants'
import { stepsToKm } from 'src/utils/steps'
import { addDays, datesInRange, isValidISO, sleepDurationMinutes, todayISO } from 'src/utils/dates'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'

function syncWellnessActivity({ type, date, met, title }) {
  const input = {
    activityType: type,
    sourceType: 'wellness',
    sourceId: `${type === 'water_goal_reached' ? 'water' : type === 'steps_goal_reached' ? 'steps' : type === 'meditation_logged' ? 'meditation' : 'breathing'}:${date}`,
    title
  }
  return met ? trackActivity(input) : revokeActivity(input)
}

export const WELLNESS_GOALS_KEY = 'wellness_goals'

export const DEFAULT_WELLNESS_GOALS = {
  water_goal: 8,
  sleep_goal: 8,
  meditation_goal: 10,
  breathing_goal: 1,
  steps_goal: 8000
}

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

export async function getWellnessGoals() {
  const saved = await getSetting(WELLNESS_GOALS_KEY, null)
  return { ...DEFAULT_WELLNESS_GOALS, ...(saved && typeof saved === 'object' ? saved : {}) }
}

function normalizeGoals(input = {}) {
  return {
    water_goal: Math.round(clamp(Number(input.water_goal) || DEFAULT_WELLNESS_GOALS.water_goal, 1, 30)),
    sleep_goal: Math.round(clamp(Number(input.sleep_goal) || DEFAULT_WELLNESS_GOALS.sleep_goal, 3, 16) * 10) / 10,
    meditation_goal: Math.round(clamp(Number(input.meditation_goal) || DEFAULT_WELLNESS_GOALS.meditation_goal, 1, 240)),
    breathing_goal: Math.round(clamp(Number(input.breathing_goal) || DEFAULT_WELLNESS_GOALS.breathing_goal, 1, 20)),
    steps_goal: Math.round(clamp(Number(input.steps_goal) || DEFAULT_WELLNESS_GOALS.steps_goal, 100, 100000) / 100) * 100
  }
}

export async function saveWellnessGoals(input) {
  const goals = normalizeGoals(input)
  await setSetting(WELLNESS_GOALS_KEY, goals)
  const today = todayISO()
  await wellnessRepo.ensureWellnessLog(today, goals)
  await wellnessRepo.updateWellnessLog(today, goals)
  uiRef().notify('Daily wellness goals updated')
  uiRef().bump()
  return goals
}

export async function getWellnessDay(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Invalid wellness date.')
  const goals = await getWellnessGoals()
  const log = await wellnessRepo.ensureWellnessLog(date, goals)
  const [waterLogs, stepLog, sleepLogs] = await Promise.all([
    wellnessRepo.getWaterLogsForDate(date),
    wellnessRepo.getStepLog(date),
    wellnessRepo.getSleepLogs(date)
  ])
  const steps = Number(stepLog?.steps) || 0
  const sleep = combineSleepEntries(date, sleepLogs)
  return {
    date,
    log,
    waterLogs,
    cups: waterLogs.length,
    waterMl: waterLogs.reduce((total, logItem) => total + (Number(logItem.amount_ml) || WATER_CUP_ML), 0),
    steps,
    stepsKm: stepsToKm(steps),
    waterGoal: Number(log.water_goal) || goals.water_goal,
    sleepGoal: Number(log.sleep_goal) || goals.sleep_goal,
    meditationGoal: Number(log.meditation_goal) || goals.meditation_goal,
    breathingGoal: Number(log.breathing_goal) || goals.breathing_goal,
    stepsGoal: Number(log.steps_goal) || goals.steps_goal,
    sleep,
    sleepLogs
  }
}

// Multiple sleep entries on the same day (night sleep plus naps) combine into
// one daily summary: durations add up and quality is averaged.
function combineSleepEntries(date, entries = []) {
  if (!entries.length) return null
  const duration = entries.reduce((total, entry) => total + (Number(entry.duration_minutes) || 0), 0)
  const quality = entries.reduce((total, entry) => total + (Number(entry.quality) || 0), 0) / entries.length
  return {
    id: null,
    log_date: date,
    bedtime: entries[0].bedtime,
    wake_time: entries[entries.length - 1].wake_time,
    duration_minutes: duration,
    quality: Math.round(quality * 10) / 10,
    note: '',
    entries,
    entryCount: entries.length
  }
}

export async function addWaterCup(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Invalid wellness date.')
  const goals = await getWellnessGoals()
  const log = await wellnessRepo.ensureWellnessLog(date, goals)
  const before = await wellnessRepo.getWaterLogsForDate(date)
  const target = Number(log.water_goal) || goals.water_goal
  await wellnessRepo.addWaterLog(date, WATER_CUP_ML)
  const afterCount = before.length + 1

  if (afterCount >= target) {
    if (before.length < target) uiRef().notify('Water goal reached! 💧', 'success', 2800)
    if (settingsRef().gamification) {
      await syncWellnessActivity({
        type: 'water_goal_reached',
        date,
        met: true,
        title: `Water goal reached · ${date}`
      })
      await evaluateAchievements()
    }
  }
  uiRef().bump()
  return afterCount
}

export async function removeLastWaterCup(date = todayISO()) {
  const logs = await wellnessRepo.getWaterLogsForDate(date)
  if (logs.length) {
    await wellnessRepo.removeWaterLog(logs[logs.length - 1].id)
    const remaining = logs.length - 1
    const goals = await getWellnessGoals()
    const log = await wellnessRepo.ensureWellnessLog(date, goals)
    const target = Number(log.water_goal) || goals.water_goal
    if (remaining < target) {
      await syncWellnessActivity({
        type: 'water_goal_reached',
        date,
        met: false,
        title: `Water goal reached · ${date}`
      })
    }
    uiRef().bump()
  }
  return Math.max(0, logs.length - 1)
}

export async function saveSteps(total, date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Invalid wellness date.')
  const goals = await getWellnessGoals()
  const log = await wellnessRepo.ensureWellnessLog(date, goals)
  const before = await wellnessRepo.getStepLog(date)
  const steps = Math.round(clamp(Number(total) || 0, 0, 200000))
  await wellnessRepo.upsertStepLog(date, steps)
  const target = Number(log.steps_goal) || goals.steps_goal
  const beforeSteps = Number(before?.steps) || 0

  if (steps >= target && beforeSteps < target) {
    uiRef().notify('Steps goal reached! 👟', 'success', 2800)
  }
  if (settingsRef().gamification) {
    await syncWellnessActivity({
      type: 'steps_goal_reached',
      date,
      met: steps >= target,
      title: `Steps goal reached · ${date}`
    })
    await evaluateAchievements()
  }
  uiRef().bump()
  return { steps, stepsKm: stepsToKm(steps) }
}

export async function clearSteps(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Invalid wellness date.')
  await wellnessRepo.upsertStepLog(date, 0)
  await syncWellnessActivity({
    type: 'steps_goal_reached',
    date,
    met: false,
    title: `Steps goal reached · ${date}`
  })
  uiRef().bump()
  return 0
}

export async function saveSleepLog(date, form) {
  if (!isValidISO(date)) throw new Error('Choose a valid sleep date.')
  const bedtime = String(form.bedtime || '').slice(0, 5)
  const wakeTime = String(form.wake_time || '').slice(0, 5)
  if (!/^\d{2}:\d{2}$/.test(bedtime) || !/^\d{2}:\d{2}$/.test(wakeTime)) {
    throw new Error('Enter a bedtime and a wake-up time.')
  }
  const duration = sleepDurationMinutes(bedtime, wakeTime)
  if (duration <= 0 || duration > 24 * 60) throw new Error('Sleep duration must be between 1 minute and 24 hours.')
  const quality = Math.round(clamp(Number(form.quality) || 3, 1, 5))
  const data = {
    bedtime,
    wake_time: wakeTime,
    duration_minutes: duration,
    quality,
    note: String(form.note || '').trim()
  }
  const entryId = Number(form.id) || 0
  const saved = entryId
    ? await wellnessRepo.updateSleepLog(entryId, data)
    : await wellnessRepo.insertSleepLog(date, data)
  uiRef().notify(entryId ? 'Sleep updated' : 'Sleep saved')
  uiRef().bump()
  return saved
}

export async function deleteSleepLog(id) {
  const entryId = Number(id) || 0
  if (!entryId) throw new Error('Choose a valid sleep entry.')
  await wellnessRepo.deleteSleepLog(entryId)
  uiRef().notify('Sleep entry removed')
  uiRef().bump()
}

export async function logMeditation(minutes, date = todayISO()) {
  const duration = Math.round(Number(minutes) || 0)
  if (duration <= 0) throw new Error('Meditation duration must be greater than zero.')
  const goals = await getWellnessGoals()
  await wellnessRepo.ensureWellnessLog(date, goals)
  const log = await wellnessRepo.getWellnessLog(date)
  await wellnessRepo.updateWellnessLog(date, {
    meditation_minutes: (Number(log.meditation_minutes) || 0) + duration
  })
  if (settingsRef().gamification) {
    await syncWellnessActivity({
      type: 'meditation_logged',
      date,
      met: true,
      title: `Meditation · ${date}`
    })
    await evaluateAchievements()
  }
  uiRef().notify(`Meditation session saved · ${duration} min`, 'success')
  uiRef().bump()
}

export async function logBreathingSession(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Invalid wellness date.')
  const goals = await getWellnessGoals()
  await wellnessRepo.ensureWellnessLog(date, goals)
  const log = await wellnessRepo.getWellnessLog(date)
  await wellnessRepo.updateWellnessLog(date, {
    breathing_sessions: (Number(log.breathing_sessions) || 0) + 1
  })
  if (settingsRef().gamification) {
    await syncWellnessActivity({
      type: 'breathing_logged',
      date,
      met: true,
      title: `Breathing session · ${date}`
    })
    await evaluateAchievements()
  }
  uiRef().notify('Breathing session complete. Nice and calm.', 'success')
  uiRef().bump()
}

export async function getWellnessTrend(days = 7, endDate = todayISO()) {
  const safeDays = Math.max(1, Math.min(90, Number(days) || 7))
  const startDate = addDays(endDate, -(safeDays - 1))
  const [goals, waterLogs, stepLogs, sleepLogs, wellnessLogs] = await Promise.all([
    getWellnessGoals(),
    wellnessRepo.getWaterLogsInRange(startDate, endDate),
    wellnessRepo.getStepLogsInRange(startDate, endDate),
    wellnessRepo.getSleepLogsInRange(startDate, endDate),
    wellnessRepo.getWellnessLogsInRange(startDate, endDate)
  ])

  const waterByDate = new Map()
  for (const log of waterLogs) {
    waterByDate.set(log.log_date, (waterByDate.get(log.log_date) || 0) + 1)
  }
  const sleepByDate = new Map()
  for (const log of sleepLogs) {
    const current = sleepByDate.get(log.log_date) || { duration_minutes: 0, entries: 0 }
    current.duration_minutes += Number(log.duration_minutes) || 0
    current.entries += 1
    sleepByDate.set(log.log_date, current)
  }
  const stepsByDate = new Map(stepLogs.map(log => [log.log_date, log]))
  const wellnessByDate = new Map(wellnessLogs.map(log => [log.log_date, log]))

  const dayRows = datesInRange(startDate, endDate).map(date => {
    const log = wellnessByDate.get(date)
    const sleep = sleepByDate.get(date)
    const cups = waterByDate.get(date) || 0
    const waterGoal = Number(log?.water_goal) || goals.water_goal
    const sleepGoal = Number(log?.sleep_goal) || goals.sleep_goal
    const sleepMinutes = Number(sleep?.duration_minutes) || 0
    const steps = Number(stepsByDate.get(date)?.steps) || 0
    const stepsGoal = Number(log?.steps_goal) || goals.steps_goal
    return {
      date,
      cups,
      waterGoal,
      waterMet: cups >= waterGoal,
      steps,
      stepsKm: stepsToKm(steps),
      stepsGoal,
      stepsMet: steps >= stepsGoal,
      sleepMinutes,
      sleepGoal,
      sleepMet: sleepMinutes >= sleepGoal * 60,
      meditationMinutes: Number(log?.meditation_minutes) || 0,
      breathingSessions: Number(log?.breathing_sessions) || 0,
      hasLog: Boolean(log || sleep || cups || steps)
    }
  })

  const trackedSleepDays = dayRows.filter(day => day.sleepMinutes > 0)
  const trackedStepDays = dayRows.filter(day => day.steps > 0)
  const avgSteps = trackedStepDays.length
    ? Math.round(trackedStepDays.reduce((total, day) => total + day.steps, 0) / trackedStepDays.length)
    : 0
  const totals = {
    cups: dayRows.reduce((total, day) => total + day.cups, 0),
    waterMetDays: dayRows.filter(day => day.waterMet).length,
    steps: dayRows.reduce((total, day) => total + day.steps, 0),
    stepsKm: stepsToKm(dayRows.reduce((total, day) => total + day.steps, 0)),
    avgSteps,
    avgStepsKm: stepsToKm(avgSteps),
    stepsMetDays: dayRows.filter(day => day.stepsMet).length,
    avgSleepMinutes: trackedSleepDays.length
      ? Math.round(trackedSleepDays.reduce((total, day) => total + day.sleepMinutes, 0) / trackedSleepDays.length)
      : 0,
    sleepMetDays: dayRows.filter(day => day.sleepMet).length,
    meditationMinutes: dayRows.reduce((total, day) => total + day.meditationMinutes, 0),
    breathingSessions: dayRows.reduce((total, day) => total + day.breathingSessions, 0)
  }

  return { days: dayRows, totals, goals, startDate, endDate }
}
