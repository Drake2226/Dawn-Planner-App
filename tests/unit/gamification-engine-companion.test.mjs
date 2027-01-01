import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createCompanion,
  renameCompanion,
  recordActivity,
  refreshGamification,
  useStreakProtection,
  autoProtectStreak,
  awardBadge
} from '../../src/services/gamificationEngine.js'
import { REACTION_LINES } from '../../src/utils/gamification/companion.js'
import {
  noon,
  NOW,
  NOW_ISO,
  createAdapter,
  createTestDb,
  addInventory,
  insertAchievement,
  insertUsage,
  all,
  get,
  count
} from './helpers/gamificationTestUtils.mjs'

test('companion creation validates input, stores defaults and logs a creation event', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)

  await assert.rejects(() => createCompanion(adapter, { name: '   ', species: 'sprout' }, { now: NOW }), /name/i)
  await assert.rejects(() => createCompanion(adapter, { name: 'Pip', species: 'dragon' }, { now: NOW }), /species/i)
  await assert.rejects(() => createCompanion(adapter, {}, { now: NOW }), /name/i)
  assert.equal(count(db, 'virtual_companions'), 0)
  assert.equal(count(db, 'companion_events'), 0)

  const longName = 'abcdefghij'.repeat(4)
  const created = await createCompanion(adapter, { name: `  ${longName}  `, species: 'sprout' }, { now: NOW })
  assert.equal(created.id, 1)
  assert.equal(created.name.length, 24)
  assert.equal(created.name, longName.slice(0, 24))
  assert.equal(created.species, 'sprout')
  assert.equal(created.variant, 'classic')
  assert.equal(created.xp, 0)
  assert.equal(created.level, 1)
  assert.equal(created.stage, 'baby')
  assert.equal(created.mood, 'happy')
  assert.equal(created.last_interaction_at, NOW_ISO)
  assert.equal(created.created_at, NOW_ISO)
  assert.equal(created.updated_at, NOW_ISO)
  assert.equal(created.equipped_hat, null)
  assert.equal(created.equipped_face, null)
  assert.equal(created.equipped_neck, null)
  assert.equal(created.equipped_back, null)
  assert.equal(created.equipped_background, null)
  assert.equal(created.equipped_animation, null)

  const events = all(db, 'SELECT * FROM companion_events')
  assert.equal(events.length, 1)
  assert.equal(events[0].event_type, 'companion_created')
  assert.equal(events[0].title, `${longName.slice(0, 24)} moved in!`)
  assert.equal(events[0].description, 'A new companion joined your journey.')
  assert.equal(events[0].xp_delta, 0)
  assert.equal(events[0].mood, 'happy')
  assert.equal(events[0].source_type, 'companion')
  assert.equal(events[0].source_id, '1')
  assert.equal(events[0].created_at, NOW_ISO)

  await assert.rejects(() => createCompanion(adapter, { name: 'Second', species: 'pip' }, { now: NOW }), /already here/)
  assert.equal(count(db, 'virtual_companions'), 1)
  assert.equal(count(db, 'companion_events'), 1)
  db.close()
})

test('renameCompanion trims names, requires an existing companion and never touches XP', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)

  await assert.rejects(() => renameCompanion(adapter, { name: 'Pip' }, { now: NOW }), /Create your companion first/)
  await createCompanion(adapter, { name: 'Pip', species: 'pip' }, { now: NOW })
  await assert.rejects(() => renameCompanion(adapter, { name: '  ' }, { now: NOW }), /name/i)
  await assert.rejects(() => renameCompanion(adapter, {}, { now: NOW }), /name/i)

  const later = noon(2, 11)
  const renamed = await renameCompanion(adapter, { name: '  Pippa Pip  ' }, { now: later })
  assert.equal(renamed.name, 'Pippa Pip')
  assert.equal(renamed.updated_at, later.toISOString())
  assert.equal(renamed.last_interaction_at, NOW_ISO)
  assert.equal(renamed.xp, 0)
  assert.equal(renamed.level, 1)
  assert.equal(count(db, 'companion_events'), 1)
  db.close()
})

