// Pure helpers for Batch 5 personal growth. No database or UI imports here,
// so every calculation can be unit tested directly.
import {
  addDays,
  addMonths,
  addYears,
  endOfMonth,
  endOfWeek,
  isValidISO,
  startOfMonth,
  startOfWeek,
  todayISO
} from './dates.js'

export const GOAL_PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' }
]

export const ROADMAP_STATUSES = [
  { value: 'not_started', label: 'Not Started' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' }
]

export const ROADMAP_STATUS_LABELS = Object.fromEntries(ROADMAP_STATUSES.map(item => [item.value, item.label]))

export const VISION_THEMES = [
  { value: 'mint', label: 'Mint', bg: '#E8F6EE', accent: '#B7E4C7' },
  { value: 'peach', label: 'Peach', bg: '#FFEDE4', accent: '#FFC9B5' },
  { value: 'lavender', label: 'Lavender', bg: '#F0EBFF', accent: '#DCD2FF' },
  { value: 'sky', label: 'Sky', bg: '#E7F2FF', accent: '#C9E1FA' },
  { value: 'butter', label: 'Butter', bg: '#FFF6DB', accent: '#FFE8A8' },
  { value: 'rose', label: 'Rose', bg: '#FCEDF2', accent: '#F5C9D9' },
  { value: 'dusk', label: 'Dusk', bg: '#EEEAF3', accent: '#C9BFD9' }
]

export const VISION_THEME_MAP = Object.fromEntries(VISION_THEMES.map(item => [item.value, item]))

export const VISION_ITEM_TYPES = [
  { value: 'image', label: 'Image' },
  { value: 'quote', label: 'Quote' },
  { value: 'note', label: 'Note' },
  { value: 'affirmation', label: 'Affirmation' },
  { value: 'goal', label: 'Goal' },
  { value: 'milestone', label: 'Milestone' }
]

export const VISION_ITEM_TYPE_LABELS = Object.fromEntries(VISION_ITEM_TYPES.map(item => [item.value, item.label]))

export const VISION_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' }
]

export const REVIEW_TYPES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'custom', label: 'Custom' }
]

export const REVIEW_TYPE_LABELS = Object.fromEntries(REVIEW_TYPES.map(item => [item.value, item.label]))

export const REVIEW_QUESTIONS = [
  { key: 'progress', text: 'What progress have I made toward my goals?' },
  { key: 'proud', text: 'What achievements am I most proud of?' },
  { key: 'challenges', text: 'What challenges did I encounter?' },
  { key: 'blockers', text: 'What prevented me from making progress?' },
  { key: 'learned', text: 'What did I learn during this period?' },
  { key: 'attention', text: 'Which goals need more attention?' },
  { key: 'deadlines', text: 'Do I need to adjust any deadlines?' },
  { key: 'priorities', text: 'What should I prioritize in the next review period?' }
]

export const LIFE_AREA_ICONS = [
  'heart-pulse', 'briefcase', 'piggy-bank', 'users', 'sprout', 'brain', 'palette', 'home',
  'dumbbell', 'book-open', 'sun', 'moon', 'leaf', 'music', 'coffee', 'star', 'compass', 'shield'
]

// ---------- Life Areas ----------

export function normalizeRating(value) {
  const number = Math.round(Number(value))
  if (!Number.isFinite(number) || number < 1 || number > 10) return null
  return number
}

export function sortAssessments(assessments = []) {
  return [...assessments].sort((a, b) => {
    const byDate = String(a.assessed_at || '').localeCompare(String(b.assessed_at || ''))
    return byDate || Number(a.id || 0) - Number(b.id || 0)
  })
}

// Latest assessment for every area using only records on or before `asOf`.
export function latestAssessments(assessments = [], asOf = null) {
  const map = new Map()
  for (const item of sortAssessments(assessments)) {
    if (asOf && String(item.assessed_at || '') > String(asOf)) continue
    map.set(Number(item.life_area_id), item)
  }
  return map
}

export function previousAssessment(assessments = [], areaId, currentAssessment = null) {
  const list = sortAssessments(assessments).filter(item => Number(item.life_area_id) === Number(areaId))
  if (!list.length) return null
  if (!currentAssessment) return list[list.length - 2] || null
  const index = list.findIndex(item => Number(item.id) === Number(currentAssessment.id))
  if (index > 0) return list[index - 1]
  return null
}

