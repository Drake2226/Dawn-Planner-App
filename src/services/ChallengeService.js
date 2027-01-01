import { todayISO } from 'src/utils/dates'
import {
  listChallengesByDate,
  listChallengeHistory,
  listActivitiesInRange
} from 'src/database/repositories/gamificationRepository'
import { challengeProgressFromActivities } from 'src/utils/gamification/challengeTemplates'
import { refreshGamification } from 'src/services/GamificationService'

function decorateChallenge(row, activities = []) {
  const progress = challengeProgressFromActivities(row, activities)
  const status = row.status
  return {
    ...row,
    activity_types: undefined,
    activityTypes: (() => {
      try {
        const parsed = JSON.parse(row.activity_types || '[]')
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    })(),
    progress: status === 'completed' ? progress.target : progress.progress,
    target: progress.target,
    percent: status === 'completed' ? 100 : progress.percent,
    isCompleted: status === 'completed',
    isExpired: status === 'expired',
    isActive: status === 'active'
  }
}

export async function getChallengesSnapshot({ today = todayISO(), refresh = true } = {}) {
  if (refresh) await refreshGamification({ silent: true })
  const [rows, activities, historyRows] = await Promise.all([
    listChallengesByDate(today),
    listActivitiesInRange(today, today),
    listChallengeHistory(60, today)
  ])
  const items = rows.map(row => decorateChallenge(row, activities))

  const historyByDate = new Map()
  for (const row of historyRows) {
    if (!historyByDate.has(row.challenge_date)) historyByDate.set(row.challenge_date, [])
    historyByDate.get(row.challenge_date).push(row)
  }
  const history = [...historyByDate.entries()].map(([date, list]) => {
    const completed = list.filter(item => item.status === 'completed').length
    const expired = list.filter(item => item.status === 'expired').length
    return {
      date,
      items: list.map(row => decorateChallenge(row, [])),
      total: list.length,
      completed,
      expired,
      allCompleted: list.length > 0 && completed === list.length
    }
  })

  return {
    date: today,
    items,
    history,
    summary: {
      total: items.length,
      completed: items.filter(item => item.isCompleted).length,
      active: items.filter(item => item.isActive).length,
      expired: items.filter(item => item.isExpired).length
    }
  }
}
