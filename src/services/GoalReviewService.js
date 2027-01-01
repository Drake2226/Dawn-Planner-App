import * as reviewRepo from 'src/database/repositories/goalReviewRepository'
import * as goalRepo from 'src/database/repositories/goalRepository'
import * as lifeAreaRepo from 'src/database/repositories/lifeAreaRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { saveGoal, setGoalStatus } from 'src/services/GoalService'
import { syncReviewScheduleReminder } from 'src/services/GrowthReminderService'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { todayISO } from 'src/utils/dates'
import {
  GOAL_PRIORITIES,
  REVIEW_QUESTIONS,
  REVIEW_TYPES,
  REVIEW_TYPE_LABELS,
  latestReview,
  nextReviewDate,
  reviewInsights,
  reviewPeriodFor,
  summarizeGrowthSnapshot
} from 'src/utils/growth'

const TYPE_VALUES = REVIEW_TYPES.map(item => item.value)

function uiRef() {
  return useUiStore(piniaInstance)
}

function cleanTime(value) {
  const match = String(value || '').match(/^(\d{2}):(\d{2})$/)
  if (!match) return '09:00'
  return `${String(Math.min(23, Number(match[1]))).padStart(2, '0')}:${String(Math.min(59, Number(match[2]))).padStart(2, '0')}`
}

async function liveGrowthData() {
  const [liveGoals, archivedGoals, milestones, tasks, areas, assessments] = await Promise.all([
    goalRepo.listGoals(),
    goalRepo.listGoals({ status: 'archived' }),
    goalRepo.getAllMilestones(),
    taskRepo.listAllTasks(),
    lifeAreaRepo.listLifeAreas(),
    lifeAreaRepo.listAssessments()
  ])
  return {
    goals: [...liveGoals, ...archivedGoals],
    milestones,
    tasks,
    areas,
    assessments
  }
}

async function reviewsWithSnapshots({ status = '' } = {}) {
  const reviews = await reviewRepo.listReviews({ status })
  const result = []
  for (const review of reviews) {
    const snapshotRows = await reviewRepo.listSnapshots(review.id)
    const snapshots = {}
    for (const row of snapshotRows) {
      try {
        snapshots[row.snapshot_type] = JSON.parse(row.data || '{}')
      } catch {
        snapshots[row.snapshot_type] = null
      }
    }
    result.push({ ...review, snapshots })
  }
  return result
}

export async function startReview({ review_type = 'monthly', review_date = todayISO(), period_start = null, period_end = null, title = '' } = {}) {
  if (!TYPE_VALUES.includes(review_type)) throw new Error('Choose a valid review type.')
  const period = reviewPeriodFor(review_type, review_date, { startISO: period_start, endISO: period_end })
  if (period.start > period.end) throw new Error('The review period start must come before its end.')
  const label = REVIEW_TYPE_LABELS[review_type] || 'Goal'
  const defaultTitle = `${label} review · ${period.start} to ${period.end}`
  const reviewId = await reviewRepo.createReview({
    review_type,
    title: String(title || '').trim() || defaultTitle,
    period_start: period.start,
    period_end: period.end,
    review_date,
    questions: REVIEW_QUESTIONS
  })
  uiRef().notify('Review draft started')
  uiRef().bump()
  return reviewId
}

export async function saveReviewDraft(reviewId, answers = []) {
  const review = await reviewRepo.getReview(reviewId)
  if (!review) throw new Error('Review not found.')
  if (review.status !== 'draft') throw new Error('Completed reviews are kept as a historical record and cannot be changed.')
  await reviewRepo.saveResponses(reviewId, Array.isArray(answers) ? answers : [])
  uiRef().notify('Draft saved')
  uiRef().bump()
}

export async function completeReview(reviewId, answers = []) {
  const review = await reviewRepo.getReview(reviewId)
  if (!review) throw new Error('Review not found.')
  if (review.status === 'completed') throw new Error('This review is already complete.')
  await reviewRepo.saveResponses(reviewId, Array.isArray(answers) ? answers : [])
  const data = await liveGrowthData()
  const snapshot = summarizeGrowthSnapshot({
    goals: data.goals,
    milestones: data.milestones,
    tasks: data.tasks,
    areas: data.areas,
    assessments: data.assessments,
    today: todayISO()
  })
  await reviewRepo.createSnapshot(reviewId, 'stats', snapshot.stats)
  await reviewRepo.createSnapshot(reviewId, 'goals', snapshot.goals)
  await reviewRepo.createSnapshot(reviewId, 'milestones', snapshot.milestones)
  await reviewRepo.createSnapshot(reviewId, 'life_areas', snapshot.life_areas)
  await reviewRepo.updateReview(reviewId, {
    status: 'completed',
    completed_at: new Date().toISOString()
  })
  await syncReviewScheduleReminder()
  await trackActivity({
    activityType: 'goal_review_completed',
    sourceType: 'goal_review',
    sourceId: reviewId,
    title: `Review: ${review.title || 'Goal review'}`
  })
  await evaluateAchievements()
  uiRef().notify('Goal review completed')
  uiRef().bump()
  return reviewId
}

