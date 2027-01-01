import { DatabaseSync } from 'node:sqlite'
import {
  GAMIFICATION_BATCH6_STATEMENTS,
  GAMIFICATION_BATCH6_INDEX_STATEMENTS
} from '../../../src/database/schema/gamificationBatch6Schema.js'
import { REWARD_CATALOG, resolveEquippedEffects } from '../../../src/utils/gamification/catalog.js'
import { levelFromXp } from '../../../src/utils/gamification/progression.js'

// Local-time Date helpers keep assertions independent of the host timezone.
export const noon = (month, day, hour = 12, minute = 0, second = 0, year = 2025) =>
  new Date(year, month - 1, day, hour, minute, second)
export const NOW = noon(2, 10)
export const NOW_ISO = NOW.toISOString()

export const MODULE_TABLES = {
  tasks: ['tasks'],
  habits: ['habits'],
  journal: ['journal_entries'],
  gratitude: ['gratitude_entries'],
  wellness: ['wellness_logs', 'water_logs', 'step_logs'],
  workout: ['workout_sessions'],
  selfcare: ['self_care_routines', 'self_care_completions', 'self_care_sessions'],
  food: ['food_diary_entries', 'meal_plans'],
  goals: ['personal_goals', 'goal_milestones', 'goal_reviews'],
  reading: ['books', 'reading_logs'],
  finance: ['transactions'],
  focus: ['focus_sessions'],
  vision: ['vision_boards', 'vision_board_items']
}

export function createAdapter(db) {
  const adapter = {
    async query(sql, params = []) {
      return db.prepare(sql).all(...params)
    },
    async run(sql, params = []) {
      const info = db.prepare(sql).run(...params)
      return { changes: Number(info.changes || 0), lastInsertRowid: Number(info.lastInsertRowid || 0) }
    },
    async insert(sql, params = []) {
      const info = db.prepare(sql).run(...params)
      return Number(info.lastInsertRowid || 0)
    },
    async transaction(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = await fn(adapter)
        db.exec('COMMIT')
        return result
      } catch (error) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failures so the original error is surfaced.
        }
        throw error
      }
    }
  }
  return adapter
}

export function all(db, sql, params = []) {
  return db.prepare(sql).all(...params)
}

export function get(db, sql, params = []) {
  return db.prepare(sql).get(...params)
}

export function count(db, table, where = '', params = []) {
  const row = db.prepare(`SELECT COUNT(*) AS total FROM ${table} ${where}`).get(...params)
  return Number(row?.total || 0)
}

