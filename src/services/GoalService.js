import * as goalRepo from 'src/database/repositories/goalRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { clamp } from 'src/utils/format'
import { isValidISO, parseLocalDateTime } from 'src/utils/dates'
import { stripHtml } from 'src/utils/html'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'
import {
  cancelMilestoneReminders,
  cancelRoadmapRemindersForGoal,
  syncRoadmapReminders
} from 'src/services/GrowthReminderService'
import { getLifeArea } from 'src/database/repositories/lifeAreaRepository'

const GOAL_TYPES = ['short', 'long']
const GOAL_STATUSES = ['active', 'completed', 'archived']
const GOAL_PRIORITIES = ['low', 'medium', 'high', 'urgent']

async function refreshRoadmapReminders(goalId) {
  try {
    await syncRoadmapReminders(goalId)
  } catch (error) {
    console.warn('[Dawn Planner] Roadmap reminders skipped:', error)
  }
}

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function groupMilestones(milestones = []) {
  const grouped = {}
  for (const milestone of milestones) {
    if (!grouped[milestone.goal_id]) grouped[milestone.goal_id] = []
    grouped[milestone.goal_id].push(milestone)
  }
  return grouped
}

function progressFromMilestones(milestones = []) {
  if (!milestones.length) return null
  const done = milestones.filter(milestone => Number(milestone.is_done) === 1).length
  return Math.round((done / milestones.length) * 100)
}

export async function getGoalsWithMilestones(options = {}) {
  const goals = await goalRepo.listGoals(options)
  const milestones = await goalRepo.getAllMilestones()
  const grouped = groupMilestones(milestones)
  return goals.map(goal => ({
    ...goal,
    milestones: grouped[goal.id] || []
  }))
}

export async function getGoalWithMilestones(id) {
  const goal = await goalRepo.getGoal(id)
  if (!goal) return null
  return { ...goal, milestones: await goalRepo.getMilestones(id) }
}

async function syncGoalReminder(goal) {
  if (!goal || !goal.reminder_at || goal.status !== 'active') {
    if (goal) await cancelRecord('goal', goal.id)
    return
  }
  const excerpt = stripHtml(goal.description || '').slice(0, 90)
  await scheduleNotification({
    module: 'goal',
    recordId: goal.id,
    title: `Goal: ${goal.title}`,
    body: excerpt || 'A gentle nudge toward your goal.',
    at: goal.reminder_at
  })
}

async function awardGoalCompletion(goal, previousStatus) {
  if (!goal || !settingsRef().gamification) return
  const input = {
    activityType: 'goal_completed',
    sourceType: 'goal',
    sourceId: goal.id,
    title: `Goal: ${goal.title}`
  }
  if (goal.status === 'completed') {
    if (previousStatus !== 'completed') uiRef().notify(`Goal complete: ${goal.title} 🎉`, 'success', 3400)
    await trackActivity(input)
  } else {
    await revokeActivity(input)
  }
}

export async function recalculateGoal(goalId, { notify = false } = {}) {
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) return null
  const milestones = await goalRepo.getMilestones(goalId)
  const computed = progressFromMilestones(milestones)
  if (computed === null) return goal

  const patch = { progress: computed }
  let nextStatus = goal.status
  if (computed >= 100 && goal.status === 'active') nextStatus = 'completed'
  if (computed < 100 && goal.status === 'completed') nextStatus = 'active'
  if (nextStatus !== goal.status) patch.status = nextStatus

  await goalRepo.updateGoal(goalId, patch)
  const updated = await goalRepo.getGoal(goalId)
  if (Number(goal.status) !== Number(updated.status) && nextStatus === 'completed') {
    await awardGoalCompletion(updated, goal.status)
  }
  if (nextStatus !== 'active') await cancelRecord('goal', goalId)
  else if (goal.status !== 'active') await syncGoalReminder(updated)

  if (settingsRef().gamification) await evaluateAchievements()
  await refreshRoadmapReminders(goalId)
  if (notify) uiRef().bump()
  return updated
}