export function assessmentDates(assessments = []) {
  const dates = new Set()
  for (const item of assessments) {
    if (item.assessed_at) dates.add(String(item.assessed_at))
  }
  return [...dates].sort((a, b) => b.localeCompare(a))
}

// Wheel data: one entry per active area with its current rating (or null).
export function balanceWheelData(areas = [], assessments = [], asOf = null) {
  const activeAreas = areas.filter(area => !Number(area.is_archived))
  const byArea = new Map()
  for (const item of sortAssessments(assessments)) {
    if (asOf && String(item.assessed_at || '') > String(asOf)) continue
    const key = Number(item.life_area_id)
    if (!byArea.has(key)) byArea.set(key, [])
    byArea.get(key).push(item)
  }
  const points = activeAreas.map(area => {
    const history = byArea.get(Number(area.id)) || []
    const current = history[history.length - 1] || null
    const prev = history[history.length - 2] || null
    const rating = current ? normalizeRating(current.rating) : null
    const previousRating = prev ? normalizeRating(prev.rating) : null
    return {
      id: area.id,
      name: area.name,
      icon: area.icon,
      color: area.color,
      rating,
      note: current?.note || '',
      assessed_at: current?.assessed_at || null,
      previous_rating: previousRating,
      delta: rating !== null && previousRating !== null ? rating - previousRating : null
    }
  })
  const rated = points.filter(point => point.rating !== null)
  const average = rated.length
    ? Math.round((rated.reduce((sum, point) => sum + point.rating, 0) / rated.length) * 10) / 10
    : null
  return { points, ratedCount: rated.length, average }
}

export function lifeAreaInsights(areas = [], assessments = [], asOf = null) {
  const wheel = balanceWheelData(areas, assessments, asOf)
  const rated = wheel.points.filter(point => point.rating !== null)
  const highest = rated.length ? [...rated].sort((a, b) => b.rating - a.rating)[0] : null
  const lowest = rated.length ? [...rated].sort((a, b) => a.rating - b.rating)[0] : null
  const improved = wheel.points
    .filter(point => point.delta !== null && point.delta > 0)
    .sort((a, b) => b.delta - a.delta)
  const declined = wheel.points
    .filter(point => point.delta !== null && point.delta < 0)
    .sort((a, b) => a.delta - b.delta)
  const needsAttention = wheel.points
    .filter(point => point.rating === null || point.rating <= 5 || (point.delta !== null && point.delta < 0))
    .sort((a, b) => {
      if (a.rating === null && b.rating !== null) return -1
      if (a.rating !== null && b.rating === null) return 1
      return (a.rating ?? 0) - (b.rating ?? 0)
    })
  return { highest, lowest, improved, declined, needsAttention, average: wheel.average, ratedCount: wheel.ratedCount }
}

export function areaGoalStats(goals = [], areaId) {
  const linked = goals.filter(goal => Number(goal.life_area_id) === Number(areaId) && goal.status !== 'archived')
  const active = linked.filter(goal => goal.status === 'active')
  const completed = linked.filter(goal => goal.status === 'completed')
  const averageProgress = active.length
    ? Math.round(active.reduce((sum, goal) => sum + (Number(goal.progress) || 0), 0) / active.length)
    : (completed.length ? 100 : 0)
  return { total: linked.length, active: active.length, completed: completed.length, averageProgress }
}

// ---------- Goal Roadmaps ----------

export function milestoneProgress(milestones = []) {
  if (!milestones.length) return null
  const done = milestones.filter(item => Number(item.is_done) === 1).length
  return Math.round((done / milestones.length) * 100)
}

export function roadmapProgress(milestones = []) {
  const total = milestones.length
  const done = milestones.filter(item => Number(item.is_done) === 1).length
  return { total, done, remaining: total - done, percent: total ? Math.round((done / total) * 100) : null }
}

export function actionStepStats(tasks = []) {
  const active = tasks.filter(task => task.status !== 'cancelled')
  const completed = active.filter(task => task.status === 'completed').length
  return {
    total: active.length,
    completed,
    remaining: active.length - completed,
    percent: active.length ? Math.round((completed / active.length) * 100) : null
  }
}