export function seedRewards(db, nowISO = NOW_ISO) {
  const statement = db.prepare(
    `INSERT OR IGNORE INTO reward_items
      (code, name, description, category, item_type, effect_type, effect_value, price, icon, tone, sort_order, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  for (const entry of REWARD_CATALOG) {
    statement.run(
      entry.code,
      entry.name,
      entry.description || '',
      entry.category,
      entry.item_type || 'permanent',
      entry.effect_type,
      typeof entry.effect_value === 'string' ? entry.effect_value : JSON.stringify(entry.effect_value || {}),
      Number(entry.price) || 0,
      entry.icon || 'gift',
      entry.tone || 'butter',
      Number(entry.sort_order) || 0,
      entry.is_active === 0 ? 0 : 1,
      nowISO,
      nowISO
    )
  }
}

export function createTestDb({
  file = ':memory:',
  nowISO = NOW_ISO,
  progressXp = 0,
  pointsBalance = 0,
  lifetimeEarned = pointsBalance,
  lifetimeSpent = 0,
  withProgress = true
} = {}) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(`CREATE TABLE IF NOT EXISTS achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'award',
    xp_reward INTEGER NOT NULL DEFAULT 0,
    unlocked_at TEXT,
    created_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS user_progress (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    xp INTEGER NOT NULL DEFAULT 0,
    daily_bonus_date TEXT,
    tasks_completed INTEGER NOT NULL DEFAULT 0,
    habits_completed INTEGER NOT NULL DEFAULT 0,
    journals_written INTEGER NOT NULL DEFAULT 0,
    points_balance INTEGER NOT NULL DEFAULT 0,
    lifetime_points_earned INTEGER NOT NULL DEFAULT 0,
    lifetime_points_spent INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  for (const statement of GAMIFICATION_BATCH6_STATEMENTS) db.exec(statement)
  for (const statement of GAMIFICATION_BATCH6_INDEX_STATEMENTS) db.exec(statement)
  seedRewards(db, nowISO)
  if (withProgress) {
    db.prepare(
      `INSERT INTO user_progress
        (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written,
         points_balance, lifetime_points_earned, lifetime_points_spent, level, created_at, updated_at)
       VALUES (1, ?, NULL, 0, 0, 0, ?, ?, ?, ?, ?, ?)`
    ).run(progressXp, pointsBalance, lifetimeEarned, lifetimeSpent, levelFromXp(progressXp), nowISO, nowISO)
  }
  return db
}

export function enableModules(db, modules) {
  for (const module of modules) {
    for (const table of MODULE_TABLES[module] || []) {
      db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id INTEGER PRIMARY KEY)`)
      db.exec(`INSERT OR IGNORE INTO ${table} (id) VALUES (1)`)
    }
  }
}

export function insertAchievement(db, { code, title, xpReward = 0, unlockedAt = null, icon = 'award', description = '', nowISO = NOW_ISO }) {
  db.prepare(
    `INSERT INTO achievements (code, title, description, icon, xp_reward, unlocked_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(code, title, description, icon, xpReward, unlockedAt, nowISO)
}

export function addInventory(db, code, quantity = 1, equipped = 0, nowISO = NOW_ISO) {
  db.prepare(
    `INSERT INTO user_reward_inventory (item_code, quantity, equipped, acquired_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(code, quantity, equipped, nowISO, nowISO)
}

export function setPoints(db, balance, earned = balance, spent = 0) {
  db.prepare(
    `UPDATE user_progress
     SET points_balance = ?, lifetime_points_earned = ?, lifetime_points_spent = ?, updated_at = ?
     WHERE id = 1`
  ).run(balance, earned, spent, NOW_ISO)
}

export function insertActivityRow(db, { activityType, sourceType, sourceId, localDate, occurredAt = NOW_ISO, title = '' }) {
  db.prepare(
    `INSERT INTO gamification_activities
      (activity_type, source_type, source_id, local_date, occurred_at, title, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, '{}', ?)`
  ).run(activityType, sourceType, String(sourceId), localDate, occurredAt, title, occurredAt)
}

export function insertUsage(db, { streakType, streakKey, date, shieldsSpent = 1, nowISO = NOW_ISO }) {
  db.prepare(
    `INSERT INTO streak_protection_usage (streak_type, streak_key, protected_date, shields_spent, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(streakType, String(streakKey), date, shieldsSpent, nowISO)
}

export function equippedEffects(db) {
  return resolveEquippedEffects(
    all(db, 'SELECT * FROM user_reward_inventory ORDER BY id ASC'),
    all(db, 'SELECT * FROM reward_items')
  )
}

export function insertDailyChallenge(db, override = {}, nowISO = NOW_ISO) {
  const row = {
    challenge_date: '2025-02-10',
    template_id: 'priority_tasks',
    title: 'Important First',
    description: 'Complete 1 high-priority task today.',
    icon: 'flag',
    tone: 'rose',
    difficulty: 'medium',
    activity_types: '["priority_task_completed"]',
    target: 1,
    progress: 0,
    status: 'active',
    xp_reward: 15,
    points_reward: 2,
    companion_xp_reward: 5,
    completed_at: null,
    created_at: nowISO,
    updated_at: nowISO,
    ...override
  }
  const info = db.prepare(
    `INSERT INTO daily_challenges
      (challenge_date, template_id, title, description, icon, tone, difficulty, activity_types, target, progress, status,
       xp_reward, points_reward, companion_xp_reward, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    row.challenge_date, row.template_id, row.title, row.description, row.icon, row.tone, row.difficulty,
    row.activity_types, row.target, row.progress, row.status, row.xp_reward, row.points_reward,
    row.companion_xp_reward, row.completed_at, row.created_at, row.updated_at
  )
  return Number(info.lastInsertRowid)
}

export function insertQuestRow(db, {
  weekStart = '2025-02-10',
  weekEnd = '2025-02-16',
  templateId = 'quest_balanced_week',
  title = 'Balanced Week',
  description = 'A steady mix of tasks and habits, with a shield as a bonus.',
  icon = 'scale',
  tone = 'butter',
  xp = 45,
  points = 12,
  companionXp = 15,
  bonusItemCode = 'streak_shield',
  status = 'active',
  nowISO = NOW_ISO
} = {}) {
  const info = db.prepare(
    `INSERT INTO weekly_quests
      (week_start, week_end, template_id, title, description, icon, tone, xp_reward, points_reward,
       companion_xp_reward, bonus_item_code, progress_percent, status, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)`
  ).run(weekStart, weekEnd, templateId, title, description, icon, tone, xp, points, companionXp, bonusItemCode, status, nowISO, nowISO)
  return Number(info.lastInsertRowid)
}

export function insertQuestRequirement(db, questId, { key, label, activityTypes, target, mode = 'count', sortOrder = 0 }) {
  db.prepare(
    `INSERT INTO weekly_quest_requirements
      (quest_id, requirement_key, label, activity_types, target, mode, progress, is_met, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`
  ).run(questId, key, label, JSON.stringify(activityTypes), target, mode, sortOrder)
}
