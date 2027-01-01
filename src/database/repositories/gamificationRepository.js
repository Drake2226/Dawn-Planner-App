import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const PROGRESS_COLUMNS = [
  'xp',
  'daily_bonus_date',
  'tasks_completed',
  'habits_completed',
  'journals_written',
  'points_balance',
  'lifetime_points_earned',
  'lifetime_points_spent',
  'level'
]

export async function getProgress() {
  let rows = await query('SELECT * FROM user_progress WHERE id = 1')
  if (!rows.length) {
    const now = nowISO()
    await insert(
      `INSERT INTO user_progress (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written, created_at, updated_at)
       VALUES (1, 0, NULL, 0, 0, 0, ?, ?)`,
      [now, now]
    )
    rows = await query('SELECT * FROM user_progress WHERE id = 1')
  }
  return rows[0]
}

export async function updateProgress(data) {
  await updateById('user_progress', PROGRESS_COLUMNS, 1, data)
  return getProgress()
}

export async function listAchievements() {
  return query('SELECT * FROM achievements ORDER BY id ASC')
}

export async function getAchievementByCode(code) {
  const rows = await query('SELECT * FROM achievements WHERE code = ?', [code])
  return rows[0] || null
}

export async function unlockAchievement(code, unlockedAt = nowISO()) {
  const achievement = await getAchievementByCode(code)
  if (!achievement) return null
  if (achievement.unlocked_at) return { ...achievement, newlyUnlocked: false }
  await run('UPDATE achievements SET unlocked_at = ? WHERE code = ? AND unlocked_at IS NULL', [unlockedAt, code])
  return { ...achievement, unlocked_at: unlockedAt, newlyUnlocked: true }
}

export async function resetAchievements() {
  await run('UPDATE achievements SET unlocked_at = NULL')
}

// ---------- Ledgers and history ----------

export async function listXpTransactions(kind = 'user', limit = 30) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 30))
  return query(
    'SELECT * FROM xp_transactions WHERE kind = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    [kind, safeLimit]
  )
}

export async function listPointTransactions(limit = 30) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 30))
  return query('SELECT * FROM point_transactions ORDER BY created_at DESC, id DESC LIMIT ?', [safeLimit])
}

export async function listLevelHistory(kind = 'user', limit = 20) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 20))
  return query(
    'SELECT * FROM level_history WHERE kind = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    [kind, safeLimit]
  )
}

// ---------- Activities ----------

export async function listActivitiesInRange(startDate, endDate) {
  return query(
    `SELECT * FROM gamification_activities
     WHERE local_date >= ? AND local_date <= ?
     ORDER BY occurred_at ASC, id ASC`,
    [startDate, endDate]
  )
}

export async function listRecentActivities(limit = 40) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 40))
  return query('SELECT * FROM gamification_activities ORDER BY occurred_at DESC, id DESC LIMIT ?', [safeLimit])
}

// ---------- Challenges ----------

export async function listChallengesByDate(date) {
  return query('SELECT * FROM daily_challenges WHERE challenge_date = ? ORDER BY id ASC', [date])
}

export async function listChallengeHistory(limit = 30, beforeDate = null) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30))
  if (beforeDate) {
    return query(
      'SELECT * FROM daily_challenges WHERE challenge_date < ? ORDER BY challenge_date DESC, id DESC LIMIT ?',
      [beforeDate, safeLimit]
    )
  }
  return query('SELECT * FROM daily_challenges ORDER BY challenge_date DESC, id DESC LIMIT ?', [safeLimit])
}

// ---------- Quests ----------

export async function listQuestsByWeek(weekStart) {
  return query('SELECT * FROM weekly_quests WHERE week_start = ? ORDER BY id ASC', [weekStart])
}

export async function listQuestRequirements(questIds = []) {
  if (!questIds.length) return []
  const marks = questIds.map(() => '?').join(', ')
  return query(
    `SELECT * FROM weekly_quest_requirements WHERE quest_id IN (${marks}) ORDER BY quest_id ASC, sort_order ASC, id ASC`,
    questIds
  )
}

export async function listQuestHistory(limit = 20, beforeWeek = null) {
  const safeLimit = Math.max(1, Math.min(60, Number(limit) || 20))
  if (beforeWeek) {
    return query(
      'SELECT * FROM weekly_quests WHERE week_start < ? ORDER BY week_start DESC, id DESC LIMIT ?',
      [beforeWeek, safeLimit]
    )
  }
  return query('SELECT * FROM weekly_quests ORDER BY week_start DESC, id DESC LIMIT ?', [safeLimit])
}

// ---------- Reward shop ----------

export async function listRewardItems({ activeOnly = true } = {}) {
  if (activeOnly) {
    return query('SELECT * FROM reward_items WHERE is_active = 1 ORDER BY category ASC, sort_order ASC, id ASC')
  }
  return query('SELECT * FROM reward_items ORDER BY category ASC, sort_order ASC, id ASC')
}

export async function getRewardItem(code) {
  const rows = await query('SELECT * FROM reward_items WHERE code = ?', [code])
  return rows[0] || null
}

export async function listInventory() {
  return query(
    `SELECT i.*, r.name, r.description, r.category, r.item_type, r.effect_type, r.effect_value,
            r.icon, r.tone, r.price
     FROM user_reward_inventory i
     LEFT JOIN reward_items r ON r.code = i.item_code
     ORDER BY r.category ASC, r.sort_order ASC, i.id ASC`
  )
}

export async function listPurchases(limit = 30) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30))
  return query('SELECT * FROM reward_purchases ORDER BY created_at DESC, id DESC LIMIT ?', [safeLimit])
}

// ---------- Streak protection ----------

export async function listProtectionUsage() {
  return query('SELECT * FROM streak_protection_usage ORDER BY protected_date DESC, id DESC')
}

// ---------- Companion ----------

export async function getCompanion() {
  const rows = await query('SELECT * FROM virtual_companions WHERE id = 1')
  return rows[0] || null
}

export async function listCompanionEvents(limit = 20) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 20))
  return query('SELECT * FROM companion_events ORDER BY created_at DESC, id DESC LIMIT ?', [safeLimit])
}

export async function listCompanionReactions(limit = 12) {
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 12))
  return query('SELECT * FROM companion_reactions ORDER BY created_at DESC, id DESC LIMIT ?', [safeLimit])
}
