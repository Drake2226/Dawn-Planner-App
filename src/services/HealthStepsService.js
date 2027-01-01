import { Capacitor } from '@capacitor/core'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import * as wellnessRepo from 'src/database/repositories/wellnessRepository'
import { getWellnessGoals } from 'src/services/WellnessService'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { todayISO } from 'src/utils/dates'

// Reads today's steps from the phone: Apple Health (HealthKit) on iPhone and
// Health Connect on Android. Works only in the native apps; browsers and
// installed PWAs cannot read the phone's step counter, so they keep the
// manual steps entry.

export const PHONE_STEPS_KEY = 'phone_steps_enabled'

const SAMPLE_LIMIT = 10000
const UNAVAILABLE_WEB_MESSAGE = 'Phone step counting works in the Dawn Planner phone app only.'
const PERMISSION_MESSAGE = 'Allow Dawn Planner to read steps in Apple Health / Health Connect, then try again.'

let healthModulePromise = null
let pendingSync = null

export function phoneStepsSupported() {
  return Capacitor.isNativePlatform()
}

async function healthPlugin() {
  if (!healthModulePromise) {
    healthModulePromise = import('@capgo/capacitor-health').then(module => module.Health).catch(error => {
      healthModulePromise = null
      throw error
    })
  }
  return healthModulePromise
}

export async function isPhoneStepsEnabled() {
  if (!phoneStepsSupported()) return false
  return Boolean(await getSetting(PHONE_STEPS_KEY, false))
}

export async function setPhoneStepsEnabled(enabled) {
  await setSetting(PHONE_STEPS_KEY, Boolean(enabled))
}

export async function getPhoneStepsStatus() {
  if (!phoneStepsSupported()) {
    return { supported: false, available: false, message: UNAVAILABLE_WEB_MESSAGE }
  }
  try {
    const Health = await healthPlugin()
    const result = await Health.isAvailable()
    if (!result?.available) {
      return {
        supported: true,
        available: false,
        message: result?.reason || 'Health data is not available on this device.'
      }
    }
    return { supported: true, available: true, message: '' }
  } catch (error) {
    console.warn('Phone health check failed:', error)
    return { supported: true, available: false, message: 'Could not reach the phone health service.' }
  }
}

function dayRange(date = todayISO()) {
  const [year, month, day] = date.split('-').map(Number)
  const start = new Date(year, month - 1, day, 0, 0, 0, 0)
  const end = date === todayISO() ? new Date() : new Date(year, month - 1, day, 23, 59, 59, 999)
  return { start, end }
}

async function readTodayPhoneSteps({ request = false } = {}) {
  const status = await getPhoneStepsStatus()
  if (!status.supported || !status.available) {
    return { ok: false, reason: 'unavailable', message: status.message }
  }
  try {
    const Health = await healthPlugin()
    const options = { read: ['steps'] }
    const auth = request
      ? await Health.requestAuthorization(options)
      : await Health.checkAuthorization(options)
    const authorized = Array.isArray(auth?.readAuthorized) && auth.readAuthorized.includes('steps')
    if (!authorized) {
      return { ok: false, reason: 'permission', message: PERMISSION_MESSAGE }
    }
    const { start, end } = dayRange()
    const { samples } = await Health.readSamples({
      dataType: 'steps',
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      limit: SAMPLE_LIMIT
    })
    const steps = Math.max(0, Math.round((samples || []).reduce((total, sample) => total + (Number(sample?.value) || 0), 0)))
    return { ok: true, steps }
  } catch (error) {
    console.warn('Phone step read failed:', error)
    return { ok: false, reason: 'failed', message: error?.message || 'Could not read steps from your phone.' }
  }
}

async function runSync({ request = false } = {}) {
  const result = await readTodayPhoneSteps({ request })
  if (!result.ok) return result

  const date = todayISO()
  const goals = await getWellnessGoals()
  const log = await wellnessRepo.ensureWellnessLog(date, goals)
  const before = await wellnessRepo.getStepLog(date)
  const beforeSteps = Number(before?.steps) || 0
  const steps = result.steps

  if (steps === beforeSteps) return { ok: true, steps, changed: false }

  await wellnessRepo.upsertStepLog(date, steps)
  const target = Number(log.steps_goal) || goals.steps_goal
  const ui = useUiStore(piniaInstance)
  if (steps >= target && beforeSteps < target) {
    ui.notify('Steps goal reached! 👟', 'success', 2800)
  }
  if (useSettingsStore(piniaInstance).gamification) {
    const input = {
      activityType: 'steps_goal_reached',
      sourceType: 'wellness',
      sourceId: `steps:${date}`,
      title: `Steps goal reached · ${date}`
    }
    if (steps >= target) await trackActivity(input)
    else await revokeActivity(input)
    await evaluateAchievements()
  }
  ui.bump()
  return { ok: true, steps, changed: true }
}

// Copies the phone's step total for today into the local steps log.
// Concurrent calls share one read so the health API is not asked twice.
export function syncPhoneSteps({ request = false } = {}) {
  if (!pendingSync) {
    pendingSync = runSync({ request }).finally(() => {
      pendingSync = null
    })
  }
  return pendingSync
}
