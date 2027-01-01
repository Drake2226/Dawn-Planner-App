import * as roadmapRepo from 'src/database/repositories/roadmapRepository'
import * as goalRepo from 'src/database/repositories/goalRepository'
import * as reviewRepo from 'src/database/repositories/goalReviewRepository'
import {
  cancelRecord,
  cancelRecordsInRange,
  scheduleNotification
} from 'src/services/NotificationService'
import { combineDateTime, isValidISO } from 'src/utils/dates'
import { nextReviewDate, REVIEW_TYPE_LABELS } from 'src/utils/growth'

const ROADMAP_MODULE = 'roadmap'
const REVIEW_MODULE = 'goalReview'
const UPCOMING_SLOT = 0
const OVERDUE_SLOT = 1

function reminderRecordId(milestoneId, slot) {
  return Number(milestoneId) * 10 + slot
}

function cleanTime(value) {
  const match = String(value || '').match(/^(\d{2}):(\d{2})$/)
  return match ? `${match[1]}:${match[2]}` : '09:00'
}

function futureOrSoon(at) {
  const start = new Date(at)
  if (Number.isNaN(start.getTime())) return null
  if (start.getTime() > Date.now()) return start
  return new Date(Date.now() + 5 * 60 * 1000)
}

async function syncMilestoneReminders(goal, roadmap, milestones = []) {
  if (!goal || !roadmap) return
  const enabled = Number(roadmap.reminder_enabled) !== 0
  const time = cleanTime(roadmap.reminder_time)
  const daysBefore = Math.max(0, Number(roadmap.reminder_days_before) || 0)

  for (const milestone of milestones) {
    const upcomingId = reminderRecordId(milestone.id, UPCOMING_SLOT)
    const overdueId = reminderRecordId(milestone.id, OVERDUE_SLOT)
    if (!enabled || Number(milestone.is_done) === 1 || !isValidISO(milestone.due_date)) {
      await cancelRecord(ROADMAP_MODULE, upcomingId)
      await cancelRecord(ROADMAP_MODULE, overdueId)
      continue
    }
    const upcomingDate = new Date(`${milestone.due_date}T00:00:00`)
    upcomingDate.setDate(upcomingDate.getDate() - daysBefore)
    const upcomingISO = `${upcomingDate.getFullYear()}-${String(upcomingDate.getMonth() + 1).padStart(2, '0')}-${String(upcomingDate.getDate()).padStart(2, '0')}`
    const upcomingAt = combineDateTime(upcomingISO, time)
    if (new Date(upcomingAt).getTime() > Date.now()) {
      await scheduleNotification({
        module: ROADMAP_MODULE,
        recordId: upcomingId,
        title: `Milestone: ${milestone.title}`,
        body: `${goal.title} · due ${milestone.due_date}`,
        at: upcomingAt,
        requestPermission: false
      })
    } else {
      await cancelRecord(ROADMAP_MODULE, upcomingId)
    }

    const overdueISO = new Date(`${milestone.due_date}T00:00:00`)
    overdueISO.setDate(overdueISO.getDate() + 1)
    const overdueDate = `${overdueISO.getFullYear()}-${String(overdueISO.getMonth() + 1).padStart(2, '0')}-${String(overdueISO.getDate()).padStart(2, '0')}`
    const overdueAt = futureOrSoon(combineDateTime(overdueISO, time))
    await scheduleNotification({
      module: ROADMAP_MODULE,
      recordId: overdueId,
      title: `Overdue milestone: ${milestone.title}`,
      body: `${goal.title} · was due ${milestone.due_date}`,
      at: overdueAt,
      requestPermission: false
    })
  }

  // Goal deadline reminder from the roadmap target date (or the goal target date).
  const deadlineRecordId = -Number(goal.id)
  const targetDate = roadmap.target_date || goal.target_date
  const status = String(roadmap.status || '')
  if (!enabled || !isValidISO(targetDate) || status === 'completed' || status === 'cancelled' || goal.status !== 'active') {
    await cancelRecord(ROADMAP_MODULE, deadlineRecordId)
    return
  }
  const at = combineDateTime(targetDate, time)
  if (new Date(at).getTime() > Date.now()) {
    await scheduleNotification({
      module: ROADMAP_MODULE,
      recordId: deadlineRecordId,
      title: `Goal deadline: ${goal.title}`,
      body: roadmap.title || 'Your target date is coming up.',
      at,
      requestPermission: false
    })
  } else {
    await cancelRecord(ROADMAP_MODULE, deadlineRecordId)
  }
}

export async function syncRoadmapReminders(goalId) {
  if (!goalId) return
  const goal = await goalRepo.getGoal(goalId)
  const roadmap = await roadmapRepo.getRoadmapByGoal(goalId)
  if (!goal || !roadmap) return
  const milestones = await goalRepo.getMilestones(goalId)
  await syncMilestoneReminders(goal, roadmap, milestones)
}

export async function cancelMilestoneReminders(milestoneId) {
  if (!milestoneId) return
  await cancelRecordsInRange(
    ROADMAP_MODULE,
    reminderRecordId(milestoneId, 0),
    reminderRecordId(milestoneId, 9)
  )
}

export async function cancelRoadmapRemindersForGoal(goalId) {
  if (!goalId) return
  const milestones = await goalRepo.getMilestones(goalId)
  for (const milestone of milestones) {
    await cancelMilestoneReminders(milestone.id)
  }
  await cancelRecord(ROADMAP_MODULE, -Number(goalId))
}

export async function syncReviewScheduleReminder(scheduleInput = null) {
  const schedule = scheduleInput || (await reviewRepo.ensureSchedule())
  if (!schedule) return
  if (!Number(schedule.is_enabled)) {
    await cancelRecord(REVIEW_MODULE, schedule.id)
    return
  }
  const completed = await reviewRepo.listReviews({ status: 'completed' })
  const last = completed
    .map(review => review.review_date || review.period_end)
    .sort((a, b) => String(b).localeCompare(String(a)))[0] || null
  const nextDate = nextReviewDate(last, schedule.review_type, schedule.interval_days)
  const at = combineDateTime(nextDate, cleanTime(schedule.reminder_time))
  if (new Date(at).getTime() <= Date.now()) {
    await cancelRecord(REVIEW_MODULE, schedule.id)
    return
  }
  const label = REVIEW_TYPE_LABELS[schedule.review_type] || 'Goal'
  await scheduleNotification({
    module: REVIEW_MODULE,
    recordId: schedule.id,
    title: `${label} goal review`,
    body: 'Take a few minutes to reflect on your goals and life areas.',
    at,
    requestPermission: false
  })
}

export async function syncAllGrowthReminders() {
  const roadmaps = await roadmapRepo.listRoadmaps()
  for (const roadmap of roadmaps) {
    await syncRoadmapReminders(roadmap.goal_id)
  }
  await syncReviewScheduleReminder()
}
