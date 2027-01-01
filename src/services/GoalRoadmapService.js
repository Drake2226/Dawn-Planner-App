import * as roadmapRepo from 'src/database/repositories/roadmapRepository'
import * as goalRepo from 'src/database/repositories/goalRepository'
import * as lifeAreaRepo from 'src/database/repositories/lifeAreaRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import {
  addGoalMilestone,
  deleteGoalMilestone,
  recalculateGoal,
  reorderGoalMilestones,
  toggleGoalMilestone,
  updateGoalMilestone
} from 'src/services/GoalService'
import { deleteTaskById, saveTask, toggleTaskComplete } from 'src/services/TaskService'
import {
  cancelMilestoneReminders,
  cancelRoadmapRemindersForGoal,
  syncRoadmapReminders
} from 'src/services/GrowthReminderService'
import { isValidISO, todayISO } from 'src/utils/dates'
import {
  GOAL_PRIORITIES,
  ROADMAP_STATUSES,
  actionStepStats,
  effectiveRoadmapStatus,
  milestoneState,
  roadmapProgress
} from 'src/utils/growth'

const STATUS_VALUES = ROADMAP_STATUSES.map(item => item.value)

function uiRef() {
  return useUiStore(piniaInstance)
}

function cleanTime(value) {
  const match = String(value || '').match(/^(\d{2}):(\d{2})$/)
  if (!match) return '09:00'
  const hour = Math.min(23, Number(match[1]))
  const minute = Math.min(59, Number(match[2]))
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function actionKey(milestoneId, title) {
  const slug = String(title || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `roadmap:milestone:${milestoneId}:${slug}`
}

async function decorateRoadmap(roadmap, goal, milestones, tasks, areaMap, today = todayISO()) {
  if (!roadmap || !goal) return null
  const milestoneList = milestones.map(milestone => {
    const linked = tasks.filter(task => Number(task.goal_milestone_id) === Number(milestone.id))
    return {
      ...milestone,
      state: milestoneState(milestone, today),
      action_steps: linked,
      action_stats: actionStepStats(linked)
    }
  })
  const progress = roadmapProgress(milestoneList)
  const status = effectiveRoadmapStatus({
    status: roadmap.status,
    startDate: roadmap.start_date || goal.start_date,
    goal,
    milestones: milestoneList,
    today
  })
  return {
    ...roadmap,
    goal_title: goal.title,
    goal_color: goal.color,
    goal_status: goal.status,
    goal_progress: Number(goal.progress) || 0,
    goal_target_date: goal.target_date,
    goal_is_on_hold: Number(goal.is_on_hold) ? 1 : 0,
    life_area_name: areaMap.get(Number(roadmap.life_area_id))?.name || '',
    life_area_color: areaMap.get(Number(roadmap.life_area_id))?.color || '',
    milestones: milestoneList,
    progress,
    effective_status: status
  }
}

export async function listRoadmaps({ today = todayISO() } = {}) {
  const [roadmaps, goals, milestones, areas] = await Promise.all([
    roadmapRepo.listRoadmaps(),
    goalRepo.listGoals(),
    goalRepo.getAllMilestones(),
    lifeAreaRepo.listLifeAreas()
  ])
  const goalMap = new Map(goals.map(goal => [Number(goal.id), goal]))
  const areaMap = new Map(areas.map(area => [Number(area.id), area]))
  const allTasks = await taskRepo.listAllTasks()
  const result = []
  for (const roadmap of roadmaps) {
    const goal = goalMap.get(Number(roadmap.goal_id))
    if (!goal) continue
    const goalMilestones = milestones.filter(item => Number(item.goal_id) === Number(goal.id))
    result.push(await decorateRoadmap(roadmap, goal, goalMilestones, allTasks, areaMap, today))
  }
  return result.sort((a, b) => {
    const order = { in_progress: 0, not_started: 1, on_hold: 2, completed: 3, cancelled: 4 }
    return (order[a.effective_status] ?? 5) - (order[b.effective_status] ?? 5) ||
      String(a.target_date || '9999').localeCompare(String(b.target_date || '9999'))
  })
}

export async function getRoadmapForGoal(goalId, { today = todayISO() } = {}) {
  const [goal, roadmap, milestones, areas, tasks] = await Promise.all([
    goalRepo.getGoal(goalId),
    roadmapRepo.getRoadmapByGoal(goalId),
    goalRepo.getMilestones(goalId),
    lifeAreaRepo.listLifeAreas(),
    roadmapRepo.listGoalTasks(goalId)
  ])
  const milestoneIds = milestones.map(item => Number(item.id))
  const allTasks = [...tasks]
  if (milestoneIds.length) {
    const extra = await roadmapRepo.listMilestoneTasks(milestoneIds)
    for (const task of extra) {
      if (!allTasks.some(item => Number(item.id) === Number(task.id))) allTasks.push(task)
    }
  }
  const areaMap = new Map(areas.map(area => [Number(area.id), area]))
  return {
    goal,
    roadmap: roadmap ? await decorateRoadmap(roadmap, goal, milestones, allTasks, areaMap, today) : null,
    milestones: milestones.map(milestone => {
      const linked = allTasks.filter(task => Number(task.goal_milestone_id) === Number(milestone.id))
      return {
        ...milestone,
        state: milestoneState(milestone, today),
        action_steps: linked,
        action_stats: actionStepStats(linked)
      }
    }),
    areas
  }
}

async function refreshRoadmapStatus(goalId) {
  const [roadmap, goal, milestones] = await Promise.all([
    roadmapRepo.getRoadmapByGoal(goalId),
    goalRepo.getGoal(goalId),
    goalRepo.getMilestones(goalId)
  ])
  if (!roadmap || !goal) return null
  const status = effectiveRoadmapStatus({
    status: roadmap.status,
    startDate: roadmap.start_date || goal.start_date,
    goal,
    milestones
  })
  if (status !== roadmap.status) {
    await roadmapRepo.updateRoadmap(roadmap.id, { status })
  }
  return status
}

export async function saveRoadmap(form = {}, { id = null } = {}) {
  const existing = id ? await roadmapRepo.getRoadmap(id) : null
  if (id && !existing) throw new Error('Roadmap not found.')
  const goalId = Number(existing?.goal_id ?? form.goal_id)
  if (!goalId) throw new Error('Choose a goal for this roadmap.')
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) throw new Error('Goal not found.')
  if (!existing) {
    const duplicate = await roadmapRepo.getRoadmapByGoal(goalId)
    if (duplicate) throw new Error('This goal already has a roadmap. Open it to make changes.')
  }
  const title = String(form.title || existing?.title || goal.title || '').trim()
  if (!title) throw new Error('Roadmap title is required.')
  const startDate = form.start_date !== undefined ? (form.start_date || null) : (existing?.start_date ?? goal.start_date ?? null)
  const targetDate = form.target_date !== undefined ? (form.target_date || null) : (existing?.target_date ?? goal.target_date ?? null)
  if (startDate && !isValidISO(startDate)) throw new Error('Choose a valid start date.')
  if (targetDate && !isValidISO(targetDate)) throw new Error('Choose a valid target date.')
  if (startDate && targetDate && targetDate < startDate) throw new Error('The target date cannot be before the start date.')
  const priority = GOAL_PRIORITIES.some(item => item.value === form.priority)
    ? form.priority
    : (existing?.priority || goal.priority || 'medium')
  const status = STATUS_VALUES.includes(form.status) ? form.status : (existing?.status || 'not_started')
  let lifeAreaId = existing?.life_area_id ?? goal.life_area_id ?? null
  if (form.life_area_id !== undefined) {
    lifeAreaId = form.life_area_id ? Number(form.life_area_id) : null
    if (lifeAreaId) {
      const area = await lifeAreaRepo.getLifeArea(lifeAreaId)
      if (!area) throw new Error('That life area no longer exists.')
    }
  }
  const reminderTime = cleanTime(form.reminder_time ?? existing?.reminder_time)
  const daysBefore = Math.max(0, Math.min(60, Number(form.reminder_days_before ?? existing?.reminder_days_before ?? 1) || 0))
  const reminderEnabled = form.reminder_enabled !== undefined
    ? Boolean(form.reminder_enabled)
    : (existing ? Number(existing.reminder_enabled) !== 0 : true)

  const payload = {
    title,
    description: form.description !== undefined ? String(form.description || '').trim() : (existing?.description || ''),
    start_date: startDate,
    target_date: targetDate,
    priority,
    life_area_id: lifeAreaId,
    status,
    reminder_enabled: reminderEnabled ? 1 : 0,
    reminder_time: reminderTime,
    reminder_days_before: daysBefore
  }

  let roadmapId
  if (existing) {
    await roadmapRepo.updateRoadmap(id, payload)
    roadmapId = id
  } else {
    roadmapId = await roadmapRepo.createRoadmap({ ...payload, goal_id: goalId })
  }

  // Keep the shared goal fields in step with the roadmap plan.
  const goalPatch = {}
  if (form.start_date !== undefined) goalPatch.start_date = startDate
  if (form.priority !== undefined) goalPatch.priority = priority
  if (form.life_area_id !== undefined) goalPatch.life_area_id = lifeAreaId
  if (Object.keys(goalPatch).length) await goalRepo.updateGoal(goalId, goalPatch)

  await refreshRoadmapStatus(goalId)
  await syncRoadmapReminders(goalId)
  uiRef().notify(existing ? 'Roadmap updated' : 'Roadmap created')
  uiRef().bump()
  return roadmapId
}

export async function deleteRoadmap(id) {
  const roadmap = await roadmapRepo.getRoadmap(id)
  if (!roadmap) return
  try {
    await cancelRoadmapRemindersForGoal(roadmap.goal_id)
  } catch (error) {
    console.warn('[Dawn Planner] Roadmap reminders skipped:', error)
  }
  await roadmapRepo.deleteRoadmap(id)
  uiRef().notify('Roadmap deleted. Goal milestones are kept.', 'info')
  uiRef().bump()
}

export async function addRoadmapMilestone(goalId, form) {
  await addGoalMilestone(goalId, form)
  await refreshRoadmapStatus(goalId)
  await syncRoadmapReminders(goalId)
}

export async function updateRoadmapMilestone(milestoneId, form) {
  await updateGoalMilestone(milestoneId, form)
  const milestone = await goalRepo.getMilestone(milestoneId)
  if (milestone) {
    await refreshRoadmapStatus(milestone.goal_id)
    await syncRoadmapReminders(milestone.goal_id)
  }
}

export async function toggleRoadmapMilestone(milestoneId) {
  const milestone = await goalRepo.getMilestone(milestoneId)
  if (!milestone) throw new Error('Milestone not found.')
  await toggleGoalMilestone(milestoneId)
  await refreshRoadmapStatus(milestone.goal_id)
}

export async function deleteRoadmapMilestone(milestoneId) {
  const milestone = await goalRepo.getMilestone(milestoneId)
  if (!milestone) return
  await cancelMilestoneReminders(milestoneId)
  await deleteGoalMilestone(milestoneId)
  await refreshRoadmapStatus(milestone.goal_id)
}

export async function reorderRoadmapMilestones(goalId, orderedIds) {
  await reorderGoalMilestones(goalId, orderedIds)
}

export async function addActionStep(milestoneId, title, { dueDate = null } = {}) {
  const clean = String(title || '').trim()
  if (!clean) throw new Error('Action step text is required.')
  if (clean.length > 140) throw new Error('Keep the action step under 140 characters.')
  const milestone = await goalRepo.getMilestone(milestoneId)
  if (!milestone) throw new Error('Milestone not found.')
  const goal = await goalRepo.getGoal(milestone.goal_id)
  if (!goal) throw new Error('Goal not found.')
  const due = dueDate || milestone.due_date || goal.target_date || todayISO()
  if (!isValidISO(due)) throw new Error('Choose a valid due date for this action step.')
  const key = actionKey(milestoneId, clean)
  const existing = await taskRepo.getTaskByIdempotencyKey(key)
  const taskId = await saveTask(
    {
      title: clean,
      description: `Action step for goal: ${goal.title}`,
      due_date: due,
      priority: goal.priority || 'medium',
      category: 'Personal',
      color: goal.color || '#FFC9B5',
      status: 'pending',
      notes: `Roadmap milestone: ${milestone.title}`,
      goal_id: goal.id,
      goal_milestone_id: milestone.id
    },
    { id: existing?.id ?? null, idempotencyKey: key, dedupeWindowMs: 0 }
  )
  uiRef().notify(existing ? 'Action step already exists' : 'Action step added to tasks')
  uiRef().bump()
  return taskId
}

export async function toggleActionStep(taskId, completed = null) {
  await toggleTaskComplete(taskId, completed)
  uiRef().bump()
}

export async function deleteActionStep(taskId) {
  await deleteTaskById(taskId)
  uiRef().bump()
}

export async function syncRoadmapProgress(goalId) {
  await recalculateGoal(goalId, { notify: false })
  await refreshRoadmapStatus(goalId)
}
