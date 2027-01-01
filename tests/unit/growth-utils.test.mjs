import test from 'node:test'
import assert from 'node:assert/strict'
import {
  actionStepStats,
  addReviewCadence,
  assessmentDates,
  balanceWheelData,
  clampItemPosition,
  effectiveRoadmapStatus,
  latestAssessments,
  lifeAreaInsights,
  milestoneProgress,
  milestoneState,
  nextReviewDate,
  overdueMilestones,
  resizeItemSize,
  reviewInsights,
  reviewPeriodFor,
  roadmapProgress,
  summarizeGrowthSnapshot,
  upcomingMilestones,
  areaGoalStats
} from '../../src/utils/growth.js'

const areas = [
  { id: 1, name: 'Health', color: '#C9EBD9', is_archived: 0 },
  { id: 2, name: 'Finance', color: '#FFE8A8', is_archived: 0 },
  { id: 3, name: 'Career', color: '#C9E1FA', is_archived: 0 },
  { id: 4, name: 'Old area', color: '#DCD2FF', is_archived: 1 }
]

const assessments = [
  { id: 1, life_area_id: 1, rating: 6, note: 'ok', assessed_at: '2025-01-01' },
  { id: 2, life_area_id: 2, rating: 4, note: 'low', assessed_at: '2025-01-01' },
  { id: 3, life_area_id: 1, rating: 8, note: 'better', assessed_at: '2025-02-01' },
  { id: 4, life_area_id: 2, rating: 3, note: 'worse', assessed_at: '2025-02-01' },
  { id: 5, life_area_id: 3, rating: 7, note: 'fine', assessed_at: '2025-02-01' }
]

test('assessment history helpers keep every assessment and never overwrite', () => {
  const latest = latestAssessments(assessments)
  assert.equal(latest.get(1).rating, 8)
  assert.equal(latest.get(2).rating, 3)
  const january = latestAssessments(assessments, '2025-01-31')
  assert.equal(january.get(1).rating, 6)
  assert.equal(january.get(3), undefined)
  assert.deepEqual(assessmentDates(assessments), ['2025-02-01', '2025-01-01'])
  assert.equal(assessments.length, 5)
})

test('balance wheel uses active areas, latest ratings and deltas', () => {
  const wheel = balanceWheelData(areas, assessments)
  assert.equal(wheel.points.length, 3)
  assert.equal(wheel.points.find(point => point.id === 4), undefined)
  const health = wheel.points.find(point => point.id === 1)
  assert.equal(health.rating, 8)
  assert.equal(health.previous_rating, 6)
  assert.equal(health.delta, 2)
  const finance = wheel.points.find(point => point.id === 2)
  assert.equal(finance.delta, -1)
  assert.equal(wheel.average, 6)
  assert.equal(wheel.ratedCount, 3)

  const januaryWheel = balanceWheelData(areas, assessments, '2025-01-31')
  assert.equal(januaryWheel.points.find(point => point.id === 1).rating, 6)
  assert.equal(januaryWheel.points.find(point => point.id === 3).rating, null)
  assert.equal(januaryWheel.average, 5)
})

test('life area insights identify highest, lowest, improved, declined and attention areas', () => {
  const insights = lifeAreaInsights(areas, assessments)
  assert.equal(insights.highest.id, 1)
  assert.equal(insights.lowest.id, 2)
  assert.equal(insights.improved[0].id, 1)
  assert.equal(insights.declined[0].id, 2)
  assert.ok(insights.needsAttention.some(point => point.id === 2))
  assert.ok(insights.needsAttention.some(point => point.id === 3) === false)
  const unassessed = lifeAreaInsights(areas, [])
  assert.equal(unassessed.ratedCount, 0)
  assert.equal(unassessed.highest, null)
  assert.equal(unassessed.needsAttention.length, 3)
})

test('area goal stats count linked active and completed goals', () => {
  const goals = [
    { id: 1, life_area_id: 1, status: 'active', progress: 50 },
    { id: 2, life_area_id: 1, status: 'active', progress: 25 },
    { id: 3, life_area_id: 1, status: 'completed', progress: 100 },
    { id: 4, life_area_id: 2, status: 'active', progress: 10 },
    { id: 5, life_area_id: 1, status: 'archived', progress: 0 }
  ]
  const stats = areaGoalStats(goals, 1)
  assert.equal(stats.total, 3)
  assert.equal(stats.active, 2)
  assert.equal(stats.completed, 1)
  assert.equal(stats.averageProgress, 38)
  assert.equal(areaGoalStats(goals, 9).total, 0)
})

