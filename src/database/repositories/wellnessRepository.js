import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const WELLNESS_COLUMNS = [
  'water_goal', 'sleep_goal', 'meditation_goal', 'breathing_goal', 'steps_goal', 'meditation_minutes',
  'breathing_sessions', 'note'
]
const SLEEP_COLUMNS = ['bedtime', 'wake_time', 'duration_minutes', 'quality', 'note']

export async function getWellnessLog(date) {
  const rows = await query('SELECT * FROM wellness_logs WHERE log_date = ?', [date])
  return rows[0] || null
}

export async function ensureWellnessLog(date, defaults = {}) {
  const existing = await getWellnessLog(date)
  if (existing) return existing
  const now = nowISO()
  await run(
    `INSERT OR IGNORE INTO wellness_logs (
      log_date, water_goal, sleep_goal, meditation_goal, breathing_goal, steps_goal, meditation_minutes,
      breathing_sessions, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, '', ?, ?)`,
    [
      date, Number(defaults.water_goal) || 8, Number(defaults.sleep_goal) || 8,
      Number(defaults.meditation_goal) || 10, Number(defaults.breathing_goal) || 1,
      Number(defaults.steps_goal) || 8000, now, now
    ]
  )
  return getWellnessLog(date)
}

export async function updateWellnessLog(date, data) {
  const keys = WELLNESS_COLUMNS.filter(key => data[key] !== undefined)
  if (!keys.length) return getWellnessLog(date)
  const values = keys.map(key => data[key])
  const sets = keys.map(key => `${key} = ?`)
  sets.push('updated_at = ?')
  values.push(nowISO(), date)
  await run(`UPDATE wellness_logs SET ${sets.join(', ')} WHERE log_date = ?`, values)
  return getWellnessLog(date)
}

export async function getWaterLogsForDate(date) {
  return query('SELECT * FROM water_logs WHERE log_date = ? ORDER BY id ASC', [date])
}

export async function addWaterLog(date, amountMl = 250) {
  return insert(
    'INSERT INTO water_logs (log_date, amount_ml, created_at) VALUES (?, ?, ?)',
    [date, Number(amountMl) || 250, nowISO()]
  )
}

export async function removeWaterLog(id) {
  await run('DELETE FROM water_logs WHERE id = ?', [id])
}

export async function getWaterLogsInRange(startDate, endDate) {
  return query(
    'SELECT * FROM water_logs WHERE log_date >= ? AND log_date <= ? ORDER BY log_date ASC, id ASC',
    [startDate, endDate]
  )
}

export async function getStepLog(date) {
  const rows = await query('SELECT * FROM step_logs WHERE log_date = ?', [date])
  return rows[0] || null
}

export async function upsertStepLog(date, steps) {
  const now = nowISO()
  await run(
    `INSERT INTO step_logs (log_date, steps, created_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(log_date) DO UPDATE SET
       steps = excluded.steps, updated_at = excluded.updated_at`,
    [date, Math.max(0, Math.round(Number(steps) || 0)), now, now]
  )
  return getStepLog(date)
}

export async function getStepLogsInRange(startDate, endDate) {
  return query(
    'SELECT * FROM step_logs WHERE log_date >= ? AND log_date <= ? ORDER BY log_date ASC',
    [startDate, endDate]
  )
}

export async function getSleepLog(date) {
  const rows = await query('SELECT * FROM sleep_logs WHERE log_date = ?', [date])
  return rows[0] || null
}

export async function upsertSleepLog(date, data) {
  const now = nowISO()
  await run(
    `INSERT INTO sleep_logs (log_date, bedtime, wake_time, duration_minutes, quality, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(log_date) DO UPDATE SET
       bedtime = excluded.bedtime, wake_time = excluded.wake_time, duration_minutes = excluded.duration_minutes,
       quality = excluded.quality, note = excluded.note, updated_at = excluded.updated_at`,
    [
      date, data.bedtime ?? null, data.wake_time ?? null, Math.max(0, Number(data.duration_minutes) || 0),
      Math.min(5, Math.max(1, Number(data.quality) || 3)), data.note ?? '', now, now
    ]
  )
  return getSleepLog(date)
}

export async function updateSleepLog(date, data) {
  const keys = SLEEP_COLUMNS.filter(key => data[key] !== undefined)
  if (!keys.length) return getSleepLog(date)
  const values = keys.map(key => data[key])
  const sets = keys.map(key => `${key} = ?`)
  sets.push('updated_at = ?')
  values.push(nowISO(), date)
  await run(`UPDATE sleep_logs SET ${sets.join(', ')} WHERE log_date = ?`, values)
  return getSleepLog(date)
}

export async function deleteSleepLog(date) {
  await run('DELETE FROM sleep_logs WHERE log_date = ?', [date])
}

export async function getSleepLogsInRange(startDate, endDate) {
  return query(
    'SELECT * FROM sleep_logs WHERE log_date >= ? AND log_date <= ? ORDER BY log_date ASC',
    [startDate, endDate]
  )
}

export async function getWellnessLogsInRange(startDate, endDate) {
  return query(
    'SELECT * FROM wellness_logs WHERE log_date >= ? AND log_date <= ? ORDER BY log_date ASC',
    [startDate, endDate]
  )
}

export async function getRecentWellnessLogs(limit = 14) {
  return query('SELECT * FROM wellness_logs ORDER BY log_date DESC LIMIT ?', [limit])
}

export async function getRecentSleepLogs(limit = 14) {
  return query('SELECT * FROM sleep_logs ORDER BY log_date DESC LIMIT ?', [limit])
}
