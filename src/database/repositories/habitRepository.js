import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const HABIT_COLUMNS = [
  'name', 'description', 'category', 'icon', 'color', 'frequency_type', 'schedule_days',
  'target_frequency', 'reminder_time', 'start_date', 'paused', 'archived', 'goal_id'
]

function normalizeGoalId(value) {
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : null
}

function serializeHabitData(data) {
  const copy = { ...data }
  if (Array.isArray(copy.schedule_days)) {
    copy.schedule_days = JSON.stringify(copy.schedule_days)
  }
  if (copy.paused !== undefined) copy.paused = copy.paused ? 1 : 0
  if (copy.archived !== undefined) copy.archived = copy.archived ? 1 : 0
  if (copy.goal_id !== undefined) copy.goal_id = normalizeGoalId(copy.goal_id)
  return copy
}

export async function listHabits({ includeArchived = false } = {}) {
  if (includeArchived) {
    return query('SELECT * FROM habits ORDER BY archived ASC, paused ASC, id DESC')
  }
  return query('SELECT * FROM habits WHERE archived = 0 ORDER BY paused ASC, id DESC')
}

export async function getHabit(id) {
  const rows = await query('SELECT * FROM habits WHERE id = ?', [id])
  return rows[0] || null
}

export async function createHabit(data) {
  const now = nowISO()
  const clean = serializeHabitData(data)
  return insert(
    `INSERT INTO habits (
      name, description, category, icon, color, frequency_type, schedule_days, target_frequency,
      reminder_time, start_date, paused, archived, goal_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      clean.name, clean.description ?? '', clean.category ?? 'Health', clean.icon ?? 'sparkles',
      clean.color ?? '#C9EBD9', clean.frequency_type ?? 'daily',
      Array.isArray(data.schedule_days) ? JSON.stringify(data.schedule_days) : (clean.schedule_days ?? '[0,1,2,3,4,5,6]'),
      Number(clean.target_frequency) || 1, clean.reminder_time ?? null, clean.start_date,
      clean.paused ? 1 : 0, clean.archived ? 1 : 0, clean.goal_id ?? null, now, now
    ]
  )
}

export async function updateHabit(id, data) {
  await updateById('habits', HABIT_COLUMNS, id, serializeHabitData(data))
}

export async function deleteHabit(id) {
  await run('DELETE FROM habits WHERE id = ?', [id])
}

export async function getHabitLogs(habitId) {
  return query('SELECT * FROM habit_logs WHERE habit_id = ? AND completed = 1 ORDER BY log_date ASC', [habitId])
}

export async function getAllHabitLogs() {
  return query('SELECT * FROM habit_logs WHERE completed = 1 ORDER BY habit_id ASC, log_date ASC')
}

export async function getHabitLogsInRange(startDate, endDate) {
  return query(
    'SELECT * FROM habit_logs WHERE completed = 1 AND log_date >= ? AND log_date <= ? ORDER BY habit_id ASC, log_date ASC',
    [startDate, endDate]
  )
}

export async function getHabitLog(habitId, date) {
  const rows = await query('SELECT * FROM habit_logs WHERE habit_id = ? AND log_date = ?', [habitId, date])
  return rows[0] || null
}

export async function setHabitLog(habitId, date, completed, note = '') {
  const now = nowISO()
  if (completed) {
    await run(
      `INSERT INTO habit_logs (habit_id, log_date, completed, note, created_at, updated_at)
       VALUES (?, ?, 1, ?, ?, ?)
       ON CONFLICT(habit_id, log_date) DO UPDATE SET
         completed = 1, note = CASE WHEN excluded.note <> '' THEN excluded.note ELSE habit_logs.note END,
         updated_at = excluded.updated_at`,
      [habitId, date, note, now, now]
    )
    return true
  }
  await run('DELETE FROM habit_logs WHERE habit_id = ? AND log_date = ?', [habitId, date])
  return false
}

export async function searchHabits(term, limit = 30) {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM habits WHERE LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(category) LIKE ?
     ORDER BY archived ASC, id DESC LIMIT ?`,
    [like, like, like, limit]
  )
}

export async function countHabitCompletions() {
  const rows = await query('SELECT COUNT(*) AS total FROM habit_logs WHERE completed = 1')
  return Number(rows[0]?.total ?? 0)
}
