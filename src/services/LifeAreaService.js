import * as lifeAreaRepo from 'src/database/repositories/lifeAreaRepository'
import * as goalRepo from 'src/database/repositories/goalRepository'
import * as roadmapRepo from 'src/database/repositories/roadmapRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { evaluateAchievements, trackActivity } from 'src/services/GamificationService'
import { isValidISO, todayISO } from 'src/utils/dates'
import { CLAY_COLORS } from 'src/utils/constants'
import {
  LIFE_AREA_ICONS,
  areaGoalStats,
  assessmentDates,
  balanceWheelData,
  latestAssessments,
  lifeAreaInsights,
  normalizeRating,
  sortAssessments,
  previousAssessment
} from 'src/utils/growth'

function uiRef() {
  return useUiStore(piniaInstance)
}

function normalizeColor(value) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? value : CLAY_COLORS[1]
}

function normalizeIcon(value) {
  return LIFE_AREA_ICONS.includes(value) ? value : 'sparkles'
}

export async function saveLifeArea(form = {}, { id = null } = {}) {
  const existing = id ? await lifeAreaRepo.getLifeArea(id) : null
  if (id && !existing) throw new Error('Life area not found.')
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Life area name is required.')
  if (name.length > 80) throw new Error('Keep the life area name under 80 characters.')
  const duplicate = await lifeAreaRepo.findLifeAreaByName(name, id)
  if (duplicate) throw new Error('A life area with that name already exists.')

  const payload = {
    name,
    description: form.description !== undefined ? String(form.description || '').trim() : (existing?.description || ''),
    icon: normalizeIcon(form.icon ?? existing?.icon),
    color: normalizeColor(form.color ?? existing?.color)
  }

  let areaId
  if (existing) {
    await lifeAreaRepo.updateLifeArea(id, payload)
    areaId = id
  } else {
    const all = await lifeAreaRepo.listLifeAreas()
    areaId = await lifeAreaRepo.createLifeArea({ ...payload, sort_order: all.length })
  }
  uiRef().notify(existing ? 'Life area updated' : 'Life area added')
  uiRef().bump()
  return areaId
}

export async function setLifeAreaArchived(id, archived = true) {
  const area = await lifeAreaRepo.getLifeArea(id)
  if (!area) throw new Error('Life area not found.')
  await lifeAreaRepo.updateLifeArea(id, { is_archived: archived ? 1 : 0 })
  uiRef().notify(archived ? 'Life area archived' : 'Life area restored', 'info')
  uiRef().bump()
}

export async function reorderLifeAreas(orderedIds = []) {
  const all = await lifeAreaRepo.listLifeAreas()
  const valid = new Set(all.map(area => Number(area.id)))
  const ids = orderedIds.map(Number).filter(id => valid.has(id))
  if (ids.length !== all.length) throw new Error('Life area order is out of date. Reload and try again.')
  await lifeAreaRepo.setLifeAreaOrder(ids)
  uiRef().bump()
}

// reassignTo stays undefined when the caller did not choose a target: linked
// goals then block deletion so relationships are never silently broken.
export async function deleteLifeArea(id, { reassignTo = undefined } = {}) {
  const area = await lifeAreaRepo.getLifeArea(id)
  if (!area) throw new Error('Life area not found.')
  if (Number(area.is_default)) throw new Error('Default life areas can be archived but not deleted.')
  const linkedGoals = await lifeAreaRepo.countGoalsForArea(id)
  let target = null
  if (reassignTo !== undefined && reassignTo !== null && reassignTo !== '') {
    target = Number(reassignTo)
    if (target === Number(id)) throw new Error('Choose a different life area for reassignment.')
    const targetArea = await lifeAreaRepo.getLifeArea(target)
    if (!targetArea) throw new Error('The chosen life area no longer exists.')
  } else if (linkedGoals > 0) {
    throw new Error('This life area has linked goals. Reassign them or confirm leaving them unassigned before deleting.')
  }
  await lifeAreaRepo.reassignGoals(id, target)
  await lifeAreaRepo.deleteLifeArea(id)
  uiRef().notify('Life area deleted', 'info')
  uiRef().bump()
  return { reassignedGoals: linkedGoals, reassignedTo: target }
}