// Status is derived from the goal, milestones and manual hold/cancel flags.
export function effectiveRoadmapStatus({ status, startDate, goal, milestones = [], today = todayISO() } = {}) {
  const goalStatus = goal?.status || 'active'
  if (status === 'cancelled' || goalStatus === 'archived') return 'cancelled'
  if (status === 'completed' || goalStatus === 'completed') return 'completed'
  if (milestones.length && milestones.every(item => Number(item.is_done) === 1)) return 'completed'
  if (status === 'on_hold' || Number(goal?.is_on_hold)) return 'on_hold'
  const anyDone = milestones.some(item => Number(item.is_done) === 1)
  const started = Boolean(status === 'in_progress' || anyDone || (startDate && String(startDate) <= String(today)))
  return started ? 'in_progress' : 'not_started'
}

export function milestoneState(milestone, today = todayISO()) {
  if (Number(milestone.is_done) === 1) return 'completed'
  if (!milestone.due_date) return 'none'
  if (String(milestone.due_date) < String(today)) return 'overdue'
  return 'upcoming'
}

export function collectMilestones(goals = [], milestones = []) {
  const goalMap = new Map(goals.map(goal => [Number(goal.id), goal]))
  return milestones
    .map(milestone => {
      const goal = goalMap.get(Number(milestone.goal_id)) || null
      return { ...milestone, goal_title: goal?.title || 'Goal', goal_color: goal?.color || '#DCD2FF' }
    })
    .filter(milestone => goalMap.has(Number(milestone.goal_id)) && goalMap.get(Number(milestone.goal_id)).status !== 'archived')
}

export function upcomingMilestones(goals = [], milestones = [], today = todayISO(), days = 30) {
  const end = addDays(today, days)
  return collectMilestones(goals, milestones)
    .filter(item => Number(item.is_done) !== 1 && item.due_date && item.due_date >= today && item.due_date <= end)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || Number(a.sort_order) - Number(b.sort_order))
}

export function overdueMilestones(goals = [], milestones = [], today = todayISO()) {
  return collectMilestones(goals, milestones)
    .filter(item => Number(item.is_done) !== 1 && item.due_date && item.due_date < today)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
}

export function recentlyCompletedMilestones(goals = [], milestones = [], limit = 5) {
  return collectMilestones(goals, milestones)
    .filter(item => Number(item.is_done) === 1)
    .sort((a, b) => String(b.completed_at || b.updated_at || '').localeCompare(String(a.completed_at || a.updated_at || '')))
    .slice(0, limit)
}

// ---------- Goal Reviews ----------

export function reviewPeriodFor(type, dateISO = todayISO(), { intervalDays = 30, startISO = null, endISO = null, weekStart = 1 } = {}) {
  const date = isValidISO(dateISO) ? dateISO : todayISO()
  if (type === 'custom') {
    const start = isValidISO(startISO) ? startISO : date
    const end = isValidISO(endISO) ? endISO : start
    return { start: start <= end ? start : end, end: start <= end ? end : start }
  }
  if (type === 'weekly') {
    return { start: startOfWeek(date, weekStart), end: endOfWeek(date, weekStart) }
  }
  if (type === 'monthly') {
    return { start: startOfMonth(date), end: endOfMonth(date) }
  }
  if (type === 'quarterly') {
    const month = Number(date.slice(5, 7))
    const firstMonth = Math.floor((month - 1) / 3) * 3 + 1
    const start = `${date.slice(0, 4)}-${String(firstMonth).padStart(2, '0')}-01`
    return { start, end: endOfMonth(addMonths(start, 2)) }
  }
  if (type === 'yearly') {
    return { start: `${date.slice(0, 4)}-01-01`, end: `${date.slice(0, 4)}-12-31` }
  }
  const days = Math.max(1, Number(intervalDays) || 30)
  return { start: date, end: addDays(date, days - 1) }
}

export function addReviewCadence(dateISO, type, intervalDays = 30) {
  const date = isValidISO(dateISO) ? dateISO : todayISO()
  if (type === 'weekly') return addDays(date, 7)
  if (type === 'monthly') return addMonths(date, 1)
  if (type === 'quarterly') return addMonths(date, 3)
  if (type === 'yearly') return addYears(date, 1)
  return addDays(date, Math.max(1, Number(intervalDays) || 30))
}