export async function saveGoal(form, { id = null } = {}) {
  const existing = id ? await goalRepo.getGoal(id) : null
  if (id && !existing) throw new Error('Goal not found.')

  const title = String(form.title || '').trim()
  if (!title) throw new Error('Goal title is required.')
  const goalType = GOAL_TYPES.includes(form.goal_type) ? form.goal_type : 'short'
  const targetDate = form.target_date || null
  if (targetDate && !isValidISO(targetDate)) throw new Error('Choose a valid target date.')
  const reminderAt = form.reminder_at || null
  if (reminderAt && !parseLocalDateTime(reminderAt)) throw new Error('Choose a valid reminder time.')
  const startDate = form.start_date || null
  if (startDate && !isValidISO(startDate)) throw new Error('Choose a valid start date.')
  if (startDate && targetDate && targetDate < startDate) throw new Error('The target date cannot be before the start date.')
  const priority = GOAL_PRIORITIES.includes(form.priority) ? form.priority : (existing?.priority || 'medium')
  let lifeAreaId = existing?.life_area_id ?? null
  if (form.life_area_id !== undefined) {
    lifeAreaId = form.life_area_id ? Number(form.life_area_id) : null
    if (lifeAreaId) {
      const area = await getLifeArea(lifeAreaId)
      if (!area) throw new Error('That life area no longer exists.')
    }
  }

  let status = GOAL_STATUSES.includes(form.status) ? form.status : (existing?.status || 'active')
  const milestones = existing ? await goalRepo.getMilestones(id) : []
  let progress = milestones.length
    ? progressFromMilestones(milestones)
    : Math.round(clamp(Number(form.progress) || 0, 0, 100))
  if (!milestones.length && status === 'active' && progress >= 100) status = 'completed'

  const payload = {
    title,
    description: String(form.description ?? existing?.description ?? '').trim(),
    category: String(form.category || existing?.category || 'Personal').trim() || 'Personal',
    goal_type: goalType,
    target_date: targetDate,
    progress,
    status,
    image: form.image ?? existing?.image ?? '',
    color: form.color || existing?.color || '#DCD2FF',
    reminder_at: reminderAt,
    life_area_id: lifeAreaId,
    priority,
    is_on_hold: form.is_on_hold !== undefined ? (form.is_on_hold ? 1 : 0) : (Number(existing?.is_on_hold) ? 1 : 0),
    start_date: startDate ?? existing?.start_date ?? null
  }

  let goalId
  if (existing) {
    await goalRepo.updateGoal(id, payload)
    goalId = id
  } else {
    goalId = await goalRepo.createGoal(payload)
  }

  const saved = await goalRepo.getGoal(goalId)
  await awardGoalCompletion(saved, existing?.status)
  await syncGoalReminder(saved)
  await refreshRoadmapReminders(goalId)
  if (settingsRef().gamification) await evaluateAchievements()

  uiRef().notify(existing ? 'Goal updated' : 'Goal created')
  uiRef().bump()
  return goalId
}

export async function addGoalMilestone(goalId, titleOrForm, dueDate = null, extra = {}) {
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) throw new Error('Goal not found.')
  const form = titleOrForm && typeof titleOrForm === 'object'
    ? titleOrForm
    : { title: titleOrForm, due_date: dueDate, ...extra }
  const clean = String(form.title || '').trim()
  if (!clean) throw new Error('Milestone title is required.')
  const due = form.due_date || null
  if (due && !isValidISO(due)) throw new Error('Choose a valid milestone date.')
  const existing = await goalRepo.getMilestones(goalId)
  await goalRepo.addMilestone(goalId, {
    title: clean,
    due_date: due,
    description: form.description || '',
    notes: form.notes || '',
    sort_order: existing.length,
    is_done: 0
  })
  await recalculateGoal(goalId, { notify: true })
  uiRef().notify('Milestone added')
  uiRef().bump()
}

export async function updateGoalMilestone(milestoneId, form = {}) {
  const milestone = await goalRepo.getMilestone(milestoneId)
  if (!milestone) throw new Error('Milestone not found.')
  const title = String(form.title ?? milestone.title ?? '').trim()
  if (!title) throw new Error('Milestone title is required.')
  const due = form.due_date !== undefined ? (form.due_date || null) : milestone.due_date
  if (due && !isValidISO(due)) throw new Error('Choose a valid milestone date.')
  await goalRepo.updateMilestone(milestoneId, {
    title,
    description: form.description !== undefined ? String(form.description || '').trim() : milestone.description,
    notes: form.notes !== undefined ? String(form.notes || '').trim() : milestone.notes,
    due_date: due
  })
  await recalculateGoal(milestone.goal_id, { notify: true })
  uiRef().notify('Milestone updated')
  uiRef().bump()
}