export async function saveAssessment(areaId, rating, note = '', assessedAt = todayISO()) {
  const area = await lifeAreaRepo.getLifeArea(areaId)
  if (!area) throw new Error('Life area not found.')
  if (Number(area.is_archived)) throw new Error('Restore this life area before assessing it.')
  const cleanRating = normalizeRating(rating)
  if (cleanRating === null) throw new Error('Choose a rating from 1 to 10.')
  if (!isValidISO(assessedAt)) throw new Error('Choose a valid assessment date.')
  const assessmentId = await lifeAreaRepo.createAssessment({
    life_area_id: areaId,
    rating: cleanRating,
    note: String(note || '').trim().slice(0, 600),
    assessed_at: assessedAt
  })
  await trackActivity({
    activityType: 'life_area_assessed',
    sourceType: 'life_area_assessment',
    sourceId: assessmentId,
    title: `Life area: ${area.name}`
  })
  await evaluateAchievements()
  uiRef().notify('Assessment saved')
  uiRef().bump()
}

export async function assignGoalToLifeArea(goalId, lifeAreaId) {
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) throw new Error('Goal not found.')
  let areaId = null
  if (lifeAreaId) {
    areaId = Number(lifeAreaId)
    const area = await lifeAreaRepo.getLifeArea(areaId)
    if (!area) throw new Error('Life area not found.')
  }
  await goalRepo.updateGoal(goalId, { life_area_id: areaId })
  const roadmap = await roadmapRepo.getRoadmapByGoal(goalId)
  if (roadmap) await roadmapRepo.updateRoadmap(roadmap.id, { life_area_id: areaId })
  uiRef().notify(areaId ? 'Goal assigned to life area' : 'Goal unassigned')
  uiRef().bump()
}

export async function getLifeAreaHistory(areaId) {
  const rows = await lifeAreaRepo.listAssessments({ areaId })
  return sortAssessments(rows).reverse()
}

export async function getLifeAreasDashboard({ asOf = null } = {}) {
  const [areas, assessments, goals, roadmaps] = await Promise.all([
    lifeAreaRepo.listLifeAreas(),
    lifeAreaRepo.listAssessments(),
    goalRepo.listGoals(),
    roadmapRepo.listRoadmaps()
  ])
  const wheel = balanceWheelData(areas, assessments, asOf)
  const insights = lifeAreaInsights(areas, assessments, asOf)
  const latest = latestAssessments(assessments, asOf)
  const roadmapByGoal = new Map(roadmaps.map(item => [Number(item.goal_id), item]))
  const enriched = areas.map(area => {
    const current = latest.get(Number(area.id)) || null
    const previous = previousAssessment(assessments, area.id, current)
    const currentRating = current ? normalizeRating(current.rating) : null
    const previousRating = previous ? normalizeRating(previous.rating) : null
    const wheelPoint = wheel.points.find(point => Number(point.id) === Number(area.id))
    const areaGoals = goals.filter(goal => Number(goal.life_area_id) === Number(area.id))
    return {
      ...area,
      current_assessment: current,
      previous_assessment: previous,
      rating: currentRating,
      previous_rating: previousRating,
      delta: currentRating !== null && previousRating !== null ? currentRating - previousRating : (wheelPoint?.delta ?? null),
      note: current?.note || '',
      assessed_at: current?.assessed_at || null,
      stats: areaGoalStats(goals, area.id),
      goals: areaGoals.map(goal => ({
        ...goal,
        roadmap: roadmapByGoal.get(Number(goal.id)) || null
      }))
    }
  })
  return {
    asOf,
    areas: enriched,
    activeAreas: enriched.filter(area => !Number(area.is_archived)),
    archivedAreas: enriched.filter(area => Number(area.is_archived)),
    assessments: sortAssessments(assessments),
    assessmentDates: assessmentDates(assessments),
    goals,
    roadmaps,
    wheel,
    insights
  }
}