test('companion XP accrues separately, levels up and advances stage thresholds', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  await createCompanion(adapter, { name: 'Sprout', species: 'sprout' }, { now: NOW })

  // Seed just below a level boundary (level 2 ends at 159 XP; level 3 starts at 160).
  db.prepare("UPDATE virtual_companions SET xp = 156, level = 2, stage = 'baby' WHERE id = 1").run()
  const first = await recordActivity(
    adapter,
    { activityType: 'habit_completed', sourceType: 'habit', sourceId: 'h1', title: 'Morning stretch' },
    { now: NOW, challengeCount: 0, questCount: 0 }
  )
  assert.equal(first.userXp, 8)
  assert.equal(first.companion.xp, 160)
  assert.equal(first.companion.level, 3)
  assert.equal(first.companion.stage, 'growing')
  const companion = get(db, 'SELECT * FROM virtual_companions WHERE id = 1')
  assert.equal(companion.xp, 160)
  assert.equal(companion.level, 3)
  assert.equal(companion.stage, 'growing')
  // User progress is untouched by companion level-ups.
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 8)
  assert.equal(get(db, 'SELECT level FROM user_progress WHERE id = 1').level, 1)
  assert.equal(get(db, 'SELECT COUNT(*) AS total FROM level_history WHERE kind = ?', ['user']).total, 0)
  const compLevels = all(db, "SELECT * FROM level_history WHERE kind = 'companion' ORDER BY id")
  assert.equal(compLevels.length, 1)
  assert.equal(compLevels[0].level, 3)
  assert.equal(compLevels[0].xp, 160)

  const event = get(db, "SELECT * FROM companion_events WHERE event_type = 'habit_completed'")
  assert.equal(event.title, 'Morning stretch')
  assert.equal(event.description, '+4 companion XP')
  assert.equal(event.xp_delta, 4)
  assert.equal(event.mood, 'encouraging')
  assert.equal(event.source_type, 'habit')
  assert.equal(event.source_id, 'h1')

  // Seed just below the Growing -> Grown boundary (level 5 starts at 640 XP).
  db.prepare("UPDATE virtual_companions SET xp = 636, level = 4, stage = 'growing' WHERE id = 1").run()
  const second = await recordActivity(
    adapter,
    { activityType: 'habit_completed', sourceType: 'habit', sourceId: 'h2' },
    { now: NOW, challengeCount: 0, questCount: 0 }
  )
  assert.equal(second.companion.xp, 640)
  assert.equal(second.companion.level, 5)
  assert.equal(second.companion.stage, 'grown')
  const compLevelsAfter = all(db, "SELECT * FROM level_history WHERE kind = 'companion' ORDER BY id")
  assert.deepEqual(compLevelsAfter.map(row => row.level), [3, 5])

  db.close()
})

test('refreshGamification sends a gentle return-after-break reaction once per break', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  await createCompanion(adapter, { name: 'Sprout', species: 'sprout' }, { now: NOW })

  // Two days away is not a break yet.
  const shortBreak = await refreshGamification(adapter, { now: noon(2, 12), challengeCount: 0, questCount: 0 })
  assert.equal(shortBreak.returnReaction, null)
  assert.equal(count(db, 'companion_reactions', 'WHERE trigger = ?', ['return_after_break']), 0)

  // Three or more days away triggers one warm welcome-back reaction.
  const later = noon(2, 14)
  const longBreak = await refreshGamification(adapter, { now: later, challengeCount: 0, questCount: 0 })
  assert.equal(longBreak.returnReaction.trigger, 'return_after_break')
  assert.equal(longBreak.returnReaction.mood, 'encouraging')
  assert.equal(longBreak.returnReaction.message, REACTION_LINES.return_after_break[0])
  const companion = get(db, 'SELECT * FROM virtual_companions WHERE id = 1')
  assert.equal(companion.mood, 'encouraging')
  assert.equal(companion.last_interaction_at, later.toISOString())
  assert.equal(count(db, 'companion_reactions', 'WHERE trigger = ?', ['return_after_break']), 1)

  // Re-running on the same day does not repeat the reaction.
  const repeated = await refreshGamification(adapter, { now: noon(2, 14, 18), challengeCount: 0, questCount: 0 })
  assert.equal(repeated.returnReaction, null)
  assert.equal(count(db, 'companion_reactions', 'WHERE trigger = ?', ['return_after_break']), 1)

  // No reaction is generated for someone who never created a companion.
  const db2 = createTestDb()
  const adapter2 = createAdapter(db2)
  const none = await refreshGamification(adapter2, { now: NOW, challengeCount: 0, questCount: 0 })
  assert.equal(none.returnReaction, null)
  assert.equal(count(db2, 'companion_reactions'), 0)
  db2.close()
  db.close()
})