export async function reorderGoalMilestones(goalId, orderedIds = []) {
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) throw new Error('Goal not found.')
  const existing = await goalRepo.getMilestones(goalId)
  const validIds = new Set(existing.map(item => Number(item.id)))
  const ids = orderedIds.map(Number).filter(id => validIds.has(id))
  if (ids.length !== existing.length) throw new Error('Milestone order is out of date. Reload and try again.')
  await goalRepo.reorderMilestones(ids)
  uiRef().bump()
}

export async function toggleGoalMilestone(milestoneId) {
  const milestone = await goalRepo.getMilestone(milestoneId)
  if (!milestone) throw new Error('Milestone not found.')
  const nextDone = !Number(milestone.is_done)
  await goalRepo.updateMilestone(milestoneId, {
    is_done: nextDone ? 1 : 0,
    completed_at: nextDone ? new Date().toISOString() : null
  })
  const input = {
    activityType: 'goal_milestone_completed',
    sourceType: 'milestone',
    sourceId: milestoneId,
    title: `Milestone: ${milestone.title}`
  }
  if (nextDone) await trackActivity(input)
  else await revokeActivity(input)
  await recalculateGoal(milestone.goal_id, { notify: true })
}

export async function deleteGoalMilestone(milestoneId) {
  const milestone = await goalRepo.getMilestone(milestoneId)
  if (!milestone) return
  try {
    await cancelMilestoneReminders(milestoneId)
  } catch (error) {
    console.warn('[Dawn Planner] Milestone reminder cleanup skipped:', error)
  }
  await revokeActivity({
    activityType: 'goal_milestone_completed',
    sourceType: 'milestone',
    sourceId: milestoneId
  })
  await goalRepo.deleteMilestone(milestoneId)
  await recalculateGoal(milestone.goal_id, { notify: true })
}

export async function updateGoalProgress(goalId, progress) {
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) throw new Error('Goal not found.')
  const milestones = await goalRepo.getMilestones(goalId)
  if (milestones.length) {
    throw new Error('This goal tracks progress through its milestones.')
  }
  const value = Math.round(clamp(Number(progress) || 0, 0, 100))
  let status = goal.status === 'archived' ? 'archived' : (value >= 100 ? 'completed' : 'active')
  await goalRepo.updateGoal(goalId, { progress: value, status })
  const updated = await goalRepo.getGoal(goalId)
  await awardGoalCompletion(updated, goal.status)
  await syncGoalReminder(updated)
  await refreshRoadmapReminders(goalId)
  if (settingsRef().gamification) await evaluateAchievements()
  uiRef().bump()
  return updated
}

export async function setGoalStatus(goalId, status) {
  if (!GOAL_STATUSES.includes(status)) throw new Error('Invalid goal status.')
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) throw new Error('Goal not found.')
  const patch = { status }
  if (status === 'completed') patch.progress = 100
  if (status === 'active' && Number(goal.progress) >= 100) patch.progress = 0
  await goalRepo.updateGoal(goalId, patch)
  const updated = await goalRepo.getGoal(goalId)
  await awardGoalCompletion(updated, goal.status)
  await syncGoalReminder(updated)
  await refreshRoadmapReminders(goalId)
  if (settingsRef().gamification) await evaluateAchievements()
  uiRef().notify(status === 'completed' ? 'Goal moved to your archive' : status === 'active' ? 'Goal reopened' : 'Goal updated', 'info')
  uiRef().bump()
  return updated
}

export async function deleteGoalById(goalId) {
  await cancelRecord('goal', goalId)
  try {
    await cancelRoadmapRemindersForGoal(goalId)
  } catch (error) {
    console.warn('[Dawn Planner] Roadmap reminder cleanup skipped:', error)
  }
  try {
    const milestones = await goalRepo.getMilestones(goalId)
    for (const milestone of milestones || []) {
      await revokeActivity({
        activityType: 'goal_milestone_completed',
        sourceType: 'milestone',
        sourceId: milestone.id
      })
    }
  } catch {
    // Best-effort activity cleanup.
  }
  await revokeActivity({
    activityType: 'goal_completed',
    sourceType: 'goal',
    sourceId: goalId
  })
  await goalRepo.deleteGoal(goalId)
  uiRef().notify('Goal deleted', 'info')
  uiRef().bump()
}