test('roadmap progress counts milestones without double counting', () => {
  assert.equal(milestoneProgress([]), null)
  assert.equal(milestoneProgress([{ is_done: 1 }, { is_done: 0 }, { is_done: 0 }]), 33)
  const progress = roadmapProgress([{ is_done: 1 }, { is_done: 1 }, { is_done: 0 }])
  assert.deepEqual(progress, { total: 3, done: 2, remaining: 1, percent: 67 })
  assert.equal(roadmapProgress([]).percent, null)
  assert.deepEqual(actionStepStats([{ status: 'completed' }, { status: 'pending' }, { status: 'cancelled' }]), {
    total: 2, completed: 1, remaining: 1, percent: 50
  })
})

test('roadmap status derives from goal, milestones and hold flags', () => {
  const today = '2025-02-10'
  assert.equal(effectiveRoadmapStatus({ status: 'not_started', startDate: '2025-03-01', goal: { status: 'active' }, milestones: [], today }), 'not_started')
  assert.equal(effectiveRoadmapStatus({ status: 'not_started', startDate: '2025-02-01', goal: { status: 'active' }, milestones: [], today }), 'in_progress')
  assert.equal(effectiveRoadmapStatus({ status: 'on_hold', goal: { status: 'active' }, milestones: [], today }), 'on_hold')
  assert.equal(effectiveRoadmapStatus({ status: 'in_progress', goal: { status: 'active', is_on_hold: 1 }, milestones: [], today }), 'on_hold')
  assert.equal(effectiveRoadmapStatus({ status: 'in_progress', goal: { status: 'active' }, milestones: [{ is_done: 1 }, { is_done: 1 }], today }), 'completed')
  assert.equal(effectiveRoadmapStatus({ status: 'in_progress', goal: { status: 'completed' }, milestones: [], today }), 'completed')
  assert.equal(effectiveRoadmapStatus({ status: 'cancelled', goal: { status: 'active' }, milestones: [], today }), 'cancelled')
  assert.equal(effectiveRoadmapStatus({ status: 'in_progress', goal: { status: 'archived' }, milestones: [], today }), 'cancelled')
})

test('milestone due states and calendar lists use real dates', () => {
  const today = '2025-02-10'
  assert.equal(milestoneState({ is_done: 1, due_date: '2025-01-01' }, today), 'completed')
  assert.equal(milestoneState({ is_done: 0, due_date: '2025-02-09' }, today), 'overdue')
  assert.equal(milestoneState({ is_done: 0, due_date: '2025-02-20' }, today), 'upcoming')
  assert.equal(milestoneState({ is_done: 0, due_date: null }, today), 'none')
  const goals = [
    { id: 1, title: 'Goal', color: '#DCD2FF', status: 'active' },
    { id: 2, title: 'Archived goal', color: '#DCD2FF', status: 'archived' }
  ]
  const milestones = [
    { id: 1, goal_id: 1, title: 'Next', is_done: 0, due_date: '2025-02-15', created_at: '', updated_at: '' },
    { id: 2, goal_id: 1, title: 'Late', is_done: 0, due_date: '2025-02-01', created_at: '', updated_at: '' },
    { id: 3, goal_id: 1, title: 'Done', is_done: 1, due_date: '2025-02-05', completed_at: '2025-02-05T10:00:00.000Z', created_at: '', updated_at: '' },
    { id: 4, goal_id: 2, title: 'Hidden', is_done: 0, due_date: '2025-02-12', created_at: '', updated_at: '' }
  ]
  assert.deepEqual(upcomingMilestones(goals, milestones, today).map(item => item.id), [1])
  assert.deepEqual(overdueMilestones(goals, milestones, today).map(item => item.id), [2])
})

test('review periods and cadence calculate from actual dates', () => {
  assert.deepEqual(reviewPeriodFor('weekly', '2025-02-12'), { start: '2025-02-10', end: '2025-02-16' })
  assert.deepEqual(reviewPeriodFor('monthly', '2025-02-12'), { start: '2025-02-01', end: '2025-02-28' })
  assert.deepEqual(reviewPeriodFor('quarterly', '2025-05-12'), { start: '2025-04-01', end: '2025-06-30' })
  assert.deepEqual(reviewPeriodFor('yearly', '2025-05-12'), { start: '2025-01-01', end: '2025-12-31' })
  assert.deepEqual(reviewPeriodFor('custom', '2025-02-12', { startISO: '2025-02-03', endISO: '2025-02-20' }), { start: '2025-02-03', end: '2025-02-20' })
  assert.deepEqual(reviewPeriodFor('custom', '2025-02-12', { startISO: '2025-02-20', endISO: '2025-02-03' }), { start: '2025-02-03', end: '2025-02-20' })
  assert.equal(addReviewCadence('2025-01-31', 'weekly'), '2025-02-07')
  assert.equal(addReviewCadence('2025-01-31', 'monthly'), '2025-02-28')
  assert.equal(addReviewCadence('2025-01-31', 'quarterly'), '2025-04-30')
  assert.equal(addReviewCadence('2025-01-31', 'yearly'), '2026-01-31')
  assert.equal(addReviewCadence('2025-01-31', 'custom', 10), '2025-02-10')
  assert.equal(nextReviewDate('2025-02-28', 'monthly', 30, '2025-02-10'), '2025-03-28')
  assert.equal(nextReviewDate(null, 'monthly', 30, '2025-02-10'), '2025-02-28')
  assert.equal(nextReviewDate(null, 'custom', 14, '2025-02-10'), '2025-02-24')
})

