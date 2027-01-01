import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  detectEnabledModules,
  recordActivity,
  refreshGamification,
  awardDailyBonus,
  awardBadge,
  purchaseItem,
  equipItem,
  useStreakProtection,
  createCompanion
} from '../../src/services/gamificationEngine.js'
import { getChallengeTemplate } from '../../src/utils/gamification/challengeTemplates.js'
import { getQuestTemplate } from '../../src/utils/gamification/questTemplates.js'
import {
  noon,
  NOW,
  NOW_ISO,
  createAdapter,
  createTestDb,
  enableModules,
  insertAchievement,
  equippedEffects,
  all,
  get,
  count
} from './helpers/gamificationTestUtils.mjs'

test('gamification state survives closing and reopening a file database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawn-gamification-'))
  const file = join(dir, 'persist.sqlite')
  try {
    const db = createTestDb({ file, pointsBalance: 200 })
    enableModules(db, ['tasks', 'habits'])
    const adapter = createAdapter(db)
    insertAchievement(db, { code: 'persist_badge', title: 'Persisted Badge', xpReward: 20 })

    const created = await createCompanion(adapter, { name: 'Mochi', species: 'mochi' }, { now: NOW })
    assert.equal(created.name, 'Mochi')

    const habitInput = { activityType: 'habit_completed', sourceType: 'habit', sourceId: 'h1', title: 'Evening walk' }
    const activity = await recordActivity(adapter, habitInput, { now: NOW, challengeCount: 0, questCount: 0 })
    assert.equal(activity.userXp, 8)
    assert.equal(activity.companion.xp, 4)

    const accent = await purchaseItem(adapter, { itemCode: 'accent_rose', idempotencyKey: 'accent-rose-persist' }, { now: NOW })
    assert.equal(accent.pointsBalance, 156)
    const shield = await purchaseItem(adapter, { itemCode: 'streak_shield', idempotencyKey: 'shield-persist' }, { now: NOW })
    assert.equal(shield.pointsBalance, 126)
    assert.equal(shield.quantity, 1)

    const equipped = await equipItem(adapter, { itemCode: 'accent_rose' }, { now: NOW })
    assert.equal(equipped.inventory.equipped, 1)

    const protection = await useStreakProtection(
      adapter,
      {
        streakType: 'habit',
        streakKey: 'h1',
        date: '2025-02-09',
        dates: ['2025-02-06', '2025-02-07', '2025-02-08']
      },
      { now: NOW }
    )
    assert.equal(protection.shieldsRemaining, 0)

    const badge = await awardBadge(adapter, { code: 'persist_badge' }, { now: NOW })
    assert.equal(badge.newlyUnlocked, true)
    assert.equal(badge.xp, 20)

    // Generate challenges and weekly quests for a day with no activities so nothing completes yet.
    const nextDay = noon(2, 11)
    const refreshed = await refreshGamification(adapter, { now: nextDay, challengeCount: 3, questCount: 2 })
    assert.equal(refreshed.date, '2025-02-11')
    assert.equal(refreshed.weekStart, '2025-02-10')

    const progressBefore = get(db, 'SELECT * FROM user_progress WHERE id = 1')
    assert.equal(progressBefore.xp, 28)
    assert.equal(progressBefore.points_balance, 126)
    assert.equal(progressBefore.lifetime_points_earned, 201)
    assert.equal(progressBefore.lifetime_points_spent, 75)
    assert.equal(progressBefore.level, 1)
    assert.equal(progressBefore.habits_completed, 1)
    const challengesBefore = all(db, 'SELECT id, template_id, status FROM daily_challenges ORDER BY id')
    const questsBefore = all(db, 'SELECT id, template_id, status FROM weekly_quests ORDER BY id')
    const requirementCount = count(db, 'weekly_quest_requirements')
    assert.equal(challengesBefore.length, 3)
    assert.equal(questsBefore.length, 2)
    assert.ok(requirementCount > 0)
    const xpCountBefore = count(db, 'xp_transactions')
    const pointCountBefore = count(db, 'point_transactions')
    const eventCountBefore = count(db, 'companion_events')
    const reactionCountBefore = count(db, 'companion_reactions')
    db.close()

    // Reopen the same file with a fresh connection and adapter.
    const db2 = new DatabaseSync(file)
    try {
    db2.exec('PRAGMA foreign_keys = ON')
    const adapter2 = createAdapter(db2)

    const progress = get(db2, 'SELECT * FROM user_progress WHERE id = 1')
    assert.equal(progress.xp, 28)
    assert.equal(progress.points_balance, 126)
    assert.equal(progress.lifetime_points_earned, 201)
    assert.equal(progress.lifetime_points_spent, 75)
    assert.equal(progress.level, 1)
    assert.equal(progress.habits_completed, 1)
    assert.equal(progress.daily_bonus_date, null)

    const companion = get(db2, 'SELECT * FROM virtual_companions WHERE id = 1')
    assert.equal(companion.name, 'Mochi')
    assert.equal(companion.species, 'mochi')
    assert.equal(companion.variant, 'classic')
    assert.equal(companion.xp, 4)
    assert.equal(companion.level, 1)
    assert.equal(companion.stage, 'baby')
    // The last persisted reaction is from the streak protection (relaxed).
    assert.equal(companion.mood, 'relaxed')
    assert.equal(companion.last_interaction_at, NOW_ISO)

    const rose = get(db2, "SELECT * FROM user_reward_inventory WHERE item_code = 'accent_rose'")
    assert.equal(rose.quantity, 1)
    assert.equal(rose.equipped, 1)
    const shieldRow = get(db2, "SELECT * FROM user_reward_inventory WHERE item_code = 'streak_shield'")
    assert.equal(shieldRow.quantity, 0)
    assert.equal(shieldRow.equipped, 0)
    assert.equal(equippedEffects(db2).accentPalette, 'rose')

    const purchases = all(db2, 'SELECT * FROM reward_purchases ORDER BY id')
    assert.deepEqual(purchases.map(row => row.item_code), ['accent_rose', 'streak_shield'])
    assert.deepEqual(purchases.map(row => row.idempotency_key), ['accent-rose-persist', 'shield-persist'])

    assert.equal(count(db2, 'xp_transactions'), xpCountBefore)
    assert.equal(count(db2, 'point_transactions'), pointCountBefore)
    assert.equal(count(db2, 'companion_events'), eventCountBefore)
    assert.equal(count(db2, 'companion_reactions'), reactionCountBefore)
    assert.equal(count(db2, 'streak_protection_usage'), 1)
    assert.equal(get(db2, 'SELECT unlocked_at FROM achievements WHERE code = ?', ['persist_badge']).unlocked_at, NOW_ISO)

    const challengesAfter = all(db2, 'SELECT id, template_id, status FROM daily_challenges ORDER BY id')
    assert.deepEqual(
      challengesAfter.map(row => ({ id: row.id, template_id: row.template_id, status: row.status })),
      challengesBefore.map(row => ({ id: row.id, template_id: row.template_id, status: row.status }))
    )
    const questsAfter = all(db2, 'SELECT id, template_id, status FROM weekly_quests ORDER BY id')
    assert.deepEqual(
      questsAfter.map(row => ({ id: row.id, template_id: row.template_id, status: row.status })),
      questsBefore.map(row => ({ id: row.id, template_id: row.template_id, status: row.status }))
    )
    assert.equal(count(db2, 'weekly_quest_requirements'), requirementCount)

    // Replays against the reopened database stay idempotent.
    const dupActivity = await recordActivity(adapter2, habitInput, { now: NOW, challengeCount: 0, questCount: 0 })
    assert.equal(dupActivity.duplicate, true)
    assert.deepEqual(dupActivity.rewards, { xp: 0, points: 0, companionXp: 0 })
    const dupPurchase = await purchaseItem(adapter2, { itemCode: 'accent_rose', idempotencyKey: 'accent-rose-persist' }, { now: NOW })
    assert.equal(dupPurchase.duplicate, true)
    assert.equal(dupPurchase.purchase.item_code, 'accent_rose')
    assert.equal(dupPurchase.pointsBalance, 126)
    await assert.rejects(
      () => purchaseItem(adapter2, { itemCode: 'accent_rose', idempotencyKey: 'accent-rose-other' }, { now: NOW }),
      /already own/
    )
    await assert.rejects(
      () => useStreakProtection(
        adapter2,
        { streakType: 'habit', streakKey: 'h1', date: '2025-02-09', dates: ['2025-02-06', '2025-02-07', '2025-02-08'] },
        { now: NOW }
      ),
      /already protected/i
    )
    const dupBadge = await awardBadge(adapter2, { code: 'persist_badge' }, { now: NOW })
    assert.equal(dupBadge.newlyUnlocked, false)
    const againRefreshed = await refreshGamification(adapter2, { now: nextDay, challengeCount: 3, questCount: 2 })
    assert.equal(againRefreshed.date, '2025-02-11')
    assert.deepEqual(againRefreshed.challengesCompleted, [])
    assert.deepEqual(againRefreshed.questsCompleted, [])
    assert.equal(count(db2, 'daily_challenges'), 3)
    assert.equal(count(db2, 'weekly_quests'), 2)
    assert.equal(count(db2, 'xp_transactions'), xpCountBefore)
    assert.equal(get(db2, 'SELECT xp FROM user_progress WHERE id = 1').xp, 28)
    assert.equal(get(db2, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 126)

    // Saved inventory still interacts correctly: buying a new shield stacks from the persisted zero.
    const refill = await purchaseItem(adapter2, { itemCode: 'streak_shield', idempotencyKey: 'shield-persist-2' }, { now: NOW })
    assert.equal(refill.pointsBalance, 96)
    assert.equal(refill.quantity, 1)
    const journalProtection = await useStreakProtection(
      adapter2,
      {
        streakType: 'journal',
        streakKey: 'main',
        date: '2025-02-09',
        dates: ['2025-02-06', '2025-02-07', '2025-02-08']
      },
      { now: NOW }
    )
    assert.equal(journalProtection.shieldsRemaining, 0)
    } finally {
      db2.close()
    }
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // Cleanup is best-effort on Windows if a handle lingers after a failed assertion.
    }
  }
})

