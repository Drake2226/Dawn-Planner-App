import test from 'node:test'
import assert from 'node:assert/strict'
import {
  recordActivity,
  revokeActivity,
  awardDailyBonus,
  createCompanion,
  refreshGamification
} from '../../src/services/gamificationEngine.js'
import { selectDailyChallenges } from '../../src/utils/gamification/challengeTemplates.js'
import { selectWeeklyQuests } from '../../src/utils/gamification/questTemplates.js'
import {
  noon,
  NOW,
  NOW_ISO,
  createAdapter,
  createTestDb,
  enableModules,
  all,
  get,
  count,
  insertDailyChallenge,
  insertQuestRow,
  insertQuestRequirement,
  insertActivityRow
} from './helpers/gamificationTestUtils.mjs'

test('recordActivity grants XP, points and companion XP with idempotent ledger entries', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  await createCompanion(adapter, { name: 'Pip', species: 'pip' }, { now: NOW })

  const input = { activityType: 'task_completed', sourceType: 'task', sourceId: 't1', title: 'Finish report' }
  const options = { now: NOW, challengeCount: 0, questCount: 0 }
  const summary = await recordActivity(adapter, input, options)

  assert.equal(summary.duplicate, false)
  assert.equal(summary.trackerOnly, false)
  assert.equal(summary.localDate, '2025-02-10')
  assert.deepEqual(summary.rewards, { xp: 10, points: 1, companionXp: 5 })
  assert.equal(summary.userXp, 10)
  assert.equal(summary.pointsBalance, 1)
  assert.equal(summary.levelBefore, 1)
  assert.equal(summary.levelAfter, 1)
  assert.equal(summary.levelUp, false)
  assert.deepEqual(summary.bonusRewards, { xp: 0, points: 0, companionXp: 0 })
  assert.deepEqual(summary.challengesCompleted, [])
  assert.deepEqual(summary.questsCompleted, [])
  assert.equal(summary.companion.xp, 5)
  assert.equal(summary.companion.level, 1)
  assert.equal(summary.companion.stage, 'baby')
  assert.equal(summary.reaction.trigger, 'task_completed')
  assert.equal(summary.reaction.mood, 'encouraging')

  const progress = get(db, 'SELECT * FROM user_progress WHERE id = 1')
  assert.equal(progress.xp, 10)
  assert.equal(progress.points_balance, 1)
  assert.equal(progress.lifetime_points_earned, 1)
  assert.equal(progress.lifetime_points_spent, 0)
  assert.equal(progress.level, 1)
  assert.equal(progress.tasks_completed, 1)

  const activity = get(db, 'SELECT * FROM gamification_activities')
  assert.equal(activity.activity_type, 'task_completed')
  assert.equal(activity.source_type, 'task')
  assert.equal(activity.source_id, 't1')
  assert.equal(activity.local_date, '2025-02-10')
  assert.equal(activity.title, 'Finish report')
  assert.equal(activity.occurred_at, NOW_ISO)

  const xpRows = all(db, 'SELECT * FROM xp_transactions ORDER BY id')
  assert.equal(xpRows.length, 2)
  assert.equal(xpRows[0].kind, 'user')
  assert.equal(xpRows[0].amount, 10)
  assert.equal(xpRows[0].reference_key, 'xp:activity:task_completed:task:t1')
  assert.equal(xpRows[0].source_type, 'task')
  assert.equal(xpRows[0].source_id, 't1')
  assert.equal(xpRows[1].kind, 'companion')
  assert.equal(xpRows[1].amount, 5)
  assert.equal(xpRows[1].reference_key, 'cxp:activity:task_completed:task:t1')
  const pointRows = all(db, 'SELECT * FROM point_transactions')
  assert.equal(pointRows.length, 1)
  assert.equal(pointRows[0].kind, 'earn')
  assert.equal(pointRows[0].amount, 1)
  assert.equal(pointRows[0].reference_key, 'pt:activity:task_completed:task:t1')

  const companion = get(db, 'SELECT * FROM virtual_companions WHERE id = 1')
  assert.equal(companion.xp, 5)
  assert.equal(companion.mood, 'encouraging')
  assert.equal(count(db, 'companion_events', 'WHERE event_type = ?', ['task_completed']), 1)
  assert.equal(get(db, 'SELECT xp_delta FROM companion_events WHERE event_type = ?', ['task_completed']).xp_delta, 5)
  assert.equal(count(db, 'companion_reactions', 'WHERE trigger = ?', ['task_completed']), 1)

  const duplicate = await recordActivity(adapter, input, options)
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.activityId, summary.activityId)
  assert.deepEqual(duplicate.rewards, { xp: 0, points: 0, companionXp: 0 })
  assert.deepEqual(duplicate.challengesCompleted, [])
  assert.deepEqual(duplicate.questsCompleted, [])
  assert.equal(count(db, 'gamification_activities'), 1)
  assert.equal(count(db, 'xp_transactions'), 2)
  assert.equal(count(db, 'point_transactions'), 1)
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 10)
  assert.equal(get(db, 'SELECT xp FROM virtual_companions WHERE id = 1').xp, 5)
  assert.equal(count(db, 'companion_reactions'), 1)

  const revoked = await revokeActivity(
    adapter,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 't1' },
    { now: NOW, challengeCount: 0, questCount: 0 }
  )
  assert.equal(revoked.deleted, 1)
  assert.equal(count(db, 'gamification_activities'), 0)
  // Revoking removes the activity marker only; already awarded ledger entries stay.
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 10)
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 1)
  assert.equal(count(db, 'xp_transactions'), 2)
  assert.equal(count(db, 'point_transactions'), 1)

  const revokedMissing = await revokeActivity(
    adapter,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 'missing' },
    { now: NOW }
  )
  assert.equal(revokedMissing.deleted, 0)

  // Re-completing the same source never awards the activity a second time.
  const again = await recordActivity(adapter, input, options)
  assert.equal(again.duplicate, false)
  assert.notEqual(again.activityId, summary.activityId)
  assert.deepEqual(again.rewards, { xp: 0, points: 0, companionXp: 0 })
  assert.equal(count(db, 'gamification_activities'), 1)
  assert.equal(count(db, 'xp_transactions'), 2)
  assert.equal(count(db, 'point_transactions'), 1)
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 10)
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 1)
  assert.equal(get(db, 'SELECT xp FROM virtual_companions WHERE id = 1').xp, 5)

  await assert.rejects(
    () => revokeActivity(adapter, { activityType: 'bogus', sourceType: 'task', sourceId: 't1' }, { now: NOW }),
    /Unsupported activity type/
  )
  await assert.rejects(
    () => recordActivity(adapter, { activityType: 'bogus', sourceType: 'task', sourceId: 't1' }, { now: NOW }),
    /Unsupported activity type/
  )
  await assert.rejects(
    () => recordActivity(adapter, { activityType: 'task_completed', sourceType: '', sourceId: 't1' }, { now: NOW }),
    /source is required/
  )
  await assert.rejects(
    () => recordActivity(adapter, { activityType: 'task_completed', sourceType: 'task', sourceId: '' }, { now: NOW }),
    /source is required/
  )
  db.close()
})

