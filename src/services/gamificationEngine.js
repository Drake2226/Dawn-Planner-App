// Database-backed gamification engine. All functions accept an injected
// adapter ({ query, run, insert, transaction }) so the same code runs against
// the Capacitor SQLite connection in the app and node:sqlite in tests.
// No Vue, Pinia or app-alias imports belong in this file.

import { isValidActivityType, getActivityRule, rewardFor } from '../utils/gamification/activityRules.js'
import { levelFromXp, levelInfo, xpForLevel, levelsCrossed, XP_REWARDS } from '../utils/gamification/progression.js'
import { dayKey, localDateOf, weekBounds } from '../utils/gamification/periods.js'
import {
  selectDailyChallenges,
  templateToChallengeRow,
  challengeProgressFromActivities
} from '../utils/gamification/challengeTemplates.js'
import {
  selectWeeklyQuests,
  templateToQuestRow,
  requirementProgress,
  requirementActivityTypes,
  questProgressSummary
} from '../utils/gamification/questTemplates.js'
import {
  buildReaction,
  companionLevelFromXp,
  companionStageForLevel,
  isReturnAfterBreak,
  COMPANION_NAME_MAX,
  COMPANION_SPECIES_IDS
} from '../utils/gamification/companion.js'
import {
  normalizeProtectionRules,
  validateProtection,
  findAutoProtectDate
} from '../utils/gamification/streakProtection.js'
import { parseEffectValue } from '../utils/gamification/catalog.js'

const DEFAULT_SHIELD_ITEM = 'streak_shield'

function toInt(value, fallback = 0) {
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? number : fallback
}

