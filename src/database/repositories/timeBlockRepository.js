import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const BLOCK_COLUMNS = [
  'task_id', 'title', 'description', 'start_at', 'end_at', 'timezone',
  'status', 'color', 'recurrence_rule', 'actual_duration_seconds'
]

export async function createBlock(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO task_time_blocks (
      task_id, title, description, start_at, end_at, timezone, status, color,
      recurrence_rule, actual_duration_seconds, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      data.task_id ?? null, String(data.title || 'Time block').trim(),
      String(data.description || '').trim(), data.start_at, data.end_at,
      data.timezone || '', data.status || 'planned', data.color || '#C9E1FA',
      data.recurrence_rule || 'none', Number(data.actual_duration_seconds) || 0, now, now
    ]
  )
}

export async function getBlock(id) {
  const rows = await query('SELECT * FROM task_time_blocks WHERE id = ?', [id])
  return rows[0] || null
}

export async function updateBlock(id, data) {
  await updateById('task_time_blocks', BLOCK_COLUMNS, id, data)
}

export async function deleteBlock(id) {
  await run('DELETE FROM task_time_blocks WHERE id = ?', [id])
}

export async function listBlocksInRange(startAt, endAt) {
  return query(
    `SELECT * FROM task_time_blocks WHERE start_at <= ? AND end_at >= ? ORDER BY start_at ASC, id ASC`,
    [endAt, startAt]
  )
}

export async function listBlocksByTask(taskId) {
  return query('SELECT * FROM task_time_blocks WHERE task_id = ? ORDER BY start_at ASC', [taskId])
}

export async function listAllBlocks() {
  return query('SELECT * FROM task_time_blocks ORDER BY start_at ASC')
}
