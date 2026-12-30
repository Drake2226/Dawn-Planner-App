import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

export async function listColumns(includeArchived = false) {
  const where = includeArchived ? '' : 'WHERE is_archived = 0'
  return query(`SELECT * FROM kanban_columns ${where} ORDER BY position ASC, id ASC`)
}

export async function getColumn(id) {
  const rows = await query('SELECT * FROM kanban_columns WHERE id = ?', [id])
  return rows[0] || null
}

export async function createColumn(data) {
  const now = nowISO()
  const cols = await listColumns(true)
  const pos = data.position !== undefined ? Number(data.position) : cols.length
  const result = await insert(
    `INSERT INTO kanban_columns (name, position, color, tone, is_default, is_archived, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [String(data.name || 'Column').trim(), pos, data.color || '#C9E1FA', data.tone || 'sky', data.is_default ? 1 : 0, 0, now, now]
  )
  return result
}

export async function updateColumn(id, data) {
  const allowed = ['name', 'position', 'color', 'tone', 'is_default', 'is_archived']
  await updateById('kanban_columns', allowed, id, data)
}

export async function archiveColumn(id) {
  await updateById('kanban_columns', ['is_archived'], id, { is_archived: 1 })
}

export async function reorderColumns(orderedIds = []) {
  let index = 0
  for (const id of orderedIds) {
    await updateById('kanban_columns', ['position'], Number(id), { position: index })
    index += 1
  }
}

export async function deleteColumn(id, moveToColumnId = null) {
  const positions = await getPositionsByColumn(id)
  if (positions.length && !moveToColumnId) throw new Error('Choose where the tasks in this column should move.')
  if (positions.length && moveToColumnId) {
    for (const pos of positions) {
      const nextPos = await nextPosition(moveToColumnId)
      await upsertPosition(pos.task_id, moveToColumnId, nextPos)
    }
  }
  await run('DELETE FROM kanban_columns WHERE id = ?', [id])
}

export async function getPositionsByColumn(columnId) {
  return query('SELECT * FROM kanban_task_positions WHERE column_id = ? ORDER BY position ASC, id ASC', [columnId])
}

export async function getAllPositions() {
  return query('SELECT * FROM kanban_task_positions')
}

export async function upsertPosition(taskId, columnId, position = 0) {
  const existing = await getPosition(taskId)
  const now = nowISO()
  if (existing) {
    await run('UPDATE kanban_task_positions SET column_id = ?, position = ?, updated_at = ? WHERE task_id = ?',
      [columnId, position, now, taskId])
    return existing.id
  }
  return insert(
    `INSERT INTO kanban_task_positions (task_id, column_id, position, created_at, updated_at) VALUES (?,?,?,?,?)`,
    [taskId, columnId, position, now, now]
  )
}

export async function removePosition(taskId) {
  await run('DELETE FROM kanban_task_positions WHERE task_id = ?', [taskId])
}

export async function nextPosition(columnId) {
  const rows = await query('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM kanban_task_positions WHERE column_id = ?', [columnId])
  return Number(rows[0]?.n ?? 0)
}

export async function getPosition(taskId) {
  const rows = await query('SELECT * FROM kanban_task_positions WHERE task_id = ?', [taskId])
  return rows[0] || null
}