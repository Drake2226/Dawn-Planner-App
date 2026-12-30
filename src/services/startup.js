import { initDatabase, resetDatabaseConnection } from 'src/database/connection'
import { runMigrations } from 'src/database/migrations'
import { seedDefaults } from 'src/database/seed'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { processRecurringTransactions } from 'src/services/FinanceService'
import { restoreWebReminders } from 'src/services/NotificationService'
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
  ui.locked = Boolean(settings.lock.enabled)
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