test('tracker-only activities grant no rewards but can complete challenges', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  await createCompanion(adapter, { name: 'Pip', species: 'pip' }, { now: NOW })

  const trackerInput = { activityType: 'priority_task_completed', sourceType: 'task', sourceId: 'p1' }
  const options = { now: NOW, challengeCount: 0, questCount: 0 }
  const alone = await recordActivity(adapter, trackerInput, options)
  assert.equal(alone.trackerOnly, true)
  assert.deepEqual(alone.rewards, { xp: 0, points: 0, companionXp: 0 })
  assert.equal(alone.userXp, 0)
  assert.equal(alone.pointsBalance, 0)
  assert.equal(alone.reaction, null)
  assert.equal(alone.companion.xp, 0)
  assert.equal(count(db, 'xp_transactions'), 0)
  assert.equal(count(db, 'point_transactions'), 0)
  assert.equal(count(db, 'companion_events', 'WHERE event_type = ?', ['companion_created']), 1)
  assert.equal(count(db, 'companion_events', 'WHERE event_type != ?', ['companion_created']), 0)
  assert.equal(count(db, 'companion_reactions'), 0)
  assert.equal(count(db, 'gamification_activities'), 1)
  db.close()

  const db2 = createTestDb()
  const adapter2 = createAdapter(db2)
  await createCompanion(adapter2, { name: 'Mochi', species: 'mochi' }, { now: NOW })
  const challengeId = insertDailyChallenge(db2)
  const res = await recordActivity(adapter2, trackerInput, options)

  assert.equal(res.trackerOnly, true)
  assert.deepEqual(res.rewards, { xp: 0, points: 0, companionXp: 0 })
  assert.equal(res.challengesCompleted.length, 1)
  assert.equal(res.challengesCompleted[0].id, challengeId)
  assert.equal(res.challengesCompleted[0].template_id, 'priority_tasks')
  assert.deepEqual(res.challengesCompleted[0].rewards, { xp: 15, points: 2, companionXp: 5 })
  assert.deepEqual(res.bonusRewards, { xp: 15, points: 2, companionXp: 5 })
  assert.equal(res.userXp, 15)
  assert.equal(res.pointsBalance, 2)
  assert.equal(res.companion.xp, 5)

  const challenge = get(db2, 'SELECT * FROM daily_challenges WHERE id = ?', [challengeId])
  assert.equal(challenge.status, 'completed')
  assert.equal(challenge.progress, 1)
  assert.ok(challenge.completed_at)

  const xpRows = all(db2, 'SELECT * FROM xp_transactions ORDER BY id')
  assert.equal(xpRows.length, 2)
  assert.equal(xpRows[0].reference_key, `xp:challenge:${challengeId}`)
  assert.equal(xpRows[0].kind, 'user')
  assert.equal(xpRows[0].amount, 15)
  assert.equal(xpRows[0].source_type, 'challenge')
  assert.equal(xpRows[1].reference_key, `cxp:challenge:${challengeId}`)
  assert.equal(xpRows[1].kind, 'companion')
  assert.equal(xpRows[1].amount, 5)
  assert.equal(count(db2, 'xp_transactions', 'WHERE reference_key LIKE ?', ['%activity%']), 0)
  const pointRows = all(db2, 'SELECT * FROM point_transactions')
  assert.equal(pointRows.length, 1)
  assert.equal(pointRows[0].reference_key, `pt:challenge:${challengeId}`)
  assert.equal(pointRows[0].amount, 2)
  assert.equal(count(db2, 'companion_events', 'WHERE event_type = ?', ['challenge_completed']), 1)
  assert.equal(count(db2, 'companion_reactions', 'WHERE trigger = ?', ['challenge_completed']), 1)
  assert.equal(get(db2, 'SELECT mood FROM virtual_companions WHERE id = 1').mood, 'excited')
  db2.close()
})