export async function deleteReview(reviewId) {
  const review = await reviewRepo.getReview(reviewId)
  if (!review) return
  await reviewRepo.deleteReview(reviewId)
  await revokeActivity({
    activityType: 'goal_review_completed',
    sourceType: 'goal_review',
    sourceId: reviewId
  })
  await syncReviewScheduleReminder()
  uiRef().notify('Review deleted', 'info')
  uiRef().bump()
}

export async function getReviewDetail(reviewId) {
  const review = await reviewRepo.getReview(reviewId)
  if (!review) return null
  const [responses, snapshotRows] = await Promise.all([
    reviewRepo.listResponses(reviewId),
    reviewRepo.listSnapshots(reviewId)
  ])
  const snapshots = {}
  for (const row of snapshotRows) {
    try {
      snapshots[row.snapshot_type] = JSON.parse(row.data || '{}')
    } catch {
      snapshots[row.snapshot_type] = null
    }
  }
  return { review, responses, snapshots }
}

export async function listReviewHistory() {
  const reviews = await reviewsWithSnapshots()
  return reviews.map(review => ({
    ...review,
    stats: review.snapshots?.stats || null
  }))
}

export async function getLatestCompletedReview() {
  const reviews = await reviewsWithSnapshots({ status: 'completed' })
  const latest = latestReview(reviews)
  return latest || null
}

export async function getReviewSchedule() {
  const schedule = await reviewRepo.ensureSchedule()
  const completed = await reviewRepo.listReviews({ status: 'completed' })
  const lastDate = completed
    .map(review => review.review_date || review.period_end)
    .sort((a, b) => String(b).localeCompare(String(a)))[0] || null
  return {
    ...schedule,
    last_completed_date: lastDate,
    next_date: nextReviewDate(lastDate, schedule.review_type, schedule.interval_days)
  }
}

export async function saveReviewSchedule(form = {}) {
  const existing = await reviewRepo.ensureSchedule()
  const reviewType = TYPE_VALUES.includes(form.review_type) ? form.review_type : existing.review_type
  const intervalDays = Math.min(3650, Math.max(1, Math.round(Number(form.interval_days ?? existing.interval_days) || 30)))
  const reminderTime = cleanTime(form.reminder_time ?? existing.reminder_time)
  const enabled = form.is_enabled !== undefined ? Boolean(form.is_enabled) : Boolean(Number(existing.is_enabled))
  await reviewRepo.updateSchedule(existing.id, {
    review_type: reviewType,
    interval_days: intervalDays,
    reminder_time: reminderTime,
    is_enabled: enabled ? 1 : 0
  })
  const updated = await reviewRepo.getSchedule(existing.id)
  await syncReviewScheduleReminder(updated)
  uiRef().notify('Review schedule saved')
  uiRef().bump()
  return getReviewSchedule()
}

// Goal adjustments made during a review. Uses the shared goal service so
// progress, reminders and roadmap status stay consistent.
export async function adjustGoalFromReview(goalId, action, payload = {}) {
  const goal = await goalRepo.getGoal(goalId)
  if (!goal) throw new Error('Goal not found.')
  if (!['keep', 'target_date', 'priority', 'hold', 'reactivate', 'complete', 'reopen', 'archive'].includes(action)) {
    throw new Error('Unknown goal action.')
  }
  if (action === 'keep') return goal
  if (action === 'target_date') {
    await saveGoal({ ...goal, target_date: payload.target_date || null }, { id: goal.id })
  } else if (action === 'priority') {
    if (!GOAL_PRIORITIES.some(item => item.value === payload.priority)) throw new Error('Choose a valid priority.')
    await saveGoal({ ...goal, priority: payload.priority }, { id: goal.id })
  } else if (action === 'hold' || action === 'reactivate') {
    await saveGoal({ ...goal, is_on_hold: action === 'hold' ? 1 : 0 }, { id: goal.id })
  } else if (action === 'complete') {
    await setGoalStatus(goal.id, 'completed')
  } else if (action === 'reopen') {
    await setGoalStatus(goal.id, 'active')
  } else if (action === 'archive') {
    await setGoalStatus(goal.id, 'archived')
  }
  return goalRepo.getGoal(goalId)
}

export async function getReviewDashboard() {
  const [data, completedReviews, schedule, allReviews] = await Promise.all([
    liveGrowthData(),
    reviewsWithSnapshots({ status: 'completed' }),
    getReviewSchedule(),
    reviewRepo.listReviews()
  ])
  const snapshot = summarizeGrowthSnapshot({
    goals: data.goals,
    milestones: data.milestones,
    tasks: data.tasks,
    areas: data.areas,
    assessments: data.assessments,
    today: todayISO()
  })
  const insights = reviewInsights(completedReviews, data.areas, data.goals)
  return {
    stats: snapshot.stats,
    goals: data.goals,
    milestones: data.milestones,
    lifeAreas: data.areas,
    latestReview: latestReview(completedReviews),
    nextReview: schedule.next_date,
    schedule,
    draftCount: allReviews.filter(review => review.status === 'draft').length,
    completedCount: completedReviews.length,
    insights,
    snapshot
  }
}