test('useStreakProtection validates rules, spends shields and records usage once per date', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  await createCompanion(adapter, { name: 'Mochi', species: 'mochi' }, { now: NOW })
  addInventory(db, 'streak_shield', 3)

  const dates = ['2025-02-06', '2025-02-07', '2025-02-08']
  const base = { streakType: 'habit', streakKey: '7', date: '2025-02-09', dates }

  await assert.rejects(() => useStreakProtection(adapter, { ...base, streakType: '' }, { now: NOW }), /Choose a streak to protect/)
  await assert.rejects(() => useStreakProtection(adapter, { ...base, streakKey: '' }, { now: NOW }), /Choose a streak to protect/)
  await assert.rejects(() => useStreakProtection(adapter, { ...base, date: 'bad' }, { now: NOW }), /valid date/i)
  await assert.rejects(() => useStreakProtection(adapter, { ...base, date: '2025-02-10' }, { now: NOW }), /missed day before today/i)
  await assert.rejects(() => useStreakProtection(adapter, { ...base, date: '2025-02-04' }, { now: NOW }), /outside the protection window/i)
  await assert.rejects(
    () => useStreakProtection(adapter, { ...base, dates: [...dates, '2025-02-09'] }, { now: NOW }),
    /already has a real record/i
  )
  await assert.rejects(
    () => useStreakProtection(adapter, { ...base, dates: ['2025-02-07'] }, { now: NOW }),
    /Only a recent streak can be protected/
  )
  await assert.rejects(
    () => useStreakProtection(adapter, { ...base, dates: ['2025-02-07', '2025-02-08'] }, { now: NOW }),
    /at least 3 days/
  )
  // Nothing was spent by any rejected attempt.
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 3)
  assert.equal(count(db, 'streak_protection_usage'), 0)
  assert.equal(count(db, 'companion_reactions'), 0)

  const ok = await useStreakProtection(adapter, base, { now: NOW })
  assert.equal(ok.ok, true)
  assert.equal(ok.streakBefore, 3)
  assert.equal(ok.shieldsRemaining, 2)
  assert.equal(ok.usage.streak_type, 'habit')
  assert.equal(ok.usage.streak_key, '7')
  assert.equal(ok.usage.protected_date, '2025-02-09')
  assert.equal(ok.usage.shields_spent, 1)
  assert.equal(ok.usage.created_at, NOW_ISO)
  assert.equal(ok.companionReaction.trigger, 'streak_protected')
  assert.equal(ok.companionReaction.mood, 'relaxed')
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 2)
  assert.equal(get(db, 'SELECT mood FROM virtual_companions WHERE id = 1').mood, 'relaxed')

  // The same date cannot be protected twice for the same streak.
  await assert.rejects(
    () => useStreakProtection(adapter, { ...base, dates: [...dates, '2025-02-09'] }, { now: NOW }),
    /already has a real record/i
  )
  await assert.rejects(
    () => useStreakProtection(adapter, { ...base, dates: [...dates] }, { now: NOW }),
    /already protected/i
  )
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 2)
  assert.equal(count(db, 'streak_protection_usage'), 1)

  // Another streak may protect the same date independently.
  const other = await useStreakProtection(adapter, { ...base, streakType: 'journal', streakKey: 'main' }, { now: NOW })
  assert.equal(other.shieldsRemaining, 1)
  assert.equal(count(db, 'streak_protection_usage'), 2)

  // A wider window allows protecting an older missed day inside the streak.
  const wider = await useStreakProtection(
    adapter,
    { ...base, streakType: 'workout', streakKey: '4', date: '2025-02-08', dates: ['2025-02-05', '2025-02-06', '2025-02-07'], rules: { windowDays: 3 } },
    { now: NOW }
  )
  assert.equal(wider.ok, true)
  assert.equal(wider.streakBefore, 3)
  assert.equal(wider.shieldsRemaining, 0)

  // Rule variations: minStreak and cost are enforced; missing inventory fails safely.
  db.prepare("UPDATE user_reward_inventory SET quantity = 2 WHERE item_code = 'streak_shield'").run()
  await assert.rejects(
    () => useStreakProtection(adapter, { ...base, streakType: 'overall', streakKey: 'all', rules: { minStreak: 4 } }, { now: NOW }),
    /at least 4 days/
  )
  const doubleCost = await useStreakProtection(
    adapter,
    { streakType: 'overall', streakKey: 'all', date: '2025-02-09', dates, rules: { cost: 2 } },
    { now: NOW }
  )
  assert.equal(doubleCost.shieldsRemaining, 0)
  assert.equal(doubleCost.usage.shields_spent, 2)
  await assert.rejects(
    () => useStreakProtection(adapter, { streakType: 'gratitude', streakKey: 'g', date: '2025-02-09', dates }, { now: NOW }),
    /No Streak Shield available/
  )
  assert.equal(count(db, 'streak_protection_usage', "WHERE streak_key = 'g'"), 0)

  // Rolling limit: 3 protections within 30 days block a fourth for the same streak.
  db.prepare("UPDATE user_reward_inventory SET quantity = 5 WHERE item_code = 'streak_shield'").run()
  insertUsage(db, { streakType: 'selfcare', streakKey: 'r1', date: '2025-01-20' })
  insertUsage(db, { streakType: 'selfcare', streakKey: 'r1', date: '2025-01-25' })
  insertUsage(db, { streakType: 'selfcare', streakKey: 'r1', date: '2025-01-30' })
  await assert.rejects(
    () => useStreakProtection(adapter, { streakType: 'selfcare', streakKey: 'r1', date: '2025-02-09', dates }, { now: NOW }),
    /up to 3 days in 30 days/
  )
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 5)
  assert.equal(count(db, 'streak_protection_usage', "WHERE streak_key = 'r1'"), 3)
  db.close()
})

