// Lightweight on-device background processing. Runs at app start and shortly
// after finance data changes. No polling loops and no external requests.

import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { todayISO } from 'src/utils/dates'
import { generateRecommendationsForMonth } from 'src/services/BudgetIntelligenceService'
import { generateBillOccurrences, syncBillReminders } from 'src/services/RecurringBillService'
import { generateSubscriptionOccurrences, syncSubscriptionReminders } from 'src/services/SubscriptionService'
import { ensureDailySnapshot } from 'src/services/NetWorthService'

let debounceTimer = null
let running = false
let rerunRequested = false

function emptyRecommendationSummary() {
  return { created: 0, updated: 0, skipped: 0, resolved: 0, total: 0 }
}

export async function runBudgetAutomation({ month = todayISO().slice(0, 7), today = todayISO() } = {}) {
  if (running) {
    rerunRequested = true
    return { skipped: true, billsScheduled: 0, recommendations: emptyRecommendationSummary(), errors: [] }
  }
  running = true
  const errors = []
  const result = {
    skipped: false,
    billOccurrences: 0,
    billsScheduled: 0,
    subscriptionOccurrences: 0,
    subscriptionsScheduled: 0,
    netWorthSnapshot: false,
    recommendations: emptyRecommendationSummary(),
    errors
  }
  try {
    try {
      result.billOccurrences = await generateBillOccurrences()
    } catch (error) {
      errors.push(`bill occurrences: ${error?.message || error}`)
      console.warn('[Dawn Planner] Bill occurrence automation failed:', error)
    }
    try {
      result.billsScheduled = await syncBillReminders()
    } catch (error) {
      errors.push(`bill reminders: ${error?.message || error}`)
      console.warn('[Dawn Planner] Bill reminder automation failed:', error)
    }
    try {
      result.subscriptionOccurrences = await generateSubscriptionOccurrences()
    } catch (error) {
      errors.push(`subscription occurrences: ${error?.message || error}`)
      console.warn('[Dawn Planner] Subscription occurrence automation failed:', error)
    }
    try {
      result.subscriptionsScheduled = await syncSubscriptionReminders()
    } catch (error) {
      errors.push(`subscription reminders: ${error?.message || error}`)
      console.warn('[Dawn Planner] Subscription reminder automation failed:', error)
    }
    try {
      const snapshot = await ensureDailySnapshot(today)
      result.netWorthSnapshot = Boolean(snapshot)
    } catch (error) {
      errors.push(`net worth snapshot: ${error?.message || error}`)
      console.warn('[Dawn Planner] Net worth snapshot automation failed:', error)
    }
    try {
      result.recommendations = await generateRecommendationsForMonth(month, today)
    } catch (error) {
      errors.push(`recommendations: ${error?.message || error}`)
      console.warn('[Dawn Planner] Recommendation automation failed:', error)
    }
  } finally {
    running = false
  }
  if (rerunRequested) {
    rerunRequested = false
    queueBudgetAutomation({ month, today })
  }
  const recs = result.recommendations
  if (recs.created > 0 || recs.updated > 0 || recs.resolved > 0 || result.netWorthSnapshot) {
    try {
      useUiStore(piniaInstance).bump()
    } catch {
      // Pinia may not be active yet during very early boot.
    }
  }
  return result
}

// Debounced trigger used after transactions or bills change.
export function queueBudgetAutomation(options = {}) {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    runBudgetAutomation(options).catch(error => {
      console.warn('[Dawn Planner] Budget automation failed:', error)
    })
  }, 1500)
}