function isoNow(now) {
  const date = now instanceof Date ? now : (now ? new Date(now) : new Date())
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function safeJson(value, fallback = {}) {
  if (value && typeof value === 'object') return value
  try {
    const parsed = JSON.parse(value || '')
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

async function ensureProgressRow(tx, nowISO) {
  await tx.run(
    `INSERT OR IGNORE INTO user_progress
      (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written, created_at, updated_at)
     VALUES (1, 0, NULL, 0, 0, 0, ?, ?)`,
    [nowISO, nowISO]
  )
}

export async function getProgressRow(tx) {
  const rows = await tx.query('SELECT * FROM user_progress WHERE id = 1')
  return rows[0] || null
}

async function getCompanionRow(tx) {
  const rows = await tx.query('SELECT * FROM virtual_companions WHERE id = 1')
  return rows[0] || null
}

// ---------- Ledger primitives ----------

async function grantXp(tx, { kind = 'user', amount, key, description = '', sourceType = '', sourceId = null, nowISO }) {
  const value = toInt(amount, 0)
  if (value <= 0) return { granted: false, amount: 0, skipped: true }
  const existing = await tx.query('SELECT id FROM xp_transactions WHERE reference_key = ?', [key])
  if (existing.length) return { granted: false, duplicate: true, amount: 0 }

  if (kind === 'companion') {
    const companion = await getCompanionRow(tx)
    if (!companion) return { granted: false, skipped: true, amount: 0 }
    await tx.insert(
      `INSERT INTO xp_transactions (kind, amount, reference_key, description, source_type, source_id, created_at)
       VALUES ('companion', ?, ?, ?, ?, ?, ?)`,
      [value, key, description, sourceType, sourceId === null ? null : String(sourceId), nowISO]
    )
    const previousXp = Math.max(0, Number(companion.xp) || 0)
    const nextXp = previousXp + value
    const previousLevel = Math.max(1, Number(companion.level) || companionLevelFromXp(previousXp))
    const nextLevel = companionLevelFromXp(nextXp)
    const nextStage = companionStageForLevel(nextLevel).id
    await tx.run(
      `UPDATE virtual_companions SET xp = ?, level = ?, stage = ?, updated_at = ? WHERE id = 1`,
      [nextXp, nextLevel, nextStage, nowISO]
    )
    if (nextLevel > previousLevel) {
      for (const level of levelsCrossed(previousXp, nextXp, 40)) {
        await tx.run(
          `INSERT INTO level_history (kind, level, xp, created_at) VALUES ('companion', ?, ?, ?)`,
          [level, nextXp, nowISO]
        )
      }
    }
    return {
      granted: true,
      amount: value,
      kind: 'companion',
      xp: nextXp,
      levelBefore: previousLevel,
      levelAfter: nextLevel,
      levelUp: nextLevel > previousLevel,
      stage: nextStage
    }
  }

  await ensureProgressRow(tx, nowISO)
  await tx.insert(
    `INSERT INTO xp_transactions (kind, amount, reference_key, description, source_type, source_id, created_at)
     VALUES ('user', ?, ?, ?, ?, ?, ?)`,
    [value, key, description, sourceType, sourceId === null ? null : String(sourceId), nowISO]
  )
  const progress = await getProgressRow(tx)
  const previousXp = Math.max(0, Number(progress.xp) || 0)
  const previousLevel = levelFromXp(previousXp)
  const nextXp = previousXp + value
  const nextLevel = levelFromXp(nextXp)
  await tx.run('UPDATE user_progress SET xp = ?, level = ?, updated_at = ? WHERE id = 1', [nextXp, nextLevel, nowISO])
  if (nextLevel > previousLevel) {
    for (const level of levelsCrossed(previousXp, nextXp)) {
      await tx.run(
        `INSERT INTO level_history (kind, level, xp, created_at) VALUES ('user', ?, ?, ?)`,
        [level, xpForLevel(level), nowISO]
      )
    }
  }
  return {
    granted: true,
    amount: value,
    kind: 'user',
    xp: nextXp,
    levelBefore: previousLevel,
    levelAfter: nextLevel,
    levelUp: nextLevel > previousLevel
  }
}

async function grantPoints(tx, { amount, key, description = '', sourceType = '', sourceId = null, nowISO }) {
  const value = toInt(amount, 0)
  if (value <= 0) return { granted: false, amount: 0, skipped: true }
  const existing = await tx.query('SELECT id FROM point_transactions WHERE reference_key = ?', [key])
  if (existing.length) return { granted: false, duplicate: true, amount: 0 }
  await ensureProgressRow(tx, nowISO)
  await tx.insert(
    `INSERT INTO point_transactions (kind, amount, reference_key, description, source_type, source_id, created_at)
     VALUES ('earn', ?, ?, ?, ?, ?, ?)`,
    [value, key, description, sourceType, sourceId === null ? null : String(sourceId), nowISO]
  )
  await tx.run(
    `UPDATE user_progress
     SET points_balance = points_balance + ?, lifetime_points_earned = lifetime_points_earned + ?, updated_at = ?
     WHERE id = 1`,
    [value, value, nowISO]
  )
  const progress = await getProgressRow(tx)
  return { granted: true, amount: value, balance: Number(progress?.points_balance) || 0 }
}

async function spendPoints(tx, { amount, key, description = '', sourceType = '', sourceId = null, nowISO }) {
  const value = toInt(amount, 0)
  if (value <= 0) return { spent: false, amount: 0 }
  const existing = await tx.query('SELECT id FROM point_transactions WHERE reference_key = ?', [key])
  if (existing.length) return { spent: false, duplicate: true, amount: 0 }
  await ensureProgressRow(tx, nowISO)
  const result = await tx.run(
    `UPDATE user_progress
     SET points_balance = points_balance - ?, lifetime_points_spent = lifetime_points_spent + ?, updated_at = ?
     WHERE id = 1 AND points_balance >= ?`,
    [value, value, nowISO, value]
  )
  if (!result.changes) throw new Error('Not enough points for this reward.')
  await tx.insert(
    `INSERT INTO point_transactions (kind, amount, reference_key, description, source_type, source_id, created_at)
     VALUES ('spend', ?, ?, ?, ?, ?, ?)`,
    [value, key, description, sourceType, sourceId === null ? null : String(sourceId), nowISO]
  )
  const progress = await getProgressRow(tx)
  return { spent: true, amount: value, balance: Number(progress?.points_balance) || 0 }
}

async function grantItem(tx, { itemCode, quantity = 1, nowISO }) {
  const rows = await tx.query('SELECT * FROM reward_items WHERE code = ?', [itemCode])
  const item = rows[0]
  if (!item) throw new Error('Reward item not found.')
  const qty = Math.max(1, toInt(quantity, 1))
  const existing = await tx.query('SELECT * FROM user_reward_inventory WHERE item_code = ?', [itemCode])
  if (existing.length) {
    if (item.item_type !== 'consumable') {
      return { granted: false, existing: true, item, quantity: Number(existing[0].quantity) || 1 }
    }
    await tx.run(
      'UPDATE user_reward_inventory SET quantity = quantity + ?, updated_at = ? WHERE item_code = ?',
      [qty, nowISO, itemCode]
    )
    return { granted: true, item, quantity: (Number(existing[0].quantity) || 0) + qty }
  }
  await tx.run(
    `INSERT INTO user_reward_inventory (item_code, quantity, equipped, acquired_at, updated_at)
     VALUES (?, ?, 0, ?, ?)`,
    [itemCode, qty, nowISO, nowISO]
  )
  return { granted: true, item, quantity: qty }
}

// ---------- Companion helpers ----------

async function reactWithCompanion(tx, trigger, { nowISO, seed = 0 } = {}) {
  const companion = await getCompanionRow(tx)
  if (!companion) return null
  const reaction = buildReaction(trigger, { seed })
  await tx.run(
    `INSERT INTO companion_reactions (trigger, mood, message, created_at) VALUES (?, ?, ?, ?)`,
    [reaction.trigger, reaction.mood, reaction.message, nowISO]
  )
  await tx.run(
    'UPDATE virtual_companions SET mood = ?, last_interaction_at = ?, updated_at = ? WHERE id = 1',
    [reaction.mood, nowISO, nowISO]
  )
  return reaction
}

async function logCompanionEvent(tx, { eventType, title = '', description = '', xpDelta = 0, mood = 'happy', sourceType = '', sourceId = null, nowISO }) {
  await tx.run(
    `INSERT INTO companion_events (event_type, title, description, xp_delta, mood, source_type, source_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [eventType, title, description, toInt(xpDelta, 0), mood, sourceType, sourceId === null ? null : String(sourceId), nowISO]
  )
}

// ---------- Module detection ----------

export async function detectEnabledModules(tx) {
  const checks = {
    tasks: ['SELECT 1 FROM tasks LIMIT 1'],
    habits: ['SELECT 1 FROM habits LIMIT 1'],
    journal: ['SELECT 1 FROM journal_entries LIMIT 1'],
    gratitude: ['SELECT 1 FROM gratitude_entries LIMIT 1'],
    wellness: [
      'SELECT 1 FROM wellness_logs LIMIT 1',
      'SELECT 1 FROM water_logs LIMIT 1',
      'SELECT 1 FROM step_logs LIMIT 1'
    ],
    workout: ['SELECT 1 FROM workout_sessions LIMIT 1'],
    selfcare: [
      'SELECT 1 FROM self_care_routines LIMIT 1',
      'SELECT 1 FROM self_care_completions LIMIT 1',
      'SELECT 1 FROM self_care_sessions LIMIT 1'
    ],
    food: [
      'SELECT 1 FROM food_diary_entries LIMIT 1',
      'SELECT 1 FROM meal_plans LIMIT 1'
    ],
    goals: [
      'SELECT 1 FROM personal_goals LIMIT 1',
      'SELECT 1 FROM goal_milestones LIMIT 1',
      'SELECT 1 FROM goal_reviews LIMIT 1'
    ],
    reading: [
      'SELECT 1 FROM books LIMIT 1',
      'SELECT 1 FROM reading_logs LIMIT 1'
    ],
    finance: ['SELECT 1 FROM transactions LIMIT 1'],
    focus: ['SELECT 1 FROM focus_sessions LIMIT 1'],
    vision: [
      'SELECT 1 FROM vision_boards LIMIT 1',
      'SELECT 1 FROM vision_board_items LIMIT 1'
    ],
    life_areas: []
  }
  const enabled = []
  for (const [module, queries] of Object.entries(checks)) {
    if (!queries.length) {
      enabled.push(module)
      continue
    }
    let present = false
    for (const sql of queries) {
      try {
        const rows = await tx.query(sql)
        if (rows.length) {
          present = true
          break
        }
      } catch {
        // Missing table in isolated test databases means the module is absent.
      }
    }
    if (present) enabled.push(module)
  }
  return enabled
}

// ---------- Daily challenges ----------

async function ensureDailyChallenges(tx, date, options, nowISO) {
  await tx.run(
    `UPDATE daily_challenges SET status = 'expired', updated_at = ? WHERE status = 'active' AND challenge_date < ?`,
    [nowISO, date]
  )
  const existing = await tx.query('SELECT * FROM daily_challenges WHERE challenge_date = ? ORDER BY id ASC', [date])
  const desired = Math.max(0, Math.min(6, toInt(options.challengeCount, 3)))
  if (existing.length >= desired) return existing
  const enabledModules = await detectEnabledModules(tx)
  const templates = selectDailyChallenges({
    date,
    enabledModules,
    count: desired - existing.length,
    excludeTemplateIds: existing.map(row => row.template_id)
  })
  for (const template of templates) {
    const row = templateToChallengeRow(template, date, nowISO)
    await tx.run(
      `INSERT OR IGNORE INTO daily_challenges
        (challenge_date, template_id, title, description, icon, tone, difficulty, activity_types, target, progress, status,
         xp_reward, points_reward, companion_xp_reward, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.challenge_date, row.template_id, row.title, row.description, row.icon, row.tone, row.difficulty,
        row.activity_types, row.target, row.progress, row.status, row.xp_reward, row.points_reward,
        row.companion_xp_reward, row.completed_at, row.created_at, row.updated_at
      ]
    )
  }
  return tx.query('SELECT * FROM daily_challenges WHERE challenge_date = ? ORDER BY id ASC', [date])
}

async function awardChallengeRewards(tx, challenge, nowISO, seed) {
  const rewards = { xp: 0, points: 0, companionXp: 0 }
  const xpResult = await grantXp(tx, {
    kind: 'user',
    amount: challenge.xp_reward,
    key: `xp:challenge:${challenge.id}`,
    description: `Challenge: ${challenge.title}`,
    sourceType: 'challenge',
    sourceId: challenge.id,
    nowISO
  })
  if (xpResult.granted) rewards.xp += xpResult.amount
  const pointResult = await grantPoints(tx, {
    amount: challenge.points_reward,
    key: `pt:challenge:${challenge.id}`,
    description: `Challenge: ${challenge.title}`,
    sourceType: 'challenge',
    sourceId: challenge.id,
    nowISO
  })
  if (pointResult.granted) rewards.points += pointResult.amount
  const companion = await getCompanionRow(tx)
  if (companion) {
    const companionResult = await grantXp(tx, {
      kind: 'companion',
      amount: challenge.companion_xp_reward,
      key: `cxp:challenge:${challenge.id}`,
      description: `Challenge: ${challenge.title}`,
      sourceType: 'challenge',
      sourceId: challenge.id,
      nowISO
    })
    if (companionResult.granted) rewards.companionXp += companionResult.amount
    if (challenge.companion_xp_reward > 0) {
      await logCompanionEvent(tx, {
        eventType: 'challenge_completed',
        title: `Challenge complete: ${challenge.title}`,
        description: 'Daily challenge reward',
        xpDelta: challenge.companion_xp_reward,
        mood: 'excited',
        sourceType: 'challenge',
        sourceId: challenge.id,
        nowISO
      })
    }
  }
  const reaction = await reactWithCompanion(tx, 'challenge_completed', { nowISO, seed })
  return { rewards, reaction }
}

async function syncDailyChallenges(tx, date, nowISO) {
  const rows = await tx.query(
    `SELECT * FROM daily_challenges WHERE challenge_date = ? AND status = 'active' ORDER BY id ASC`,
    [date]
  )
  if (!rows.length) return { completed: [], rewards: { xp: 0, points: 0, companionXp: 0 } }
  const activities = await tx.query(
    'SELECT activity_type, local_date FROM gamification_activities WHERE local_date = ?',
    [date]
  )
  const completed = []
  const totals = { xp: 0, points: 0, companionXp: 0 }
  for (const row of rows) {
    const progress = challengeProgressFromActivities(row, activities)
    if (progress.complete) {
      const update = await tx.run(
        `UPDATE daily_challenges SET progress = ?, status = 'completed', completed_at = ?, updated_at = ?
         WHERE id = ? AND status = 'active'`,
        [progress.target, nowISO, nowISO, row.id]
      )
      if (update.changes === 1) {
        const updatedRow = { ...row, progress: progress.target, status: 'completed', completed_at: nowISO }
        const awarded = await awardChallengeRewards(tx, updatedRow, nowISO, row.id)
        totals.xp += awarded.rewards.xp
        totals.points += awarded.rewards.points
        totals.companionXp += awarded.rewards.companionXp
        completed.push({ ...updatedRow, rewards: awarded.rewards })
      }
    } else if (Number(row.progress) !== progress.progress) {
      await tx.run(
        `UPDATE daily_challenges SET progress = ?, updated_at = ? WHERE id = ? AND status = 'active'`,
        [progress.progress, nowISO, row.id]
      )
    }
  }
  return { completed, rewards: totals }
}

// ---------- Weekly quests ----------

async function ensureWeeklyQuests(tx, weekStart, weekEnd, options, nowISO) {
  await tx.run(
    `UPDATE weekly_quests SET status = 'expired', updated_at = ? WHERE status = 'active' AND week_start < ?`,
    [nowISO, weekStart]
  )
  const existing = await tx.query('SELECT * FROM weekly_quests WHERE week_start = ? ORDER BY id ASC', [weekStart])
  const desired = Math.max(0, Math.min(6, toInt(options.questCount, 3)))
  if (existing.length >= desired) return existing
  const enabledModules = await detectEnabledModules(tx)
  const templates = selectWeeklyQuests({
    weekStart,
    enabledModules,
    count: desired - existing.length,
    excludeTemplateIds: existing.map(row => row.template_id)
  })
  for (const template of templates) {
    const row = templateToQuestRow(template, weekStart, weekEnd, nowISO)
    const questId = await tx.insert(
      `INSERT OR IGNORE INTO weekly_quests
        (week_start, week_end, template_id, title, description, icon, tone, xp_reward, points_reward,
         companion_xp_reward, bonus_item_code, progress_percent, status, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.week_start, row.week_end, row.template_id, row.title, row.description, row.icon, row.tone,
        row.xp_reward, row.points_reward, row.companion_xp_reward, row.bonus_item_code, row.progress_percent,
        row.status, row.completed_at, row.created_at, row.updated_at
      ]
    )
    const questRows = await tx.query('SELECT id FROM weekly_quests WHERE week_start = ? AND template_id = ?', [weekStart, template.id])
    const resolvedId = questRows[0]?.id ?? questId
    if (!resolvedId) continue
    let order = 0
    for (const requirement of template.requirements || []) {
      await tx.run(
        `INSERT OR IGNORE INTO weekly_quest_requirements
          (quest_id, requirement_key, label, activity_types, target, mode, progress, is_met, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`,
        [
          resolvedId,
          requirement.key,
          requirement.label,
          JSON.stringify(requirementActivityTypes(requirement)),
          Math.max(1, toInt(requirement.target, 1)),
          requirement.mode === 'distinct_days' ? 'distinct_days' : 'count',
          order
        ]
      )
      order += 1
    }
  }
  return tx.query('SELECT * FROM weekly_quests WHERE week_start = ? ORDER BY id ASC', [weekStart])
}

async function awardQuestRewards(tx, quest, nowISO) {
  const rewards = { xp: 0, points: 0, companionXp: 0, bonusItemCode: null }
  const xpResult = await grantXp(tx, {
    kind: 'user',
    amount: quest.xp_reward,
    key: `xp:quest:${quest.id}`,
    description: `Quest: ${quest.title}`,
    sourceType: 'quest',
    sourceId: quest.id,
    nowISO
  })
  if (xpResult.granted) rewards.xp += xpResult.amount
  const pointResult = await grantPoints(tx, {
    amount: quest.points_reward,
    key: `pt:quest:${quest.id}`,
    description: `Quest: ${quest.title}`,
    sourceType: 'quest',
    sourceId: quest.id,
    nowISO
  })
  if (pointResult.granted) rewards.points += pointResult.amount
  const companion = await getCompanionRow(tx)
  if (companion) {
    const companionResult = await grantXp(tx, {
      kind: 'companion',
      amount: quest.companion_xp_reward,
      key: `cxp:quest:${quest.id}`,
      description: `Quest: ${quest.title}`,
      sourceType: 'quest',
      sourceId: quest.id,
      nowISO
    })
    if (companionResult.granted) rewards.companionXp += companionResult.amount
    if (quest.companion_xp_reward > 0) {
      await logCompanionEvent(tx, {
        eventType: 'quest_completed',
        title: `Quest complete: ${quest.title}`,
        description: 'Weekly quest reward',
        xpDelta: quest.companion_xp_reward,
        mood: 'excited',
        sourceType: 'quest',
        sourceId: quest.id,
        nowISO
      })
    }
  }
  if (quest.bonus_item_code) {
    try {
      const granted = await grantItem(tx, { itemCode: quest.bonus_item_code, quantity: 1, nowISO })
      if (granted.granted) rewards.bonusItemCode = quest.bonus_item_code
    } catch {
      // A missing optional bonus item must never block the quest reward.
    }
  }
  const reaction = await reactWithCompanion(tx, 'quest_completed', { nowISO, seed: quest.id })
  return { rewards, reaction }
}

async function syncWeeklyQuests(tx, weekStart, weekEnd, nowISO) {
  const quests = await tx.query(
    `SELECT * FROM weekly_quests WHERE week_start = ? AND status = 'active' ORDER BY id ASC`,
    [weekStart]
  )
  if (!quests.length) return { completed: [], rewards: { xp: 0, points: 0, companionXp: 0 } }
  const activities = await tx.query(
    `SELECT activity_type, local_date FROM gamification_activities WHERE local_date >= ? AND local_date <= ?`,
    [weekStart, weekEnd]
  )
  const completed = []
  const totals = { xp: 0, points: 0, companionXp: 0 }
  for (const quest of quests) {
    const requirements = await tx.query(
      'SELECT * FROM weekly_quest_requirements WHERE quest_id = ? ORDER BY sort_order ASC, id ASC',
      [quest.id]
    )
    const computed = requirements.map(requirement => ({
      ...requirement,
      ...requirementProgress(requirement, activities)
    }))
    for (const requirement of computed) {
      if (Number(requirement.progress) !== Number(requirement.progress) || requirement.progress !== requirement.target) {
        // progress always mirrors the recomputed value below
      }
      await tx.run(
        'UPDATE weekly_quest_requirements SET progress = ?, is_met = ? WHERE id = ?',
        [requirement.progress, requirement.met ? 1 : 0, requirement.id]
      )
    }
    const summary = questProgressSummary(quest, computed, activities)
    if (summary.complete) {
      const update = await tx.run(
        `UPDATE weekly_quests SET progress_percent = 100, status = 'completed', completed_at = ?, updated_at = ?
         WHERE id = ? AND status = 'active'`,
        [nowISO, nowISO, quest.id]
      )
      if (update.changes === 1) {
        const updatedQuest = { ...quest, progress_percent: 100, status: 'completed', completed_at: nowISO }
        const awarded = await awardQuestRewards(tx, updatedQuest, nowISO)
        totals.xp += awarded.rewards.xp
        totals.points += awarded.rewards.points
        totals.companionXp += awarded.rewards.companionXp
        completed.push({
          ...updatedQuest,
          rewards: awarded.rewards,
          requirements: summary.items
        })
      }
    } else if (Number(quest.progress_percent) !== summary.percent) {
      await tx.run(
        `UPDATE weekly_quests SET progress_percent = ?, updated_at = ? WHERE id = ? AND status = 'active'`,
        [summary.percent, nowISO, quest.id]
      )
    }
  }
  return { completed, rewards: totals }
}

// ---------- Activity recording ----------

function activityKey(type, sourceType, sourceId) {
  return `${type}:${sourceType}:${sourceId}`
}

export async function recordActivity(adapter, input = {}, options = {}) {
  if (options.enabled === false) return { skipped: true, reason: 'disabled' }
  const activityType = String(input.activityType || '')
  if (!isValidActivityType(activityType)) throw new Error(`Unsupported activity type: ${activityType}`)
  const sourceType = String(input.sourceType || '')
  const sourceId = input.sourceId === null || input.sourceId === undefined ? '' : String(input.sourceId)
  if (!sourceType || !sourceId) throw new Error('Activity source is required.')
  const rule = getActivityRule(activityType)
  const reward = rewardFor(activityType)
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const today = localDateOf(now)
  const weekStartDay = Number(options.weekStart ?? 1) || 0
  const { start: weekStart, end: weekEnd } = weekBounds(today, weekStartDay)

  return adapter.transaction(async tx => {
    const existing = await tx.query(
      'SELECT id FROM gamification_activities WHERE activity_type = ? AND source_type = ? AND source_id = ?',
      [activityType, sourceType, sourceId]
    )
    if (existing.length) {
      return {
        duplicate: true,
        activityId: existing[0].id,
        activityType,
        rewards: { xp: 0, points: 0, companionXp: 0 },
        challengesCompleted: [],
        questsCompleted: []
      }
    }

    await ensureProgressRow(tx, nowISO)
    const progressBefore = await getProgressRow(tx)
    const levelBefore = levelFromXp(Number(progressBefore?.xp) || 0)
    const companionBefore = await getCompanionRow(tx)

    const activityId = await tx.insert(
      `INSERT INTO gamification_activities
        (activity_type, source_type, source_id, local_date, occurred_at, title, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        activityType,
        sourceType,
        sourceId,
        today,
        nowISO,
        String(input.title || rule.label || activityType).slice(0, 160),
        JSON.stringify(safeJson(input.metadata, {})),
        nowISO
      ]
    )

    const summary = {
      duplicate: false,
      activityId,
      activityType,
      localDate: today,
      trackerOnly: Boolean(rule.trackerOnly),
      rewards: { xp: 0, points: 0, companionXp: 0 },
      challengesCompleted: [],
      questsCompleted: [],
      companion: null,
      reaction: null
    }

    if (!rule.trackerOnly) {
      const description = String(input.title || rule.label || activityType).slice(0, 160)
      const xpResult = await grantXp(tx, {
        kind: 'user',
        amount: reward.xp,
        key: `xp:activity:${activityKey(activityType, sourceType, sourceId)}`,
        description,
        sourceType,
        sourceId,
        nowISO
      })
      if (xpResult.granted) summary.rewards.xp += xpResult.amount

      if (reward.points > 0) {
        const pointResult = await grantPoints(tx, {
          amount: reward.points,
          key: `pt:activity:${activityKey(activityType, sourceType, sourceId)}`,
          description,
          sourceType,
          sourceId,
          nowISO
        })
        if (pointResult.granted) summary.rewards.points += pointResult.amount
      }

      if (companionBefore && reward.companionXp > 0) {
        const companionResult = await grantXp(tx, {
          kind: 'companion',
          amount: reward.companionXp,
          key: `cxp:activity:${activityKey(activityType, sourceType, sourceId)}`,
          description,
          sourceType,
          sourceId,
          nowISO
        })
        if (companionResult.granted) summary.rewards.companionXp += companionResult.amount
      }

      // Maintain the legacy aggregate counters on user_progress.
      if (activityType === 'task_completed') {
        await tx.run('UPDATE user_progress SET tasks_completed = tasks_completed + 1, updated_at = ? WHERE id = 1', [nowISO])
      } else if (activityType === 'habit_completed') {
        await tx.run('UPDATE user_progress SET habits_completed = habits_completed + 1, updated_at = ? WHERE id = 1', [nowISO])
      } else if (activityType === 'journal_entry_saved' || activityType === 'gratitude_entry_saved') {
        await tx.run('UPDATE user_progress SET journals_written = journals_written + 1, updated_at = ? WHERE id = 1', [nowISO])
      }

      if (companionBefore) {
        const reaction = await reactWithCompanion(tx, rule.trigger || 'task_completed', { nowISO, seed: activityId })
        summary.reaction = reaction
        if (reward.companionXp > 0) {
          await logCompanionEvent(tx, {
            eventType: activityType,
            title: description,
            description: `+${reward.companionXp} companion XP`,
            xpDelta: reward.companionXp,
            mood: reaction?.mood || 'happy',
            sourceType,
            sourceId,
            nowISO
          })
        }
      }
    }

    await ensureDailyChallenges(tx, today, options, nowISO)
    const daily = await syncDailyChallenges(tx, today, nowISO)
    summary.challengesCompleted = daily.completed

    await ensureWeeklyQuests(tx, weekStart, weekEnd, options, nowISO)
    const weekly = await syncWeeklyQuests(tx, weekStart, weekEnd, nowISO)
    summary.questsCompleted = weekly.completed

    const progressAfter = await getProgressRow(tx)
    const levelAfter = levelFromXp(Number(progressAfter?.xp) || 0)
    summary.userXp = Number(progressAfter?.xp) || 0
    summary.pointsBalance = Number(progressAfter?.points_balance) || 0
    summary.levelBefore = levelBefore
    summary.levelAfter = levelAfter
    summary.levelUp = levelAfter > levelBefore
    summary.bonusRewards = {
      xp: daily.rewards.xp + weekly.rewards.xp,
      points: daily.rewards.points + weekly.rewards.points,
      companionXp: daily.rewards.companionXp + weekly.rewards.companionXp
    }
    const companionAfter = await getCompanionRow(tx)
    if (companionAfter) {
      const info = companionLevelFromXp(Number(companionAfter.xp) || 0)
      summary.companion = {
        xp: Number(companionAfter.xp) || 0,
        level: Number(companionAfter.level) || info,
        stage: companionAfter.stage,
        mood: companionAfter.mood,
        reaction: summary.reaction
      }
    }
    return summary
  })
}

export async function revokeActivity(adapter, input = {}, options = {}) {
  const activityType = String(input.activityType || '')
  if (!isValidActivityType(activityType)) throw new Error(`Unsupported activity type: ${activityType}`)
  const sourceType = String(input.sourceType || '')
  const sourceId = input.sourceId === null || input.sourceId === undefined ? '' : String(input.sourceId)
  if (!sourceType || !sourceId) return { deleted: 0 }
  const types = [activityType, ...(Array.isArray(input.alsoTypes) ? input.alsoTypes : [])]
    .filter(isValidActivityType)
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const today = localDateOf(now)
  const weekStartDay = Number(options.weekStart ?? 1) || 0
  const { start: weekStart, end: weekEnd } = weekBounds(today, weekStartDay)

  return adapter.transaction(async tx => {
    let deleted = 0
    for (const type of types) {
      const result = await tx.run(
        'DELETE FROM gamification_activities WHERE activity_type = ? AND source_type = ? AND source_id = ?',
        [type, sourceType, sourceId]
      )
      deleted += result.changes || 0
    }
    if (deleted > 0 && options.enabled !== false) {
      await syncDailyChallenges(tx, today, nowISO)
      await syncWeeklyQuests(tx, weekStart, weekEnd, nowISO)
    }
    return { deleted }
  })
}

export async function awardDailyBonus(adapter, { date } = {}, options = {}) {
  if (options.enabled === false) return { skipped: true }
  const day = localDateOf(date || (options.now ? new Date(options.now) : new Date()))
  if (!day) throw new Error('A valid date is required for the daily bonus.')
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  return adapter.transaction(async tx => {
    await ensureProgressRow(tx, nowISO)
    const progress = await getProgressRow(tx)
    if (progress?.daily_bonus_date === day) return { granted: false, duplicate: true, date: day }
    const result = await grantXp(tx, {
      kind: 'user',
      amount: XP_REWARDS.DAILY_BONUS,
      key: `xp:daily_bonus:${day}`,
      description: 'All tasks done daily bonus',
      sourceType: 'daily_bonus',
      sourceId: day,
      nowISO
    })
    if (!result.granted) return { granted: false, duplicate: true, date: day }
    await tx.run('UPDATE user_progress SET daily_bonus_date = ?, updated_at = ? WHERE id = 1', [day, nowISO])
    const after = await getProgressRow(tx)
    return {
      granted: true,
      date: day,
      amount: result.amount,
      xp: Number(after?.xp) || 0,
      levelBefore: result.levelBefore,
      levelAfter: result.levelAfter,
      levelUp: result.levelUp
    }
  })
}

export async function awardBadge(adapter, { code, xpReward = 0, grantShield = false, title = '' } = {}, options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  return adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM achievements WHERE code = ?', [code])
    const achievement = rows[0]
    if (!achievement) return { newlyUnlocked: false, missing: true }
    if (achievement.unlocked_at) return { newlyUnlocked: false, achievement }
    const update = await tx.run(
      'UPDATE achievements SET unlocked_at = ? WHERE code = ? AND unlocked_at IS NULL',
      [nowISO, code]
    )
    if (update.changes !== 1) return { newlyUnlocked: false, achievement }
    const reward = Math.max(0, toInt(xpReward || achievement.xp_reward, 0))
    let xpResult = { granted: false, amount: 0 }
    if (reward > 0) {
      xpResult = await grantXp(tx, {
        kind: 'user',
        amount: reward,
        key: `xp:achievement:${code}`,
        description: `Badge: ${title || achievement.title}`,
        sourceType: 'achievement',
        sourceId: code,
        nowISO
      })
    }
    let shieldGranted = false
    if (grantShield) {
      try {
        const granted = await grantItem(tx, { itemCode: DEFAULT_SHIELD_ITEM, quantity: 1, nowISO })
        shieldGranted = Boolean(granted.granted)
      } catch {
        shieldGranted = false
      }
    }
    const unlocked = { ...achievement, unlocked_at: nowISO }
    return {
      newlyUnlocked: true,
      achievement: unlocked,
      xp: xpResult.granted ? xpResult.amount : 0,
      levelBefore: xpResult.levelBefore,
      levelAfter: xpResult.levelAfter,
      levelUp: Boolean(xpResult.levelUp),
      shieldGranted
    }
  })
}