test('local-date boundaries and ISO now strings follow settings.weekStart', async () => {
  const sundayLate = new Date(2025, 1, 9, 23, 59, 59) // Sunday local time
  const mondayEarly = new Date(2025, 1, 10, 0, 0, 1) // Monday local time

  // Week starts Monday: late Sunday still belongs to the previous Monday week.
  const db = createTestDb()
  enableModules(db, ['tasks'])
  const adapter = createAdapter(db)
  const sunday = await refreshGamification(adapter, {
    now: sundayLate.toISOString(),
    weekStart: 1,
    challengeCount: 2,
    questCount: 2
  })
  assert.equal(sunday.date, '2025-02-09')
  assert.equal(sunday.weekStart, '2025-02-03')
  assert.equal(sunday.weekEnd, '2025-02-09')
  assert.equal(count(db, 'daily_challenges', 'WHERE challenge_date = ?', ['2025-02-09']), 2)
  assert.equal(count(db, 'weekly_quests', 'WHERE week_start = ?', ['2025-02-03']), 2)

  // A single second later it is Monday: new day and new week, old active rows expire.
  const monday = await refreshGamification(adapter, {
    now: mondayEarly.toISOString(),
    weekStart: 1,
    challengeCount: 2,
    questCount: 2
  })
  assert.equal(monday.date, '2025-02-10')
  assert.equal(monday.weekStart, '2025-02-10')
  assert.equal(monday.weekEnd, '2025-02-16')
  assert.equal(count(db, 'daily_challenges', "WHERE challenge_date = '2025-02-09' AND status = 'expired'"), 2)
  assert.equal(count(db, 'daily_challenges', "WHERE challenge_date = '2025-02-10' AND status = 'active'"), 2)
  assert.equal(count(db, 'weekly_quests', "WHERE week_start = '2025-02-03' AND status = 'expired'"), 2)
  assert.equal(count(db, 'weekly_quests', "WHERE week_start = '2025-02-10' AND status = 'active'"), 2)
  assert.equal(count(db, 'weekly_quests', "WHERE week_start = '2025-02-03'"), 2, 'history is kept')
  db.close()

  // Week starts Sunday: Sunday late and Monday early fall in the same week.
  const db2 = createTestDb()
  enableModules(db2, ['tasks'])
  const adapter2 = createAdapter(db2)
  const sunWeek = await refreshGamification(adapter2, {
    now: sundayLate.toISOString(),
    weekStart: 0,
    challengeCount: 2,
    questCount: 2
  })
  assert.equal(sunWeek.date, '2025-02-09')
  assert.equal(sunWeek.weekStart, '2025-02-09')
  assert.equal(sunWeek.weekEnd, '2025-02-15')
  const monWeek = await refreshGamification(adapter2, {
    now: mondayEarly.toISOString(),
    weekStart: 0,
    challengeCount: 2,
    questCount: 2
  })
  assert.equal(monWeek.date, '2025-02-10')
  assert.equal(monWeek.weekStart, '2025-02-09')
  assert.equal(monWeek.weekEnd, '2025-02-15')
  assert.equal(count(db2, 'weekly_quests', "WHERE week_start = '2025-02-09' AND status = 'active'"), 2)
  assert.equal(count(db2, 'weekly_quests', "WHERE week_start = '2025-02-09' AND status = 'expired'"), 0)
  assert.equal(count(db2, 'daily_challenges', "WHERE challenge_date = '2025-02-09' AND status = 'expired'"), 2)
  assert.equal(count(db2, 'daily_challenges', "WHERE challenge_date = '2025-02-10' AND status = 'active'"), 2)

  // ISO string timestamps use the local calendar date for activity rows.
  const sundayActivity = await recordActivity(
    adapter2,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 'late-sunday' },
    { now: sundayLate.toISOString(), weekStart: 0, challengeCount: 0, questCount: 0 }
  )
  assert.equal(sundayActivity.localDate, '2025-02-09')
  const mondayActivity = await recordActivity(
    adapter2,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 'early-monday' },
    { now: mondayEarly.toISOString(), weekStart: 0, challengeCount: 0, questCount: 0 }
  )
  assert.equal(mondayActivity.localDate, '2025-02-10')
  assert.equal(
    get(db2, 'SELECT local_date FROM gamification_activities WHERE source_id = ?', ['late-sunday']).local_date,
    '2025-02-09'
  )
  assert.equal(
    get(db2, 'SELECT local_date FROM gamification_activities WHERE source_id = ?', ['early-monday']).local_date,
    '2025-02-10'
  )
  assert.equal(
    get(db2, 'SELECT COUNT(*) AS total FROM xp_transactions WHERE reference_key IN (?, ?)', [
      'xp:activity:task_completed:task:late-sunday',
      'xp:activity:task_completed:task:early-monday'
    ]).total,
    2
  )
  db2.close()
})