test('review snapshot summarizes goals, milestones, linked tasks and life areas', () => {
  const snap = summarizeGrowthSnapshot({
    goals: [
      { id: 1, title: 'A', status: 'active', progress: 50, target_date: '2025-01-01', is_on_hold: 0 },
      { id: 2, title: 'B', status: 'completed', progress: 100 },
      { id: 3, title: 'C', status: 'archived', progress: 0 }
    ],
    milestones: [
      { id: 1, goal_id: 1, title: 'M1', is_done: 1 },
      { id: 2, goal_id: 1, title: 'M2', is_done: 0, due_date: '2025-01-05' },
      { id: 3, goal_id: 3, title: 'Hidden', is_done: 0 }
    ],
    tasks: [
      { id: 1, goal_id: 1, status: 'completed' },
      { id: 2, goal_id: 1, status: 'pending' },
      { id: 3, goal_id: 2, status: 'completed' },
      { id: 4, status: 'completed' }
    ],
    areas,
    assessments,
    today: '2025-02-10'
  })
  assert.equal(snap.stats.activeGoals, 1)
  assert.equal(snap.stats.completedGoals, 1)
  assert.equal(snap.stats.inProgressGoals, 1)
  assert.equal(snap.stats.milestonesCompleted, 1)
  assert.equal(snap.stats.tasksCompleted, 2)
  assert.equal(snap.stats.overdueGoals, 1)
  assert.equal(snap.stats.overdueMilestones, 1)
  assert.equal(snap.stats.averageLifeRating, 6)
  assert.equal(snap.goals.length, 3)
  assert.equal(snap.life_areas.length, 3)
})

test('review insights compare historical snapshots without inventing data', () => {
  const reviews = [
    {
      id: 1, status: 'completed', review_date: '2025-01-31', completed_at: '2025-01-31T10:00:00.000Z',
      snapshots: {
        stats: { activeGoals: 2, completedGoals: 0, averageLifeRating: 5 },
        goals: [{ id: 1, title: 'Save', progress: 20, target_date: '2025-06-01' }],
        milestones: [{ id: 1, is_done: 0 }],
        life_areas: [{ id: 1, name: 'Health', rating: 5 }, { id: 2, name: 'Finance', rating: 4 }]
      }
    },
    {
      id: 2, status: 'completed', review_date: '2025-02-28', completed_at: '2025-02-28T10:00:00.000Z',
      snapshots: {
        stats: { activeGoals: 1, completedGoals: 1, averageLifeRating: 6 },
        goals: [{ id: 1, title: 'Save', progress: 60, target_date: '2025-08-01' }],
        milestones: [{ id: 1, is_done: 1 }],
        life_areas: [{ id: 1, name: 'Health', rating: 5 }, { id: 2, name: 'Finance', rating: 4 }]
      }
    }
  ]
  const insights = reviewInsights(reviews, areas, [{ id: 1, life_area_id: 1, status: 'active' }])
  assert.equal(insights.consistentlyProgressing.length, 1)
  assert.equal(insights.consistentlyProgressing[0].from, 20)
  assert.equal(insights.consistentlyProgressing[0].to, 60)
  assert.equal(insights.repeatedlyDelayed.length, 1)
  assert.equal(insights.repeatedlyDelayed[0].delays, 1)
  assert.equal(insights.milestonesCompleted, 1)
  assert.equal(insights.progressOverTime.length, 2)
  assert.ok(insights.lowAreas.some(area => area.id === 2))
  assert.equal(reviewInsights([], areas, []).consistentlyProgressing.length, 0)
})

test('vision board helpers clamp positions and resize cards', () => {
  assert.deepEqual(clampItemPosition(-4, 12.6), { x: 0, y: 13 })
  assert.deepEqual(clampItemPosition('3', undefined), { x: 3, y: 0 })
  assert.equal(resizeItemSize('small', 1), 'medium')
  assert.equal(resizeItemSize('medium', 1), 'large')
  assert.equal(resizeItemSize('large', 1), 'large')
  assert.equal(resizeItemSize('medium', -1), 'small')
})
