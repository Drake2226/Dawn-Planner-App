// Aggregated dashboard data for AI Shopping Intelligence.
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import { listProviderStatuses } from './groceryPriceService'
import { listTrackedProductsWithPrices, listAlertsWithNotifications } from './trackingService'
import { listHistory, getHistoryStats } from './shoppingListService'

export async function getShoppingDashboard({ now = new Date() } = {}) {
  const [lists, sessions, history, historyStats, tracked, alertData, categories, branchCounts, providerStatuses] = await Promise.all([
    shoppingRepo.listShoppingLists({ limit: 20 }),
    shoppingRepo.listShoppingSessions(10),
    listHistory(10),
    getHistoryStats(100),
    listTrackedProductsWithPrices({ now }),
    listAlertsWithNotifications(),
    shoppingRepo.listShoppingCategories(),
    shoppingRepo.countBranchesByCategory(),
    Promise.resolve(listProviderStatuses())
  ])
  const activeLists = lists.filter(list => list.status === 'active')
  const activeAlerts = alertData.alerts.filter(alert => alert.status === 'active')
  const triggeredAlerts = alertData.alerts.filter(alert => alert.status === 'triggered')
  const unreadNotifications = alertData.notifications.filter(item => item.status !== 'read')
  const activeTracked = tracked.filter(item => item.active)
  const priceDrops = activeTracked.filter(item => item.target_met)
  return {
    lists,
    activeLists,
    sessions,
    history,
    historyStats,
    tracked,
    activeTracked,
    priceDrops,
    activeAlerts,
    triggeredAlerts,
    notifications: alertData.notifications,
    unreadNotifications,
    categories,
    branchCounts,
    providerStatuses,
    counts: {
      activeLists: activeLists.length,
      tracked: activeTracked.length,
      activeAlerts: activeAlerts.length + triggeredAlerts.length,
      unreadNotifications: unreadNotifications.length,
      historyEntries: history.length,
      storesCached: Object.values(branchCounts).reduce((sum, value) => sum + Number(value || 0), 0)
    },
    generatedAt: new Date(now || Date.now()).toISOString()
  }
}

export async function getSessionRecommendations(sessionId, limit = 20) {
  return shoppingRepo.listShoppingAiRecommendations(sessionId, limit)
}

export async function getRecentSessions(limit = 10) {
  return shoppingRepo.listShoppingSessions(limit)
}
