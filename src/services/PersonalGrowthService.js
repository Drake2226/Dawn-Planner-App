import * as goalRepo from 'src/database/repositories/goalRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import * as reviewRepo from 'src/database/repositories/goalReviewRepository'
import { listAchievements } from 'src/database/repositories/gamificationRepository'
import { getLifeAreasDashboard } from 'src/services/LifeAreaService'
import { listRoadmaps } from 'src/services/GoalRoadmapService'
import { getFeaturedBoard } from 'src/services/VisionBoardService'
import { getReviewDashboard } from 'src/services/GoalReviewService'
import {
  recentlyCompletedMilestones,
  upcomingMilestones
} from 'src/utils/growth'
import { combineDateTime, todayISO } from 'src/utils/dates'

function datePartOf(value) {
  return String(value || '').slice(0, 10)
}

export async function getGrowthCalendarItems(rangeStart, rangeEnd) {
  const [goals, milestones] = await Promise.all([
    goalRepo.listGoals(),
    goalRepo.getAllMilestones()
  ])
  const goalMap = new Map(goals.map(goal => [Number(goal.id), goal]))
  const items = []

  for (const milestone of milestones) {
    const goal = goalMap.get(Number(milestone.goal_id))
    if (!goal || !milestone.due_date) continue
    if (milestone.due_date < rangeStart || milestone.due_date > rangeEnd) continue
    items.push({
      key: `milestone-${milestone.id}`,
      item_type: 'milestone',
      id: milestone.id,
      title: `${Number(milestone.is_done) ? 'Milestone done' : 'Milestone'}: ${milestone.title}`,
      start_at: combineDateTime(milestone.due_date, '00:00'),
      end_at: combineDateTime(milestone.due_date, '23:59'),
      all_day: 1,
      date: milestone.due_date,
      category: 'Milestone',
      color: goal.color || '#DCD2FF',
      status: Number(milestone.is_done) ? 'completed' : 'pending',
      conflicts: [],
      source: { goal_id: goal.id, milestone_id: milestone.id, goal_title: goal.title }
    })
  }

  for (const goal of goals) {
    if (!goal.target_date || goal.status !== 'active') continue
    if (goal.target_date < rangeStart || goal.target_date > rangeEnd) continue
    items.push({
      key: `goal-deadline-${goal.id}`,
      item_type: 'goal-deadline',
      id: goal.id,
      title: `Goal deadline: ${goal.title}`,
      start_at: combineDateTime(goal.target_date, '00:00'),
      end_at: combineDateTime(goal.target_date, '23:59'),
      all_day: 1,
      date: goal.target_date,
      category: 'Goal deadline',
      color: goal.color || '#FFC9B5',
      status: goal.status,
      conflicts: [],
      source: { goal_id: goal.id, goal_title: goal.title }
    })
  }

  return items
}

export async function getGrowthDashboard({ today = todayISO() } = {}) {
  const [lifeDashboard, roadmaps, reviewDashboard, featuredBoard, goals, milestones, tasks, achievements] = await Promise.all([
    getLifeAreasDashboard(),
    listRoadmaps({ today }),
    getReviewDashboard(),
    getFeaturedBoard(),
    goalRepo.listGoals(),
    goalRepo.getAllMilestones(),
    taskRepo.listAllTasks(),
    listAchievements()
  ])
  const goalMap = new Map(goals.map(goal => [Number(goal.id), goal]))
  const goalsWithMilestones = goals.map(goal => ({
    ...goal,
    milestones: milestones.filter(item => Number(item.goal_id) === Number(goal.id))
  }))
  const activeGoals = goalsWithMilestones
    .filter(goal => goal.status === 'active')
    .sort((a, b) => {
      if (Number(a.is_on_hold) !== Number(b.is_on_hold)) return Number(a.is_on_hold) - Number(b.is_on_hold)
      return (Number(b.progress) || 0) - (Number(a.progress) || 0) || String(a.target_date || '9999').localeCompare(String(b.target_date || '9999'))
    })
  const liveMilestones = milestones.filter(item => goalMap.has(Number(item.goal_id)))
  const activeRoadmaps = roadmaps.filter(roadmap => !['completed', 'cancelled'].includes(roadmap.effective_status))
  const recentAchievements = achievements
    .filter(item => item.unlocked_at)
    .sort((a, b) => String(b.unlocked_at).localeCompare(String(a.unlocked_at)))
    .slice(0, 3)
  const linkedTasks = tasks.filter(task => task.goal_id && goalMap.has(Number(task.goal_id)))
  return {
    today,
    featuredBoard,
    wheel: lifeDashboard.wheel,
    lifeAreas: lifeDashboard.activeAreas,
    insights: lifeDashboard.insights,
    activeGoals,
    goals: goalsWithMilestones,
    roadmaps,
    activeRoadmaps,
    upcomingMilestones: upcomingMilestones(goals, liveMilestones, today, 45).slice(0, 6),
    recentlyCompletedMilestones: recentlyCompletedMilestones(goals, liveMilestones, 5),
    latestReview: reviewDashboard.latestReview,
    nextReview: reviewDashboard.nextReview,
    reviewSchedule: reviewDashboard.schedule,
    reviewStats: reviewDashboard.stats,
    upcomingReviewDraftCount: reviewDashboard.draftCount,
    linkedTaskStats: {
      total: linkedTasks.filter(task => task.status !== 'cancelled').length,
      completed: linkedTasks.filter(task => task.status === 'completed').length
    },
    recentAchievements,
    counts: {
      goals: goals.length,
      roadmaps: roadmaps.length,
      boards: featuredBoard ? 1 : 0,
      reviews: reviewDashboard.completedCount
    }
  }
}