test('autoProtectStreak only runs in auto mode and protects the most recent eligible missed day', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  addInventory(db, 'streak_shield', 2)
  const dates = ['2025-02-06', '2025-02-07', '2025-02-08']

  const manual = await autoProtectStreak(adapter, { streakType: 'habit', streakKey: '1', dates, rules: {} }, { now: NOW })
  assert.deepEqual(manual, { protected: false, reason: 'manual_mode' })
  assert.equal(count(db, 'streak_protection_usage'), 0)
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 2)

  const auto = await autoProtectStreak(
    adapter,
    { streakType: 'habit', streakKey: '1', dates, rules: { mode: 'auto' } },
    { now: NOW }
  )
  assert.equal(auto.protected, true)
  assert.equal(auto.date, '2025-02-09')
  assert.equal(auto.shieldsRemaining, 1)
  assert.equal(auto.streakBefore, 3)
  assert.equal(auto.usage.protected_date, '2025-02-09')
  assert.equal(count(db, 'streak_protection_usage'), 1)

  // Yesterday is now covered, so a second run has nothing to protect.
  const again = await autoProtectStreak(
    adapter,
    { streakType: 'habit', streakKey: '1', dates: [...dates, '2025-02-09'], rules: { mode: 'auto' } },
    { now: NOW }
  )
  assert.deepEqual(again, { protected: false, reason: 'not_eligible' })
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 1)

  // Without shields auto mode declines without failing or recording anything.
  db.prepare("DELETE FROM user_reward_inventory WHERE item_code = 'streak_shield'").run()
  const noShields = await autoProtectStreak(
    adapter,
    { streakType: 'journal', streakKey: 'j', dates, rules: { mode: 'auto' } },
    { now: NOW }
  )
  assert.deepEqual(noShields, { protected: false, reason: 'not_eligible' })
  assert.equal(count(db, 'streak_protection_usage', "WHERE streak_key = 'j'"), 0)

  // Wider window falls back to the most recent protectable missed day.
  const db2 = createTestDb()
  const adapter2 = createAdapter(db2)
  addInventory(db2, 'streak_shield', 3)
  const wider = await autoProtectStreak(
    adapter2,
    {
      streakType: 'habit',
      streakKey: '2',
      dates: ['2025-02-04', '2025-02-05', '2025-02-06', '2025-02-07'],
      rules: { mode: 'auto', windowDays: 3 }
    },
    { now: NOW }
  )
  assert.equal(wider.protected, true)
  assert.equal(wider.date, '2025-02-08')
  assert.equal(wider.streakBefore, 4)
  assert.equal(wider.shieldsRemaining, 2)

  // Custom cost is honored by auto protection as well.
  const costly = await autoProtectStreak(
    adapter2,
    {
      streakType: 'workout',
      streakKey: 'w',
      dates: ['2025-02-06', '2025-02-07', '2025-02-08'],
      rules: { mode: 'auto', cost: 2 }
    },
    { now: NOW }
  )
  assert.equal(costly.protected, true)
  assert.equal(costly.shieldsRemaining, 0)
  assert.equal(costly.usage.shields_spent, 2)
  db.close()
  db2.close()
})

