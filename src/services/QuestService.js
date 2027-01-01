import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { todayISO } from 'src/utils/dates'
import { weekBounds, daysLeftInWeek } from 'src/utils/gamification/periods'
import {
  listQuestsByWeek,
  listQuestRequirements,
  listQuestHistory,
  listActivitiesInRange
} from 'src/database/repositories/gamificationRepository'
import { requirementProgress, requirementActivityTypes } from 'src/utils/gamification/questTemplates'
import { refreshGamification } from 'src/services/GamificationService'

function decorateQuest(quest, requirements = [], activities = []) {
  const items = requirements.map(requirement => {
    const progress = requirementProgress(requirement, activities)
    return {
      key: requirement.requirement_key,
      label: requirement.label,
      activityTypes: requirementActivityTypes(requirement),
      target: progress.target,
      mode: progress.mode,
      progress: quest.status === 'completed' ? progress.target : progress.progress,
      rawProgress: progress.rawProgress,
      met: quest.status === 'completed' ? true : progress.met,
      percent: quest.status === 'completed' ? 100 : progress.percent
    }
  })
  const metCount = items.filter(item => item.met).length
  const computedPercent = items.length
    ? Math.round(items.reduce((sum, item) => sum + item.percent, 0) / items.length)
    : 0
  return {
    ...quest,
    requirements: items,
    metCount,
    requirementCount: items.length,
    percent: quest.status === 'completed' ? 100 : computedPercent,
    isCompleted: quest.status === 'completed',
    isExpired: quest.status === 'expired',
    isActive: quest.status === 'active'
  }
}

export async function getQuestsSnapshot({ today = todayISO(), refresh = true } = {}) {
  const settings = useSettingsStore(piniaInstance)
  const weekStartDay = Number(settings.weekStart) || 0
  if (refresh) await refreshGamification({ silent: true })
  const { start: weekStart, end: weekEnd } = weekBounds(today, weekStartDay)
  const [quests, historyRows] = await Promise.all([
    listQuestsByWeek(weekStart),
    listQuestHistory(24, weekStart)
  ])
  const questIds = quests.map(quest => quest.id)
  const historyIds = [...new Set(historyRows.map(quest => quest.id))]
  const [requirements, historyRequirements, activities] = await Promise.all([
    listQuestRequirements(questIds),
    listQuestRequirements(historyIds),
    listActivitiesInRange(weekStart, weekEnd)
  ])
  const requirementsByQuest = new Map()
  for (const requirement of [...requirements, ...historyRequirements]) {
    if (!requirementsByQuest.has(requirement.quest_id)) requirementsByQuest.set(requirement.quest_id, [])
    requirementsByQuest.get(requirement.quest_id).push(requirement)
  }
  const items = quests.map(quest => decorateQuest(quest, requirementsByQuest.get(quest.id) || [], activities))

  const historyByWeek = new Map()
  for (const quest of historyRows) {
    if (!historyByWeek.has(quest.week_start)) historyByWeek.set(quest.week_start, [])
    historyByWeek.get(quest.week_start).push(quest)
  }
  const history = [...historyByWeek.entries()].map(([weekStartKey, list]) => {
    const completed = list.filter(item => item.status === 'completed').length
    return {
      weekStart: weekStartKey,
      weekEnd: list[0]?.week_end || '',
      items: list.map(quest => decorateQuest(quest, requirementsByQuest.get(quest.id) || [], [])),
      total: list.length,
      completed,
      allCompleted: list.length > 0 && completed === list.length
    }
  })

  return {
    weekStart,
    weekEnd,
    daysLeft: daysLeftInWeek(today, weekStartDay),
    items,
    history,
    summary: {
      total: items.length,
      completed: items.filter(item => item.isCompleted).length,
      active: items.filter(item => item.isActive).length
    }
  }
}