test('detectEnabledModules probes real tables safely and gates generated content', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)

  assert.deepEqual(await detectEnabledModules(adapter), ['life_areas'])

  // An empty real table does not count as an enabled module.
  db.exec('CREATE TABLE tasks (id INTEGER PRIMARY KEY)')
  assert.deepEqual(await detectEnabledModules(adapter), ['life_areas'])

  db.exec('INSERT INTO tasks (id) VALUES (1)')
  assert.deepEqual(await detectEnabledModules(adapter), ['tasks', 'life_areas'])

  // Modules enabled later are picked up on the next call.
  enableModules(db, ['habits'])
  assert.deepEqual(await detectEnabledModules(adapter), ['tasks', 'habits', 'life_areas'])

  const enabled = new Set(await detectEnabledModules(adapter))
  await refreshGamification(adapter, { now: NOW, challengeCount: 6, questCount: 6 })
  const challenges = all(db, 'SELECT * FROM daily_challenges ORDER BY id')
  const quests = all(db, 'SELECT * FROM weekly_quests ORDER BY id')
  assert.ok(challenges.length > 0)
  assert.ok(quests.length > 0)
  assert.ok(challenges.length <= 6)
  assert.ok(quests.length <= 6)
  for (const row of challenges) {
    const template = getChallengeTemplate(row.template_id)
    assert.ok(template, `challenge template ${row.template_id} exists`)
    for (const module of template.modules || []) {
      assert.ok(enabled.has(module), `challenge ${row.template_id} requires enabled module ${module}`)
    }
  }
  for (const row of quests) {
    const template = getQuestTemplate(row.template_id)
    assert.ok(template, `quest template ${row.template_id} exists`)
    for (const module of template.modules || []) {
      assert.ok(enabled.has(module), `quest ${row.template_id} requires enabled module ${module}`)
    }
  }
  db.close()
})