// Next review date: after the latest completed review, or the first suitable
// future date when none exists yet.
export function nextReviewDate(lastCompletedDate, type, intervalDays = 30, today = todayISO()) {
  if (!isValidISO(lastCompletedDate)) return type === 'custom' ? addDays(today, Math.max(1, Number(intervalDays) || 30)) : endOfCurrentPeriod(type, today)
  const next = addReviewCadence(lastCompletedDate, type, intervalDays)
  return next < today ? today : next
}

function endOfCurrentPeriod(type, today) {
  if (type === 'weekly') return endOfWeek(today, 1)
  if (type === 'monthly') return endOfMonth(today)
  if (type === 'quarterly') {
    const month = Number(today.slice(5, 7))
    const firstMonth = Math.floor((month - 1) / 3) * 3 + 1
    return endOfMonth(addMonths(`${today.slice(0, 4)}-${String(firstMonth).padStart(2, '0')}-01`, 2))
  }
  if (type === 'yearly') return `${today.slice(0, 4)}-12-31`
  return today
}

export function summarizeGrowthSnapshot({ goals = [], milestones = [], tasks = [], areas = [], assessments = [], today = todayISO() } = {}) {
  const liveGoals = goals.filter(goal => goal.status !== 'archived')
  const activeGoals = liveGoals.filter(goal => goal.status === 'active')
  const completedGoals = goals.filter(goal => goal.status === 'completed')
  const inProgressGoals = activeGoals.filter(goal => Number(goal.progress) > 0)
  const overdueGoals = activeGoals.filter(goal => goal.target_date && goal.target_date < today)
  const liveGoalIds = new Set(liveGoals.map(goal => Number(goal.id)))
  const liveMilestones = milestones.filter(item => liveGoalIds.has(Number(item.goal_id)))
  const completedMilestones = liveMilestones.filter(item => Number(item.is_done) === 1)
  const overdueMilestoneList = liveMilestones.filter(item => Number(item.is_done) !== 1 && item.due_date && item.due_date < today)
  const linkedTasks = tasks.filter(task => task.goal_id && liveGoalIds.has(Number(task.goal_id)) && task.status !== 'cancelled')
  const completedTasks = linkedTasks.filter(task => task.status === 'completed')
  const wheel = balanceWheelData(areas, assessments, today)
  const areaSnapshots = areas
    .filter(area => !Number(area.is_archived))
    .map(area => {
      const point = wheel.points.find(item => Number(item.id) === Number(area.id))
      return {
        id: area.id,
        name: area.name,
        color: area.color,
        rating: point?.rating ?? null,
        assessed_at: point?.assessed_at || null
      }
    })
  return {
    stats: {
      activeGoals: activeGoals.length,
      inProgressGoals: inProgressGoals.length,
      completedGoals: completedGoals.length,
      milestonesCompleted: completedMilestones.length,
      milestonesTotal: liveMilestones.length,
      tasksCompleted: completedTasks.length,
      tasksTotal: linkedTasks.length,
      overdueGoals: overdueGoals.length,
      overdueMilestones: overdueMilestoneList.length,
      averageLifeRating: wheel.average,
      goalsOnHold: activeGoals.filter(goal => Number(goal.is_on_hold)).length
    },
    goals: goals.map(goal => ({
      id: goal.id,
      title: goal.title,
      status: goal.status,
      progress: Number(goal.progress) || 0,
      target_date: goal.target_date || null,
      priority: goal.priority || 'medium',
      life_area_id: goal.life_area_id ?? null,
      is_on_hold: Number(goal.is_on_hold) ? 1 : 0
    })),
    milestones: milestones.map(item => ({
      id: item.id,
      goal_id: item.goal_id,
      title: item.title,
      is_done: Number(item.is_done) ? 1 : 0,
      due_date: item.due_date || null,
      completed_at: item.completed_at || null
    })),
    life_areas: areaSnapshots
  }
}