test('awardBadge unlocks achievements once with XP ledger entries and optional shields', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  insertAchievement(db, { code: 'first_steps', title: 'First Steps', xpReward: 15 })
  insertAchievement(db, { code: 'big_goal', title: 'Big Goal', xpReward: 5 })
  insertAchievement(db, { code: 'quiet', title: 'Quiet Badge', xpReward: 0 })
  insertAchievement(db, { code: 'already', title: 'Already Unlocked', xpReward: 20, unlockedAt: '2025-01-01T00:00:00.000Z' })

  const missing = await awardBadge(adapter, { code: 'nope' }, { now: NOW })
  assert.deepEqual(missing, { newlyUnlocked: false, missing: true })

  const already = await awardBadge(adapter, { code: 'already' }, { now: NOW })
  assert.equal(already.newlyUnlocked, false)
  assert.equal(already.achievement.unlocked_at, '2025-01-01T00:00:00.000Z')
  assert.equal(count(db, 'xp_transactions'), 0)

  const first = await awardBadge(adapter, { code: 'first_steps' }, { now: NOW })
  assert.equal(first.newlyUnlocked, true)
  assert.equal(first.xp, 15)
  assert.equal(first.levelBefore, 1)
  assert.equal(first.levelAfter, 1)
  assert.equal(first.levelUp, false)
  assert.equal(first.shieldGranted, false)
  assert.equal(first.achievement.unlocked_at, NOW_ISO)
  assert.equal(get(db, 'SELECT unlocked_at FROM achievements WHERE code = ?', ['first_steps']).unlocked_at, NOW_ISO)
  const xpRow = get(db, 'SELECT * FROM xp_transactions WHERE reference_key = ?', ['xp:achievement:first_steps'])
  assert.equal(xpRow.kind, 'user')
  assert.equal(xpRow.amount, 15)
  assert.equal(xpRow.source_type, 'achievement')
  assert.equal(xpRow.source_id, 'first_steps')
  assert.equal(xpRow.description, 'Badge: First Steps')
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 15)

  // Unlocking again is idempotent and never re-awards.
  const repeat = await awardBadge(adapter, { code: 'first_steps' }, { now: noon(2, 11) })
  assert.equal(repeat.newlyUnlocked, false)
  assert.equal(repeat.achievement.unlocked_at, NOW_ISO)
  assert.equal(count(db, 'xp_transactions', 'WHERE reference_key = ?', ['xp:achievement:first_steps']), 1)
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 15)

  // Explicit xpReward override takes precedence and can cross a level, with a custom title and shield.
  const big = await awardBadge(adapter, { code: 'big_goal', xpReward: 60, grantShield: true, title: 'Big Goal Done' }, { now: NOW })
  assert.equal(big.newlyUnlocked, true)
  assert.equal(big.xp, 60)
  assert.equal(big.levelBefore, 1)
  assert.equal(big.levelAfter, 2)
  assert.equal(big.levelUp, true)
  assert.equal(big.shieldGranted, true)
  assert.equal(get(db, 'SELECT description FROM xp_transactions WHERE reference_key = ?', ['xp:achievement:big_goal']).description, 'Badge: Big Goal Done')
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 75)
  assert.equal(get(db, 'SELECT level FROM user_progress WHERE id = 1').level, 2)
  assert.equal(get(db, 'SELECT COUNT(*) AS total FROM level_history').total, 1)
  assert.equal(get(db, 'SELECT * FROM level_history').kind, 'user')
  assert.equal(get(db, 'SELECT * FROM level_history').level, 2)
  assert.equal(get(db, 'SELECT * FROM level_history').xp, 50)
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 1)
  assert.equal(get(db, 'SELECT equipped FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).equipped, 0)

  // A zero reward badge unlocks without creating an XP ledger row.
  const quiet = await awardBadge(adapter, { code: 'quiet', grantShield: true }, { now: NOW })
  assert.equal(quiet.newlyUnlocked, true)
  assert.equal(quiet.xp, 0)
  assert.equal(quiet.levelUp, false)
  assert.equal(get(db, 'SELECT unlocked_at FROM achievements WHERE code = ?', ['quiet']).unlocked_at, NOW_ISO)
  assert.equal(count(db, 'xp_transactions', 'WHERE reference_key = ?', ['xp:achievement:quiet']), 0)
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 2)
  assert.equal(get(db, 'SELECT xp FROM user_progress WHERE id = 1').xp, 75)

  // A missing shield item definition never blocks unlocking.
  const db2 = createTestDb()
  const adapter2 = createAdapter(db2)
  insertAchievement(db2, { code: 'no_item', title: 'No Item', xpReward: 10 })
  db2.prepare("DELETE FROM reward_items WHERE code = 'streak_shield'").run()
  const noShield = await awardBadge(adapter2, { code: 'no_item', grantShield: true }, { now: NOW })
  assert.equal(noShield.newlyUnlocked, true)
  assert.equal(noShield.xp, 10)
  assert.equal(noShield.shieldGranted, false)
  assert.equal(get(db2, 'SELECT xp FROM user_progress WHERE id = 1').xp, 10)
  db2.close()
  db.close()
})
