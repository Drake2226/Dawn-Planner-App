import { initDatabase, resetDatabaseConnection } from 'src/database/connection'
import { runMigrations } from 'src/database/migrations'
import { seedDefaults } from 'src/database/seed'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { Preferences } from '@capacitor/preferences'
import { processRecurringTransactions } from 'src/services/FinanceService'
import { restoreWebReminders } from 'src/services/NotificationService'
import { syncAllWellnessReminders } from 'src/services/WellnessReminderService'
import { syncAllGrowthReminders } from 'src/services/GrowthReminderService'
import { runBudgetAutomation } from 'src/services/BudgetAutomation'

function errorMessage(error) {
  if (!error) return 'Unknown database error.'
  if (typeof error === 'string') return error
  return error.message || String(error)
}

export async function bootstrap(pinia) {
  const settings = useSettingsStore(pinia)
  const ui = useUiStore(pinia)

  ui.booting = true
  ui.dbError = null
  ui.dbReady = false
  ui.bootStep = 'Waking up your planner…'
  ui.bootProgress = 6

  await settings.load()
  const GRACE_KEY = 'lockGraceStartedAt'
  const GRACE_MS = 30000
  let graceStart = 0
  try {
    const { value } = await Preferences.get({ key: GRACE_KEY })
    const n = Number(value)
    if (Number.isFinite(n) && n > 0) graceStart = n
  } catch {
    // Ignore; treat as no grace.
  }
  if (settings.lock.enabled) {
    const now = Date.now()
    if (graceStart && now - graceStart < GRACE_MS) {
      // Still within the grace window: do not lock.
      ui.locked = false
      ui.lockStartedAt = 0
      ui.sessionExpired = false
      try { await Preferences.remove({ key: GRACE_KEY }) } catch { /* ignore */ }
    } else {
      ui.locked = true
      // Preserve the original grace start so the lock screen can mark it expired.
      ui.lockStartedAt = graceStart || 0
      ui.sessionExpired = graceStart ? now - graceStart >= GRACE_MS : false
      try { await Preferences.remove({ key: GRACE_KEY }) } catch { /* ignore */ }
    }
  } else {
    ui.locked = false
    ui.lockStartedAt = 0
    ui.sessionExpired = false
  }
  ui.bootProgress = 14

  try {
    ui.bootStep = 'Opening your private database…'
    ui.bootProgress = 24
    await initDatabase()
    ui.bootStep = 'Preparing your workspace…'
    ui.bootProgress = 44
    await runMigrations()
    ui.bootStep = 'Setting up your defaults…'
    ui.bootProgress = 60
    await seedDefaults()
    ui.bootStep = 'Catching up recurring entries…'
    ui.bootProgress = 78
    await processRecurringTransactions()
    ui.bootStep = 'Restoring your reminders…'
    ui.bootProgress = 92
    await restoreWebReminders()
    try {
      const { syncAiReminders } = await import('src/services/ai/gatewayService')
      await syncAiReminders()
    } catch (error) {
      console.warn('[Dawn Planner] Dawn AI reminders skipped:', error)
    }
    try {
      await syncAllWellnessReminders()
    } catch (error) {
      console.warn('[Dawn Planner] Wellness reminders skipped:', error)
    }
    try {
      await syncAllGrowthReminders()
    } catch (error) {
      console.warn('[Dawn Planner] Growth reminders skipped:', error)
    }
    // Local-only budget analysis: bill reminders and recommendations from recorded data.
    try {
      await runBudgetAutomation()
    } catch (error) {
      console.warn('[Dawn Planner] Budget automation skipped:', error)
    }
    ui.bootStep = 'Ready'
    ui.bootProgress = 100
    ui.dbReady = true
  } catch (error) {
    console.error('[Dawn Planner] Database startup failed:', error)
    ui.dbError = errorMessage(error)
    ui.dbReady = false
    try {
      await resetDatabaseConnection()
    } catch {
      // Ignore cleanup errors so the retry button still works.
    }
  } finally {
    ui.booting = false
  }
}

export async function retryBootstrap(pinia) {
  try {
    await resetDatabaseConnection()
  } catch {
    // A fresh open below will report any real problem.
  }
  await bootstrap(pinia)
}