test('daily challenges complete once, keep history, expire old periods and top up in order', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  await createCompanion(adapter, { name: 'Sprout', species: 'sprout' }, { now: NOW })
  const options = { now: NOW, challengeCount: 3, questCount: 0 }

  const first = await recordActivity(
    adapter,
    { activityType: 'life_area_assessed', sourceType: 'life_area', sourceId: 'la1' },
    options
  )
  const expectedRotation = selectDailyChallenges({
    date: '2025-02-10',
    enabledModules: ['life_areas'],
    count: 3
  }).map(template => template.id)
  assert.deepEqual(expectedRotation, ['life_area_checkin', 'life_area_pair', 'life_area_balance'])
  assert.equal(count(db, 'daily_challenges', 'WHERE challenge_date = ?', ['2025-02-10']), 3)
  assert.deepEqual(
    all(db, 'SELECT template_id FROM daily_challenges WHERE challenge_date = ? ORDER BY id', ['2025-02-10']).map(row => row.template_id),
    expectedRotation
  )
  assert.deepEqual(first.rewards, { xp: 5, points: 0, companionXp: 3 })
  assert.equal(first.challengesCompleted.length, 1)
  assert.equal(first.challengesCompleted[0].template_id, 'life_area_checkin')
  assert.deepEqual(first.challengesCompleted[0].rewards, { xp: 10, points: 2, companionXp: 4 })
  assert.deepEqual(first.bonusRewards, { xp: 10, points: 2, companionXp: 4 })
  assert.equal(first.userXp, 15)
  assert.equal(first.pointsBalance, 2)
  assert.equal(first.companion.xp, 7)

  const rowsAfterFirst = all(db, 'SELECT * FROM daily_challenges WHERE challenge_date = ? ORDER BY id', ['2025-02-10'])
  assert.equal(rowsAfterFirst[0].status, 'completed')
  assert.equal(rowsAfterFirst[0].progress, 1)
  assert.ok(rowsAfterFirst[0].completed_at)
  assert.equal(rowsAfterFirst[1].status, 'active')
  assert.equal(rowsAfterFirst[1].progress, 1)
  assert.equal(rowsAfterFirst[2].status, 'active')
  assert.equal(rowsAfterFirst[2].progress, 1)

  const second = await recordActivity(
    adapter,
    { activityType: 'life_area_assessed', sourceType: 'life_area', sourceId: 'la2' },
    options
  )
  assert.equal(second.challengesCompleted.length, 1)
  assert.equal(second.challengesCompleted[0].template_id, 'life_area_pair')
  assert.deepEqual(second.challengesCompleted[0].rewards, { xp: 18, points: 3, companionXp: 6 })
  assert.equal(second.userXp, 38)
  assert.equal(second.pointsBalance, 5)
  assert.equal(second.companion.xp, 16)

  const third = await recordActivity(
    adapter,
    { activityType: 'life_area_assessed', sourceType: 'life_area', sourceId: 'la3' },
    options
  )
  assert.equal(third.challengesCompleted.length, 1)
  assert.equal(third.challengesCompleted[0].template_id, 'life_area_balance')
  assert.deepEqual(third.challengesCompleted[0].rewards, { xp: 26, points: 5, companionXp: 8 })
  assert.equal(third.userXp, 69)
  assert.equal(third.pointsBalance, 10)
  assert.equal(third.companion.xp, 27)

  // All three challenges are completed exactly once; duplicate activity is ignored.
  const duplicate = await recordActivity(
    adapter,
    { activityType: 'life_area_assessed', sourceType: 'life_area', sourceId: 'la3' },
    options
  )
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.challengesCompleted.length, 0)
  assert.equal(count(db, 'daily_challenges', "WHERE challenge_date = '2025-02-10' AND status = 'completed'"), 3)
  assert.equal(count(db, 'xp_transactions'), 12)
  assert.equal(count(db, 'point_transactions'), 3)

  const refreshed = await refreshGamification(adapter, options)
  assert.equal(refreshed.date, '2025-02-10')
  assert.equal(refreshed.weekStart, '2025-02-10')
  assert.equal(refreshed.weekEnd, '2025-02-16')
  assert.deepEqual(refreshed.challengesCompleted, [])
  assert.deepEqual(refreshed.bonusRewards, { xp: 0, points: 0, companionXp: 0 })
  assert.equal(refreshed.userXp, 69)
  assert.equal(refreshed.pointsBalance, 10)
  assert.equal(count(db, 'xp_transactions'), 12)
  assert.equal(count(db, 'point_transactions'), 3)
  db.close()

  // Top-up, expiry and history on a second isolated database.
  const db2 = createTestDb()
  const adapter2 = createAdapter(db2)
  const baseOptions = { now: NOW, challengeCount: 0, questCount: 0 }

  await refreshGamification(adapter2, { ...baseOptions, challengeCount: 1 })
  const initialRows = all(db2, 'SELECT * FROM daily_challenges ORDER BY id')
  assert.equal(initialRows.length, 1)
  assert.equal(initialRows[0].template_id, 'life_area_checkin')
  assert.equal(initialRows[0].status, 'active')
  const firstId = initialRows[0].id

  await refreshGamification(adapter2, { ...baseOptions, challengeCount: 2 })
  const topUpTwo = all(db2, 'SELECT * FROM daily_challenges ORDER BY id')
  assert.equal(topUpTwo.length, 2)
  assert.equal(topUpTwo[0].id, firstId)
  assert.equal(topUpTwo[0].template_id, 'life_area_checkin')
  assert.equal(topUpTwo[1].template_id, 'life_area_pair')

  await refreshGamification(adapter2, { ...baseOptions, challengeCount: 3 })
  const topUpThree = all(db2, 'SELECT * FROM daily_challenges ORDER BY id')
  assert.equal(topUpThree.length, 3)
  assert.deepEqual(topUpThree.map(row => row.template_id), ['life_area_checkin', 'life_area_pair', 'life_area_balance'])
  assert.equal(topUpThree[0].id, firstId)

  const nextDay = await refreshGamification(adapter2, { now: noon(2, 11), challengeCount: 2, questCount: 0 })
  assert.equal(nextDay.date, '2025-02-11')
  assert.deepEqual(nextDay.challengesCompleted, [])
  const afterNextDay = all(db2, 'SELECT * FROM daily_challenges ORDER BY id')
  assert.equal(afterNextDay.length, 5)
  const oldRows = afterNextDay.filter(row => row.challenge_date === '2025-02-10')
  assert.equal(oldRows.length, 3)
  assert.ok(oldRows.every(row => row.status === 'expired'))
  const newRows = afterNextDay.filter(row => row.challenge_date === '2025-02-11')
  assert.equal(newRows.length, 2)
  assert.deepEqual(newRows.map(row => row.template_id), ['life_area_checkin', 'life_area_pair'])
  assert.ok(newRows.every(row => row.status === 'active'))

  const nextDayActivity = await recordActivity(
    adapter2,
    { activityType: 'life_area_assessed', sourceType: 'life_area', sourceId: 'next-1' },
    { now: noon(2, 11), challengeCount: 0, questCount: 0 }
  )
  assert.equal(nextDayActivity.challengesCompleted.length, 1)
  assert.equal(nextDayActivity.challengesCompleted[0].template_id, 'life_area_checkin')
  assert.equal(count(db2, 'daily_challenges', "WHERE challenge_date = '2025-02-10' AND status = 'expired'"), 3)
  db2.close()
})