test('disabled gamification returns skipped results without touching the database', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)

  const activity = await recordActivity(
    adapter,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 'disabled-1' },
    { now: NOW, enabled: false }
  )
  assert.deepEqual(activity, { skipped: true, reason: 'disabled' })
  // Input validation is bypassed when the feature is disabled.
  const invalid = await recordActivity(adapter, { activityType: 'bogus' }, { now: NOW, enabled: false })
  assert.deepEqual(invalid, { skipped: true, reason: 'disabled' })

  const refreshed = await refreshGamification(adapter, { now: NOW, enabled: false })
  assert.deepEqual(refreshed, { skipped: true, challengesCompleted: [], questsCompleted: [] })

  const bonus = await awardDailyBonus(adapter, { date: '2025-02-10' }, { now: NOW, enabled: false })
  assert.deepEqual(bonus, { skipped: true })

  assert.equal(count(db, 'gamification_activities'), 0)
  assert.equal(count(db, 'daily_challenges'), 0)
  assert.equal(count(db, 'weekly_quests'), 0)
  assert.equal(count(db, 'xp_transactions'), 0)
  assert.equal(count(db, 'point_transactions'), 0)
  assert.equal(count(db, 'level_history'), 0)
  // The pre-seeded progress row stays untouched and no row is created when absent.
  const progress = get(db, 'SELECT * FROM user_progress WHERE id = 1')
  assert.equal(progress.xp, 0)
  assert.equal(progress.daily_bonus_date, null)
  db.close()

  const db2 = createTestDb({ withProgress: false })
  const adapter2 = createAdapter(db2)
  await recordActivity(adapter2, { activityType: 'task_completed', sourceType: 'task', sourceId: 'x' }, { now: NOW, enabled: false })
  await refreshGamification(adapter2, { now: NOW, enabled: false })
  await awardDailyBonus(adapter2, { date: '2025-02-10' }, { now: NOW, enabled: false })
  assert.equal(count(db2, 'user_progress'), 0)
  db2.close()
})