// Compare consecutive completed review snapshots. Only compares recorded data.
export function reviewTrends(reviews = []) {
  const ordered = [...reviews]
    .filter(review => review.status === 'completed' && review.snapshots?.goals)
    .sort((a, b) => String(a.completed_at || a.review_date || '').localeCompare(String(b.completed_at || b.review_date || '')))
  const consistentlyProgressing = []
  const repeatedlyDelayed = []
  if (ordered.length >= 2) {
    const first = ordered[0]
    const last = ordered[ordered.length - 1]
    const firstGoals = new Map((first.snapshots.goals || []).map(goal => [Number(goal.id), goal]))
    for (const goal of last.snapshots.goals || []) {
      const start = firstGoals.get(Number(goal.id))
      if (!start) continue
      const startProgress = Number(start.progress) || 0
      const endProgress = Number(goal.progress) || 0
      if (endProgress > startProgress) {
        const series = ordered.map(review => (review.snapshots.goals || []).find(item => Number(item.id) === Number(goal.id))).filter(Boolean)
        const neverDeclined = series.every((item, index) => index === 0 || Number(item.progress || 0) >= Number(series[index - 1].progress || 0))
        if (neverDeclined) consistentlyProgressing.push({ id: goal.id, title: goal.title, from: startProgress, to: endProgress })
      }
      let delays = 0
      for (let index = 1; index < ordered.length; index += 1) {
        const prev = (ordered[index - 1].snapshots.goals || []).find(item => Number(item.id) === Number(goal.id))
        const curr = (ordered[index].snapshots.goals || []).find(item => Number(item.id) === Number(goal.id))
        if (prev?.target_date && curr?.target_date && curr.target_date > prev.target_date) delays += 1
      }
      if (delays >= 1) repeatedlyDelayed.push({ id: goal.id, title: goal.title, delays, target_date: goal.target_date || null })
    }
  }
  return {
    consistentlyProgressing,
    repeatedlyDelayed,
    reviewsCompared: ordered.length,
    latest: ordered[ordered.length - 1] || null
  }
}

export function reviewInsights(reviews = [], areas = [], goals = [], today = todayISO()) {
  const trends = reviewTrends(reviews)
  const latest = trends.latest
  const lowAreas = areas
    .filter(area => !Number(area.is_archived))
    .map(area => {
      const snapshotArea = latest?.snapshots?.life_areas?.find(item => Number(item.id) === Number(area.id))
      const linked = goals.filter(goal => Number(goal.life_area_id) === Number(area.id) && goal.status === 'active')
      return { id: area.id, name: area.name, color: area.color, rating: snapshotArea?.rating ?? null, activeGoals: linked.length }
    })
    .filter(area => (area.rating !== null && area.rating <= 5) || (area.rating === null && area.activeGoals === 0))
  const milestonesCompleted = latest?.snapshots?.milestones
    ? latest.snapshots.milestones.filter(item => Number(item.is_done) === 1).length
    : 0
  const progressOverTime = [...reviews]
    .filter(review => review.status === 'completed' && review.snapshots?.stats)
    .sort((a, b) => String(a.completed_at || a.review_date).localeCompare(String(b.completed_at || b.review_date)))
    .map(review => ({
      review_id: review.id,
      date: review.review_date,
      active: review.snapshots.stats.activeGoals ?? 0,
      completed: review.snapshots.stats.completedGoals ?? 0,
      averageLifeRating: review.snapshots.stats.averageLifeRating ?? null
    }))
  return { ...trends, lowAreas, milestonesCompleted, progressOverTime }
}

export function latestReview(reviews = []) {
  return [...reviews]
    .filter(review => review.status === 'completed')
    .sort((a, b) => String(b.completed_at || b.review_date || '').localeCompare(String(a.completed_at || a.review_date || '')))[0] || null
}

// ---------- Vision Board ----------

export const VISION_GRID_WIDTH = 12

export function clampItemPosition(x, y) {
  const nx = Number.isFinite(Number(x)) ? Math.round(Number(x)) : 0
  const ny = Number.isFinite(Number(y)) ? Math.round(Number(y)) : 0
  return { x: Math.max(0, nx), y: Math.max(0, ny) }
}

export function resizeItemSize(current, direction) {
  const order = ['small', 'medium', 'large']
  const index = order.indexOf(current)
  const next = Math.min(order.length - 1, Math.max(0, (index === -1 ? 1 : index) + direction))
  return order[next]
}