test('weekly quests generate from real modules, top up, complete with bonus and expire', async () => {
  const db = createTestDb()
  enableModules(db, ['tasks', 'habits'])
  const adapter = createAdapter(db)
  const enabledModules = ['life_areas', 'tasks', 'habits']

  await refreshGamification(adapter, { now: NOW, challengeCount: 0, questCount: 3 })
  const expected = selectWeeklyQuests({ weekStart: '2025-02-10', enabledModules, count: 3 })
  assert.equal(expected.length, 3)
  const generated = all(db, 'SELECT * FROM weekly_quests ORDER BY id')
  assert.equal(generated.length, 3)
  assert.deepEqual(generated.map(row => row.template_id), expected.map(template => template.id))
  assert.ok(generated.every(row => row.week_start === '2025-02-10' && row.week_end === '2025-02-16' && row.status === 'active'))
  for (const row of generated) {
    const template = expected.find(entry => entry.id === row.template_id)
    const requirements = all(db, 'SELECT * FROM weekly_quest_requirements WHERE quest_id = ? ORDER BY sort_order', [row.id])
    assert.equal(requirements.length, template.requirements.length)
    requirements.forEach((requirement, index) => {
      assert.equal(requirement.requirement_key, template.requirements[index].key)
      assert.equal(requirement.mode, template.requirements[index].mode)
      assert.equal(requirement.target, template.requirements[index].target)
      assert.equal(requirement.progress, 0)
      assert.equal(requirement.is_met, 0)
      assert.deepEqual(JSON.parse(requirement.activity_types), template.requirements[index].activityTypes)
      assert.equal(requirement.sort_order, index)
    })
  }

  // Re-running the same week is idempotent.
  const idsBefore = generated.map(row => row.id)
  await refreshGamification(adapter, { now: NOW, challengeCount: 0, questCount: 3 })
  assert.deepEqual(all(db, 'SELECT id FROM weekly_quests ORDER BY id').map(row => row.id), idsBefore)

  // Raising the count appends only the new pick and preserves earlier quests.
  await refreshGamification(adapter, { now: NOW, challengeCount: 0, questCount: 4 })
  const topUp = all(db, 'SELECT * FROM weekly_quests WHERE week_start = ? ORDER BY id', ['2025-02-10'])
  assert.equal(topUp.length, 4)
  assert.deepEqual(topUp.slice(0, 3).map(row => row.id), idsBefore)
  const fullRotation = selectWeeklyQuests({ weekStart: '2025-02-10', enabledModules, count: 4 })
  assert.deepEqual(topUp.map(row => row.template_id), fullRotation.map(template => template.id))
  assert.equal(count(db, 'weekly_quest_requirements', 'WHERE quest_id = ?', [topUp[3].id]), fullRotation[3].requirements.length)

  // Moving to the next week expires unfinished active quests but keeps history.
  const nextWeek = await refreshGamification(adapter, { now: noon(2, 17), challengeCount: 0, questCount: 2 })
  assert.equal(nextWeek.weekStart, '2025-02-17')
  assert.equal(nextWeek.weekEnd, '2025-02-23')
  assert.equal(count(db, 'weekly_quests', 'WHERE week_start = ?', ['2025-02-10']), 4)
  assert.equal(count(db, 'weekly_quests', "WHERE week_start = '2025-02-10' AND status = 'expired'"), 4)
  const newWeek = all(db, 'SELECT * FROM weekly_quests WHERE week_start = ? ORDER BY id', ['2025-02-17'])
  const expectedNext = selectWeeklyQuests({ weekStart: '2025-02-17', enabledModules, count: 2 })
  assert.equal(newWeek.length, 2)
  assert.deepEqual(newWeek.map(row => row.template_id), expectedNext.map(template => template.id))
  assert.ok(newWeek.every(row => row.status === 'active' && row.week_end === '2025-02-23'))
  db.close()

  // Completion, requirement tracking, bonus shield and single reward award.
  const db2 = createTestDb()
  enableModules(db2, ['tasks', 'habits'])
  const adapter2 = createAdapter(db2)
  await createCompanion(adapter2, { name: 'Sprout', species: 'sprout' }, { now: NOW })
  const questId = insertQuestRow(db2)
  insertQuestRequirement(db2, questId, {
    key: 'tasks', label: 'Complete 6 tasks', activityTypes: ['task_completed'], target: 6, mode: 'count', sortOrder: 0
  })
  insertQuestRequirement(db2, questId, {
    key: 'habits', label: 'Complete 5 habits', activityTypes: ['habit_completed'], target: 5, mode: 'count', sortOrder: 1
  })
  insertQuestRequirement(db2, questId, {
    key: 'days',
    label: 'Stay active on 4 different days',
    activityTypes: ['task_completed', 'habit_completed'],
    target: 4,
    mode: 'distinct_days',
    sortOrder: 2
  })

  // Activities outside the quest's local week never count toward it.
  insertActivityRow(db2, { activityType: 'task_completed', sourceType: 'task', sourceId: 'old', localDate: '2025-02-09' })
  await refreshGamification(adapter2, { now: NOW, challengeCount: 0, questCount: 0 })
  assert.equal(count(db2, 'weekly_quest_requirements', "WHERE quest_id = ? AND progress > 0", [questId]), 0)

  const optionsAt = date => ({ now: date, challengeCount: 0, questCount: 0, weekStart: 1 })
  const record = async (type, sourceType, sourceId, date) =>
    recordActivity(adapter2, { activityType: type, sourceType, sourceId }, optionsAt(date))

  const day10 = noon(2, 10)
  const day11 = noon(2, 11)
  const day12 = noon(2, 12)
  const day13 = noon(2, 13)
  await record('task_completed', 'task', 't1', day10)
  await record('task_completed', 'task', 't2', day10)
  await record('habit_completed', 'habit', 'h1', day10)
  await record('habit_completed', 'habit', 'h2', day10)
  await record('task_completed', 'task', 't3', day11)
  await record('task_completed', 'task', 't4', day11)
  await record('habit_completed', 'habit', 'h3', day11)
  await record('task_completed', 'task', 't5', day12)
  await record('task_completed', 'task', 't6', day12)
  const partialSummary = await record('habit_completed', 'habit', 'h4', day12)

  assert.deepEqual(partialSummary.questsCompleted, [])
  const partialQuest = get(db2, 'SELECT * FROM weekly_quests WHERE id = ?', [questId])
  assert.equal(partialQuest.status, 'active')
  assert.equal(partialQuest.completed_at, null)
  assert.equal(partialQuest.progress_percent, 85)
  const partialReqs = all(db2, 'SELECT * FROM weekly_quest_requirements WHERE quest_id = ? ORDER BY sort_order', [questId])
  assert.equal(partialReqs[0].progress, 6)
  assert.equal(partialReqs[0].is_met, 1)
  assert.equal(partialReqs[1].progress, 4)
  assert.equal(partialReqs[1].is_met, 0)
  assert.equal(partialReqs[2].progress, 3)
  assert.equal(partialReqs[2].is_met, 0)

  const finalSummary = await record('habit_completed', 'habit', 'h5', day13)
  assert.deepEqual(finalSummary.rewards, { xp: 8, points: 1, companionXp: 4 })
  assert.deepEqual(finalSummary.bonusRewards, { xp: 45, points: 12, companionXp: 15 })
  assert.equal(finalSummary.questsCompleted.length, 1)
  const completedQuest = finalSummary.questsCompleted[0]
  assert.equal(completedQuest.id, questId)
  assert.equal(completedQuest.template_id, 'quest_balanced_week')
  assert.equal(completedQuest.status, 'completed')
  assert.equal(completedQuest.progress_percent, 100)
  assert.deepEqual(completedQuest.rewards, { xp: 45, points: 12, companionXp: 15, bonusItemCode: 'streak_shield' })
  assert.equal(completedQuest.requirements.length, 3)
  assert.ok(completedQuest.requirements.every(item => item.met))
  assert.equal(finalSummary.userXp, 145)
  assert.equal(finalSummary.pointsBalance, 23)
  assert.equal(finalSummary.companion.xp, 65)
  assert.equal(finalSummary.companion.level, 2)
  assert.equal(finalSummary.companion.stage, 'baby')

  const finishedQuest = get(db2, 'SELECT * FROM weekly_quests WHERE id = ?', [questId])
  assert.equal(finishedQuest.status, 'completed')
  assert.equal(finishedQuest.progress_percent, 100)
  assert.ok(finishedQuest.completed_at)
  const finishedReqs = all(db2, 'SELECT * FROM weekly_quest_requirements WHERE quest_id = ? ORDER BY sort_order', [questId])
  assert.deepEqual(finishedReqs.map(row => row.progress), [6, 5, 4])
  assert.deepEqual(finishedReqs.map(row => row.is_met), [1, 1, 1])

  const inventory = get(db2, 'SELECT * FROM user_reward_inventory WHERE item_code = ?', ['streak_shield'])
  assert.equal(inventory.quantity, 1)
  assert.equal(inventory.equipped, 0)

  assert.equal(count(db2, 'xp_transactions', 'WHERE reference_key = ?', [`xp:quest:${questId}`]), 1)
  assert.equal(get(db2, 'SELECT amount FROM xp_transactions WHERE reference_key = ?', [`xp:quest:${questId}`]).amount, 45)
  assert.equal(count(db2, 'point_transactions', 'WHERE reference_key = ?', [`pt:quest:${questId}`]), 1)
  assert.equal(get(db2, 'SELECT amount FROM point_transactions WHERE reference_key = ?', [`pt:quest:${questId}`]).amount, 12)
  assert.equal(count(db2, 'xp_transactions', 'WHERE reference_key = ?', [`cxp:quest:${questId}`]), 1)
  assert.equal(get(db2, 'SELECT amount FROM xp_transactions WHERE reference_key = ?', [`cxp:quest:${questId}`]).amount, 15)
  assert.equal(count(db2, 'companion_events', 'WHERE event_type = ?', ['quest_completed']), 1)

  const xpCountBefore = count(db2, 'xp_transactions')
  const pointCountBefore = count(db2, 'point_transactions')
  const refreshAgain = await refreshGamification(adapter2, { now: day13, challengeCount: 0, questCount: 0 })
  assert.deepEqual(refreshAgain.questsCompleted, [])
  assert.deepEqual(refreshAgain.bonusRewards, { xp: 0, points: 0, companionXp: 0 })
  assert.equal(count(db2, 'xp_transactions'), xpCountBefore)
  assert.equal(count(db2, 'point_transactions'), pointCountBefore)
  assert.equal(get(db2, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 1)
  assert.equal(get(db2, 'SELECT xp FROM user_progress WHERE id = 1').xp, 145)
  assert.equal(get(db2, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 23)
  db2.close()
})

test('daily bonus is granted once per local date and levels up from XP', async () => {
  const db = createTestDb({ withProgress: false })
  const adapter = createAdapter(db)

  const first = await awardDailyBonus(adapter, { date: '2025-02-10' }, { now: NOW })
  assert.equal(first.granted, true)
  assert.equal(first.date, '2025-02-10')
  assert.equal(first.amount, 25)
  assert.equal(first.xp, 25)
  assert.equal(first.levelBefore, 1)
  assert.equal(first.levelAfter, 1)
  assert.equal(first.levelUp, false)

  const progress = get(db, 'SELECT * FROM user_progress WHERE id = 1')
  assert.equal(progress.xp, 25)
  assert.equal(progress.daily_bonus_date, '2025-02-10')
  const ledger = all(db, 'SELECT * FROM xp_transactions')
  assert.equal(ledger.length, 1)
  assert.equal(ledger[0].reference_key, 'xp:daily_bonus:2025-02-10')
  assert.equal(ledger[0].amount, 25)
  assert.equal(ledger[0].source_type, 'daily_bonus')
  assert.equal(ledger[0].source_id, '2025-02-10')
  assert.equal(ledger[0].description, 'All tasks done daily bonus')

  const duplicate = await awardDailyBonus(adapter, { date: '2025-02-10' }, { now: noon(2, 10, 14) })
  assert.deepEqual(duplicate, { granted: false, duplicate: true, date: '2025-02-10' })
  assert.equal(count(db, 'xp_transactions'), 1)
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 25)

  const next = await awardDailyBonus(adapter, { date: '2025-02-11' }, { now: noon(2, 11) })
  assert.equal(next.granted, true)
  assert.equal(next.amount, 25)
  assert.equal(next.xp, 50)
  assert.equal(next.levelBefore, 1)
  assert.equal(next.levelAfter, 2)
  assert.equal(next.levelUp, true)
  assert.equal(get(db, 'SELECT level FROM user_progress WHERE id = 1').level, 2)
  assert.equal(get(db, 'SELECT daily_bonus_date FROM user_progress WHERE id = 1').daily_bonus_date, '2025-02-11')
  const levels = all(db, 'SELECT * FROM level_history ORDER BY id')
  assert.equal(levels.length, 1)
  assert.equal(levels[0].kind, 'user')
  assert.equal(levels[0].level, 2)
  assert.equal(levels[0].xp, 50)

  // Replaying an earlier date is blocked by the ledger key and does not move the bonus date.
  const oldDate = await awardDailyBonus(adapter, { date: '2025-02-10' }, { now: noon(2, 11) })
  assert.equal(oldDate.granted, false)
  assert.equal(oldDate.duplicate, true)
  assert.equal(count(db, 'xp_transactions'), 2)
  assert.equal(get(db, 'SELECT daily_bonus_date FROM user_progress WHERE id = 1').daily_bonus_date, '2025-02-11')
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 50)

  await assert.rejects(() => awardDailyBonus(adapter, { date: 'bad' }, { now: NOW }), /valid date/)
  const disabled = await awardDailyBonus(adapter, { date: '2025-02-12' }, { now: noon(2, 12), enabled: false })
  assert.deepEqual(disabled, { skipped: true })
  assert.equal(count(db, 'xp_transactions'), 2)
  db.close()
})