test('recordActivity validates inputs and applies default title and metadata fallbacks', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)

  await assert.rejects(
    () => recordActivity(adapter, { activityType: 'bogus', sourceType: 'task', sourceId: '1' }, { now: NOW }),
    /Unsupported activity type: bogus/
  )
  await assert.rejects(
    () => recordActivity(adapter, { sourceType: 'task', sourceId: '1' }, { now: NOW }),
    /Unsupported activity type:/
  )
  await assert.rejects(
    () => recordActivity(adapter, { activityType: 'task_completed', sourceType: '', sourceId: '1' }, { now: NOW }),
    /source is required/i
  )
  await assert.rejects(
    () => recordActivity(adapter, { activityType: 'task_completed', sourceType: 'task', sourceId: null }, { now: NOW }),
    /source is required/i
  )
  await assert.rejects(
    () => recordActivity(adapter, { activityType: 'task_completed', sourceType: 'task', sourceId: undefined }, { now: NOW }),
    /source is required/i
  )
  assert.equal(count(db, 'gamification_activities'), 0)
  assert.equal(count(db, 'xp_transactions'), 0)

  const options = { now: NOW, challengeCount: 0, questCount: 0 }
  const withMeta = await recordActivity(
    adapter,
    {
      activityType: 'task_completed',
      sourceType: 'task',
      sourceId: 'meta-1',
      metadata: { priority: 'high', count: 2 }
    },
    options
  )
  assert.equal(withMeta.duplicate, false)
  const first = get(db, 'SELECT * FROM gamification_activities WHERE id = ?', [withMeta.activityId])
  assert.equal(first.title, 'Task completed')
  assert.equal(first.metadata, '{"priority":"high","count":2}')
  assert.equal(first.occurred_at, NOW_ISO)
  assert.equal(first.created_at, NOW_ISO)
  assert.equal(get(db, 'SELECT description FROM xp_transactions WHERE source_id = ?', ['meta-1']).description, 'Task completed')

  // Numeric source ids are stored as text, long titles clamp to 160 chars and metadata falls back.
  const longTitle = 'x'.repeat(200)
  const clamped = await recordActivity(
    adapter,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 42, title: longTitle },
    options
  )
  const second = get(db, 'SELECT * FROM gamification_activities WHERE id = ?', [clamped.activityId])
  assert.equal(second.source_id, '42')
  assert.equal(second.title.length, 160)
  assert.equal(second.metadata, '{}')
  assert.equal(get(db, 'SELECT source_id FROM xp_transactions WHERE source_id = ?', ['42']).source_id, '42')
  assert.equal(
    count(db, 'xp_transactions', 'WHERE reference_key = ?', ['xp:activity:task_completed:task:42']),
    1
  )
  assert.equal(
    count(db, 'point_transactions', 'WHERE reference_key = ?', ['pt:activity:task_completed:task:42']),
    1
  )

  // Metadata provided as a JSON string is parsed; malformed or primitive values fall back to {}.
  const parsed = await recordActivity(
    adapter,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 'meta-2', metadata: '{"from":"string"}' },
    options
  )
  assert.equal(get(db, 'SELECT metadata FROM gamification_activities WHERE id = ?', [parsed.activityId]).metadata, '{"from":"string"}')
  const malformed = await recordActivity(
    adapter,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 'meta-3', metadata: 'not json' },
    options
  )
  assert.equal(get(db, 'SELECT metadata FROM gamification_activities WHERE id = ?', [malformed.activityId]).metadata, '{}')
  const numericMeta = await recordActivity(
    adapter,
    { activityType: 'task_completed', sourceType: 'task', sourceId: 'meta-4', metadata: 7 },
    options
  )
  assert.equal(get(db, 'SELECT metadata FROM gamification_activities WHERE id = ?', [numericMeta.activityId]).metadata, '{}')

  // Tracker-only activities also receive the rule label as their default title.
  const tracker = await recordActivity(
    adapter,
    { activityType: 'priority_task_completed', sourceType: 'task', sourceId: 'tracker-1' },
    options
  )
  const trackerRow = get(db, 'SELECT * FROM gamification_activities WHERE id = ?', [tracker.activityId])
  assert.equal(trackerRow.title, 'Priority task completed')
  assert.equal(trackerRow.metadata, '{}')
  assert.equal(tracker.trackerOnly, true)
  assert.equal(tracker.rewards.xp, 0)
  db.close()
})