// ---------- Reward shop ----------

export async function purchaseItem(adapter, { itemCode, idempotencyKey = null } = {}, options = {}) {
  const code = String(itemCode || '')
  if (!code) throw new Error('Choose a reward to buy.')
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const key = idempotencyKey ? String(idempotencyKey).slice(0, 120) : `purchase:${code}:${now.getTime()}:${Math.random().toString(36).slice(2, 8)}`

  return adapter.transaction(async tx => {
    if (idempotencyKey) {
      const prior = await tx.query('SELECT * FROM reward_purchases WHERE idempotency_key = ?', [key])
      if (prior.length) {
        const progress = await getProgressRow(tx)
        return {
          duplicate: true,
          purchase: prior[0],
          pointsBalance: Number(progress?.points_balance) || 0
        }
      }
    }
    const rows = await tx.query('SELECT * FROM reward_items WHERE code = ? AND is_active = 1', [code])
    const item = rows[0]
    if (!item) throw new Error('This reward is not available.')
    const price = Math.max(0, toInt(item.price, 0))

    if (item.item_type !== 'consumable') {
      const owned = await tx.query('SELECT id FROM user_reward_inventory WHERE item_code = ?', [code])
      if (owned.length) throw new Error('You already own this reward.')
      const past = await tx.query(
        'SELECT id FROM reward_purchases WHERE item_code = ? AND idempotency_key IS NOT NULL LIMIT 1',
        [code]
      )
      if (past.length) throw new Error('You already own this reward.')
    }

    await ensureProgressRow(tx, nowISO)
    const spending = await spendPoints(tx, {
      amount: price,
      key: `pt:purchase:${key}`,
      description: `Purchased ${item.name}`,
      sourceType: 'purchase',
      sourceId: code,
      nowISO
    })

    const purchaseId = await tx.insert(
      `INSERT INTO reward_purchases (item_code, item_name, price_paid, idempotency_key, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [code, item.name, price, key, nowISO]
    )
    const granted = await grantItem(tx, { itemCode: code, quantity: 1, nowISO })
    const reaction = await reactWithCompanion(tx, 'purchase', { nowISO, seed: purchaseId })
    const purchaseRows = await tx.query('SELECT * FROM reward_purchases WHERE id = ?', [purchaseId])
    const inventory = await tx.query('SELECT * FROM user_reward_inventory WHERE item_code = ?', [code])
    return {
      duplicate: false,
      purchase: purchaseRows[0] || null,
      item,
      pointsSpent: spending.amount,
      pointsBalance: spending.balance,
      inventory: inventory[0] || null,
      quantity: granted.quantity,
      companionReaction: reaction
    }
  })
}

// ---------- Inventory and equipping ----------

function companionSlotColumn(effectType, effectValue) {
  if (effectType === 'companion_item') {
    const slot = String(effectValue.slot || '')
    if (['hat', 'face', 'neck', 'back'].includes(slot)) return `equipped_${slot}`
    throw new Error('This accessory slot is not supported.')
  }
  if (effectType === 'companion_background') return 'equipped_background'
  if (effectType === 'companion_animation') return 'equipped_animation'
  return null
}

export async function equipItem(adapter, { itemCode, equip = true } = {}, options = {}) {
  const code = String(itemCode || '')
  if (!code) throw new Error('Choose an item to equip.')
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  return adapter.transaction(async tx => {
    const itemRows = await tx.query('SELECT * FROM reward_items WHERE code = ?', [code])
    const item = itemRows[0]
    if (!item) throw new Error('Reward item not found.')
    if (item.item_type === 'consumable' || item.effect_type === 'streak_shield') {
      throw new Error('This item is used from your inventory, not equipped.')
    }
    const inventoryRows = await tx.query('SELECT * FROM user_reward_inventory WHERE item_code = ?', [code])
    const inventory = inventoryRows[0]
    if (!inventory || Number(inventory.quantity) <= 0) throw new Error('Buy this reward before equipping it.')
    const effectValue = parseEffectValue(item)

    let reaction = null
    let companionUpdated = null

    if (item.effect_type === 'companion_variant') {
      const companion = await getCompanionRow(tx)
      if (!companion) throw new Error('Create your companion first.')
      if (effectValue.species && effectValue.species !== companion.species) {
        throw new Error('This look is for a different companion species.')
      }
      if (equip) {
        await tx.run('UPDATE virtual_companions SET variant = ?, updated_at = ? WHERE id = 1', [effectValue.variant || 'classic', nowISO])
        companionUpdated = await getCompanionRow(tx)
        reaction = await reactWithCompanion(tx, 'equip', { nowISO, seed: inventory.id })
      } else if (companion.variant === effectValue.variant) {
        await tx.run("UPDATE virtual_companions SET variant = 'classic', updated_at = ? WHERE id = 1", [nowISO])
        companionUpdated = await getCompanionRow(tx)
      }
    } else if (['companion_item', 'companion_background', 'companion_animation'].includes(item.effect_type)) {
      const companion = await getCompanionRow(tx)
      if (!companion) throw new Error('Create your companion first.')
      const column = companionSlotColumn(item.effect_type, effectValue)
      if (equip) {
        await tx.run(`UPDATE virtual_companions SET ${column} = ?, updated_at = ? WHERE id = 1`, [code, nowISO])
        companionUpdated = await getCompanionRow(tx)
        reaction = await reactWithCompanion(tx, 'equip', { nowISO, seed: inventory.id })
      } else if (companion[column] === code) {
        await tx.run(`UPDATE virtual_companions SET ${column} = NULL, updated_at = ? WHERE id = 1`, [nowISO])
        companionUpdated = await getCompanionRow(tx)
      }
    } else if (['accent_palette', 'profile_title', 'badge_frame'].includes(item.effect_type)) {
      if (equip) {
        // Only one equipped item per effect type.
        await tx.run(
          `UPDATE user_reward_inventory SET equipped = 0, updated_at = ?
           WHERE item_code IN (SELECT code FROM reward_items WHERE effect_type = ?)`,
          [nowISO, item.effect_type]
        )
        await tx.run('UPDATE user_reward_inventory SET equipped = 1, updated_at = ? WHERE item_code = ?', [nowISO, code])
      } else {
        await tx.run('UPDATE user_reward_inventory SET equipped = 0, updated_at = ? WHERE item_code = ?', [nowISO, code])
      }
    } else {
      throw new Error('This reward cannot be equipped.')
    }
    const inventoryAfter = await tx.query('SELECT * FROM user_reward_inventory WHERE item_code = ?', [code])
    return {
      item,
      equipped: Boolean(equip),
      inventory: inventoryAfter[0] || null,
      companion: companionUpdated,
      reaction
    }
  })
}

export async function unequipItem(adapter, input = {}, options = {}) {
  return equipItem(adapter, { ...input, equip: false }, options)
}

// ---------- Streak protection ----------

export async function useStreakProtection(adapter, input = {}, options = {}) {
  const streakType = String(input.streakType || '')
  const streakKey = String(input.streakKey || '')
  const date = String(input.date || '')
  const today = input.today || (options.now ? localDateOf(options.now) : localDateOf(new Date()))
  const rules = normalizeProtectionRules(input.rules || options.rules || {})
  const shieldCode = options.shieldItemCode || DEFAULT_SHIELD_ITEM
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  if (!streakType || !streakKey) throw new Error('Choose a streak to protect.')

  return adapter.transaction(async tx => {
    const usageRows = await tx.query(
      'SELECT * FROM streak_protection_usage WHERE streak_type = ? AND streak_key = ? ORDER BY id ASC',
      [streakType, streakKey]
    )
    const protectedDates = usageRows.map(row => row.protected_date)
    const inventory = await tx.query('SELECT * FROM user_reward_inventory WHERE item_code = ?', [shieldCode])
    const ownedShields = Math.max(0, Number(inventory[0]?.quantity) || 0)
    const check = validateProtection({
      dates: input.dates || [],
      protectedDates,
      date,
      today,
      rules,
      usage: usageRows,
      ownedShields,
      alreadyProtected: usageRows.some(row => row.protected_date === date)
    })
    if (!check.ok) throw new Error(check.message)

    const cost = rules.cost
    if (inventory[0]) {
      const update = await tx.run(
        `UPDATE user_reward_inventory SET quantity = quantity - ?, updated_at = ?
         WHERE item_code = ? AND quantity >= ?`,
        [cost, nowISO, shieldCode, cost]
      )
      if (update.changes !== 1) throw new Error('No Streak Shield available.')
    } else {
      throw new Error('No Streak Shield available.')
    }
    await tx.insert(
      `INSERT INTO streak_protection_usage (streak_type, streak_key, protected_date, shields_spent, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [streakType, streakKey, date, cost, nowISO]
    )
    const reaction = await reactWithCompanion(tx, 'streak_protected', { nowISO, seed: usageRows.length + 1 })
    const usage = await tx.query(
      'SELECT * FROM streak_protection_usage WHERE streak_type = ? AND streak_key = ? AND protected_date = ?',
      [streakType, streakKey, date]
    )
    const remaining = await tx.query('SELECT quantity FROM user_reward_inventory WHERE item_code = ?', [shieldCode])
    return {
      ok: true,
      usage: usage[0] || null,
      shieldsRemaining: Math.max(0, Number(remaining[0]?.quantity) || 0),
      streakBefore: check.streakBefore,
      companionReaction: reaction
    }
  })
}

// ---------- Companion ----------

export async function createCompanion(adapter, { name, species } = {}, options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const cleanName = String(name || '').trim().slice(0, COMPANION_NAME_MAX)
  if (!cleanName) throw new Error('Give your companion a name first.')
  if (!COMPANION_SPECIES_IDS.includes(species)) throw new Error('Choose a companion species.')
  return adapter.transaction(async tx => {
    const existing = await getCompanionRow(tx)
    if (existing) throw new Error('Your companion is already here.')
    await tx.run(
      `INSERT INTO virtual_companions
        (id, name, species, variant, xp, level, stage, mood, last_interaction_at, created_at, updated_at)
       VALUES (1, ?, ?, 'classic', 0, 1, 'baby', 'happy', ?, ?, ?)`,
      [cleanName, species, nowISO, nowISO, nowISO]
    )
    await logCompanionEvent(tx, {
      eventType: 'companion_created',
      title: `${cleanName} moved in!`,
      description: 'A new companion joined your journey.',
      xpDelta: 0,
      mood: 'happy',
      sourceType: 'companion',
      sourceId: '1',
      nowISO
    })
    return getCompanionRow(tx)
  })
}

export async function renameCompanion(adapter, { name } = {}, options = {}) {
  const cleanName = String(name || '').trim().slice(0, COMPANION_NAME_MAX)
  if (!cleanName) throw new Error('Give your companion a name first.')
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  return adapter.transaction(async tx => {
    const companion = await getCompanionRow(tx)
    if (!companion) throw new Error('Create your companion first.')
    await tx.run('UPDATE virtual_companions SET name = ?, updated_at = ? WHERE id = 1', [cleanName, nowISO])
    return getCompanionRow(tx)
  })
}

// ---------- Refresh / ensure ----------

export async function refreshGamification(adapter, options = {}) {
  if (options.enabled === false) return { skipped: true, challengesCompleted: [], questsCompleted: [] }
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const today = localDateOf(now)
  const weekStartDay = Number(options.weekStart ?? 1) || 0
  const { start: weekStart, end: weekEnd } = weekBounds(today, weekStartDay)

  return adapter.transaction(async tx => {
    await ensureProgressRow(tx, nowISO)
    const progressBefore = await getProgressRow(tx)
    const levelBefore = levelFromXp(Number(progressBefore?.xp) || 0)

    await ensureDailyChallenges(tx, today, options, nowISO)
    const daily = await syncDailyChallenges(tx, today, nowISO)
    await ensureWeeklyQuests(tx, weekStart, weekEnd, options, nowISO)
    const weekly = await syncWeeklyQuests(tx, weekStart, weekEnd, nowISO)

    // Warm welcome-back reaction after a break (never punitive, once per day).
    let returnReaction = null
    const companion = await getCompanionRow(tx)
    if (companion && isReturnAfterBreak(companion.last_interaction_at, now)) {
      const todayReactions = await tx.query(
        `SELECT * FROM companion_reactions WHERE trigger = 'return_after_break' ORDER BY id DESC LIMIT 5`
      )
      const alreadyToday = todayReactions.some(row => localDateOf(row.created_at) === today)
      if (!alreadyToday) {
        returnReaction = await reactWithCompanion(tx, 'return_after_break', { nowISO, seed: companion.xp })
      }
    }

    const progressAfter = await getProgressRow(tx)
    const levelAfter = levelFromXp(Number(progressAfter?.xp) || 0)
    return {
      skipped: false,
      date: today,
      weekStart,
      weekEnd,
      challengesCompleted: daily.completed,
      questsCompleted: weekly.completed,
      bonusRewards: {
        xp: daily.rewards.xp + weekly.rewards.xp,
        points: daily.rewards.points + weekly.rewards.points,
        companionXp: daily.rewards.companionXp + weekly.rewards.companionXp
      },
      levelBefore,
      levelAfter,
      levelUp: levelAfter > levelBefore,
      userXp: Number(progressAfter?.xp) || 0,
      pointsBalance: Number(progressAfter?.points_balance) || 0,
      returnReaction
    }
  })
}

// ---------- Per-streak auto protection (called by StreakProtectionService) ----------

export async function autoProtectStreak(adapter, input = {}, options = {}) {
  const rules = normalizeProtectionRules(input.rules || options.rules || {})
  if (rules.mode !== 'auto') return { protected: false, reason: 'manual_mode' }
  const today = input.today || localDateOf(options.now || new Date())
  const usageRows = await adapter.query(
    'SELECT * FROM streak_protection_usage WHERE streak_type = ? AND streak_key = ? ORDER BY id ASC',
    [String(input.streakType || ''), String(input.streakKey || '')]
  )
  const inventory = await adapter.query('SELECT quantity FROM user_reward_inventory WHERE item_code = ?', [DEFAULT_SHIELD_ITEM])
  const ownedShields = Math.max(0, Number(inventory[0]?.quantity) || 0)
  const candidate = findAutoProtectDate({
    dates: input.dates || [],
    protectedDates: usageRows.map(row => row.protected_date),
    today,
    rules,
    usage: usageRows,
    ownedShields
  })
  if (!candidate) return { protected: false, reason: 'not_eligible' }
  try {
    const result = await useStreakProtection(adapter, {
      streakType: input.streakType,
      streakKey: input.streakKey,
      date: candidate.date,
      dates: input.dates || [],
      today,
      rules
    }, options)
    return { protected: true, date: candidate.date, ...result }
  } catch (error) {
    return { protected: false, reason: 'failed', message: error?.message || '' }
  }
}

export { levelInfo, dayKey }
