import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const FOCUS_COLUMNS = [
  'task_id', 'session_type', 'planned_duration_seconds', 'actual_duration_seconds',
  'accumulated_seconds', 'remaining_seconds', 'started_at', 'target_end_at',
  'paused_at', 'ended_at', 'status'
]

export async function createSession(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO focus_sessions (
      task_id, session_type, planned_duration_seconds, actual_duration_seconds,
      accumulated_seconds, remaining_seconds, started_at, target_end_at, paused_at,
      ended_at, status, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      data.task_id ?? null, data.session_type || 'focus',
      Number(data.planned_duration_seconds) || 1500, Number(data.actual_duration_seconds) || 0,
      Number(data.accumulated_seconds) || 0, Number(data.remaining_seconds) || 0,
      data.started_at ?? null, data.target_end_at ?? null, data.paused_at ?? null,
      data.ended_at ?? null, data.status || 'running', now, now
    ]
  )
}

export async function getSession(id) {
  const rows = await query('SELECT * FROM focus_sessions WHERE id = ?', [id])
  return rows[0] || null
}

export async function getActiveSession() {
  const rows = await query(
    `SELECT * FROM focus_sessions WHERE status IN ('running','paused') AND ended_at IS NULL ORDER BY id DESC LIMIT 1`
  )
  return rows[0] || null
}

export async function updateSession(id, data) {
  await updateById('focus_sessions', FOCUS_COLUMNS, id, data)
}

export async function completeSession(id, { status = 'completed', ended_at, actual_duration_seconds } = {}) {
  const now = ended_at || nowISO()
  await updateById('focus_sessions', ['status', 'ended_at', 'actual_duration_seconds'], id, {
    status, ended_at: now, actual_duration_seconds
  })
}

export async function listSessions({ taskId = null, status = null, from = null, to = null, limit = 100, offset = 0 } = {}) {
  const conditions = []
  const values = []
  if (taskId !== null && taskId !== undefined) { conditions.push('task_id = ?'); values.push(taskId) }
  if (status) { conditions.push('status = ?'); values.push(status) }
  if (from) { conditions.push('started_at >= ?'); values.push(from) }
  if (to) { conditions.push('started_at <= ?'); values.push(to) }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  return query(
    `SELECT * FROM focus_sessions ${where} ORDER BY started_at DESC LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  )
}

export async function deleteSession(id) {
  await run('DELETE FROM focus_sessions WHERE id = ?', [id])
}

export async function statsByDay(from, to) {
  return query(
    `SELECT substr(started_at,1,10) AS day, SUM(actual_duration_seconds) AS seconds, COUNT(*) AS sessions
     FROM focus_sessions WHERE status='completed' AND started_at >= ? AND started_at <= ?
     GROUP BY day ORDER BY day ASC`,
    [from, to]
  )
}

export async function statsByTask() {
  return query(
    `SELECT task_id, SUM(actual_duration_seconds) AS seconds, COUNT(*) AS sessions
     FROM focus_sessions WHERE status='completed' AND task_id IS NOT NULL
     GROUP BY task_id ORDER BY seconds DESC`
  )
}

export async function totalCompletedSeconds(from = null, to = null) {
  const cond = from && to ? 'AND started_at >= ? AND started_at <= ?' : ''
  const vals = from && to ? [from, to] : []
  const rows = await query(
    `SELECT COALESCE(SUM(actual_duration_seconds),0) AS total, COUNT(*) AS sessions
     FROM focus_sessions WHERE status='completed' ${cond}`,
    vals
  )
  return { total: Number(rows[0]?.total || 0), sessions: Number(rows[0]?.sessions || 0) }
}