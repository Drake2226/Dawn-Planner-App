import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const PROGRESS_COLUMNS = ['xp', 'daily_bonus_date', 'tasks_completed', 'habits_completed', 'journals_written']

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
