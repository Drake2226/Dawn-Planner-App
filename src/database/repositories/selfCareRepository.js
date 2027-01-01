import { insert, query, run, transaction } from 'src/database/connection'
import { nowISO, placeholders, updateById } from './helpers'

const ACTIVITY_COLUMNS = [
  'name', 'description', 'category_id', 'estimated_duration', 'icon', 'color', 'recurrence',
  'preferred_time', 'reminder_enabled', 'notes', 'is_active'
]
const ROUTINE_COLUMNS = [
  'name', 'description', 'schedule_type', 'schedule_days', 'schedule_weekday', 'preferred_time',
  'reminder_enabled', 'reminder_time', 'habit_id', 'task_id', 'journal_entry_id', 'is_favorite', 'is_archived'
]
const ITEM_COLUMNS = ['activity_id', 'name', 'position', 'duration', 'notes']
const COMPLETION_COLUMNS = [
  'routine_id', 'activity_id', 'routine_item_id', 'item_name', 'session_id', 'log_date',
  'completed_at', 'status', 'actual_duration', 'notes'
]
const SESSION_COLUMNS = [
  'routine_id', 'session_date', 'started_at', 'paused_at', 'accumulated_seconds',
  'current_item_id', 'status', 'ended_at'
]

export async function listSelfCareCategories() {
  return query('SELECT * FROM self_care_categories ORDER BY is_default DESC, name ASC')
}

export async function createSelfCareCategory({ name, color = '#D8D3D6' }) {
  const clean = String(name || '').trim()
  if (!clean) throw new Error('Category name is required.')
  const existing = await query('SELECT * FROM self_care_categories WHERE LOWER(name) = LOWER(?)', [clean])
  if (existing.length) return existing[0]
  const now = nowISO()
  const id = await insert(
    'INSERT INTO self_care_categories (name, color, is_default, created_at, updated_at) VALUES (?, ?, 0, ?, ?)',
    [clean, color, now, now]
  )
  const rows = await query('SELECT * FROM self_care_categories WHERE id = ?', [id])
  return rows[0] || null
}

export async function listActivities({ includeArchived = true } = {}) {
  const clause = includeArchived ? '' : 'WHERE a.is_active = 1'
  return query(
    `SELECT a.*, c.name AS category_name, c.color AS category_color
     FROM self_care_activities a
     LEFT JOIN self_care_categories c ON c.id = a.category_id
     ${clause}
     ORDER BY a.is_active DESC, a.name ASC`,
    []
  )
}

export async function getActivity(id) {
  const rows = await query(
    `SELECT a.*, c.name AS category_name, c.color AS category_color
     FROM self_care_activities a
     LEFT JOIN self_care_categories c ON c.id = a.category_id
     WHERE a.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function createActivity(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO self_care_activities (
      name, description, category_id, estimated_duration, icon, color, recurrence, preferred_time,
      reminder_enabled, notes, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.description ?? '', data.category_id ?? null, Number(data.estimated_duration) || 10,
      data.icon || 'sparkles', data.color || '#DCD2FF', data.recurrence || 'daily',
      data.preferred_time ?? null, data.reminder_enabled ? 1 : 0, data.notes ?? '',
      data.is_active === false ? 0 : 1, now, now
    ]
  )
}

export async function updateActivity(id, data) {
  await updateById('self_care_activities', ACTIVITY_COLUMNS, id, data)
}

export async function deleteActivity(id) {
  await run('DELETE FROM self_care_activities WHERE id = ?', [id])
}

export async function setActivityActive(id, active) {
  await updateById('self_care_activities', ['is_active'], id, { is_active: active ? 1 : 0 })
}

export async function listRoutines({ includeArchived = true } = {}) {
  const clause = includeArchived ? '' : 'WHERE r.is_archived = 0'
  return query(
    `SELECT r.*, h.name AS habit_name FROM self_care_routines r
     LEFT JOIN habits h ON h.id = r.habit_id
     ${clause}
     ORDER BY r.is_archived ASC, r.is_favorite DESC, r.name ASC`,
    []
  )
}

export async function getRoutine(id) {
  const rows = await query(
    `SELECT r.*, h.name AS habit_name FROM self_care_routines r
     LEFT JOIN habits h ON h.id = r.habit_id
     WHERE r.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function listRoutineItems(routineId) {
  return query(
    `SELECT i.*, a.icon AS activity_icon, a.color AS activity_color, c.name AS category_name
     FROM self_care_routine_items i
     LEFT JOIN self_care_activities a ON a.id = i.activity_id
     LEFT JOIN self_care_categories c ON c.id = a.category_id
     WHERE i.routine_id = ?
     ORDER BY i.position ASC, i.id ASC`,
    [routineId]
  )
}

export async function listItemsForRoutines(routineIds = []) {
  if (!routineIds.length) return []
  return query(
    `SELECT * FROM self_care_routine_items WHERE routine_id IN (${placeholders(routineIds.length)})
     ORDER BY routine_id ASC, position ASC, id ASC`,
    routineIds
  )
}

async function replaceRoutineItems(routineId, items = []) {
  await run('DELETE FROM self_care_routine_items WHERE routine_id = ?', [routineId])
  const now = nowISO()
  let position = 0
  for (const item of items) {
    const name = String(item.name || '').trim()
    if (!name) continue
    await insert(
      `INSERT INTO self_care_routine_items (routine_id, activity_id, name, position, duration, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        routineId, item.activity_id ?? null, name, position, Number(item.duration) || 0,
        String(item.notes || '').trim(), now, now
      ]
    )
    position += 1
  }
}

export async function createRoutine(data, items = []) {
  return transaction(async () => {
    const now = nowISO()
    const id = await insert(
      `INSERT INTO self_care_routines (
        name, description, schedule_type, schedule_days, schedule_weekday, preferred_time,
        reminder_enabled, reminder_time, habit_id, task_id, journal_entry_id, is_favorite, is_archived,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.name, data.description ?? '', data.schedule_type || 'daily',
        data.schedule_days || '[0,1,2,3,4,5,6]', data.schedule_weekday ?? null,
        data.preferred_time ?? null, data.reminder_enabled ? 1 : 0, data.reminder_time ?? null,
        data.habit_id ?? null, data.task_id ?? null, data.journal_entry_id ?? null,
        data.is_favorite ? 1 : 0, data.is_archived ? 1 : 0, now, now
      ]
    )
    await replaceRoutineItems(id, items)
    return id
  })
}

export async function updateRoutine(id, data, items) {
  return transaction(async () => {
    await updateById('self_care_routines', ROUTINE_COLUMNS, id, data)
    if (Array.isArray(items)) await replaceRoutineItems(id, items)
  })
}

export async function deleteRoutine(id) {
  await run('DELETE FROM self_care_routines WHERE id = ?', [id])
}

export async function duplicateRoutine(id) {
  return transaction(async () => {
    const routine = await getRoutine(id)
    if (!routine) throw new Error('Routine not found.')
    const items = await listRoutineItems(id)
    return createRoutine(
      {
        name: `${routine.name} (copy)`,
        description: routine.description,
        schedule_type: routine.schedule_type,
        schedule_days: routine.schedule_days,
        schedule_weekday: routine.schedule_weekday,
        preferred_time: routine.preferred_time,
        reminder_enabled: 0,
        reminder_time: routine.reminder_time,
        habit_id: null,
        task_id: null,
        journal_entry_id: routine.journal_entry_id
      },
      items.map(item => ({
        activity_id: item.activity_id,
        name: item.name,
        duration: item.duration,
        notes: item.notes
      }))
    )
  })
}

export async function setRoutineFavorite(id, favorite) {
  await updateById('self_care_routines', ['is_favorite'], id, { is_favorite: favorite ? 1 : 0 })
}

export async function setRoutineArchived(id, archived) {
  await updateById('self_care_routines', ['is_archived'], id, { is_archived: archived ? 1 : 0 })
}

export async function listCompletionsInRange(startDate, endDate) {
  return query(
    `SELECT * FROM self_care_completions WHERE log_date >= ? AND log_date <= ?
     ORDER BY log_date ASC, id ASC`,
    [startDate, endDate]
  )
}

export async function listCompletionsForRoutine(routineId, startDate = null, endDate = null) {
  const values = [routineId]
  const where = ['routine_id = ?']
  if (startDate) {
    where.push('log_date >= ?')
    values.push(startDate)
  }
  if (endDate) {
    where.push('log_date <= ?')
    values.push(endDate)
  }
  return query(
    `SELECT * FROM self_care_completions WHERE ${where.join(' AND ')} ORDER BY log_date ASC, id ASC`,
    values
  )
}

export async function listCompletionsBySession(sessionId) {
  return query('SELECT * FROM self_care_completions WHERE session_id = ? ORDER BY id ASC', [sessionId])
}

export async function getCompletion(routineId, routineItemId, logDate) {
  const rows = await query(
    `SELECT * FROM self_care_completions
     WHERE routine_id = ? AND routine_item_id = ? AND log_date = ?`,
    [routineId, routineItemId, logDate]
  )
  return rows[0] || null
}

export async function upsertCompletion(data) {
  const existing = data.routine_item_id
    ? await getCompletion(data.routine_id, data.routine_item_id, data.log_date)
    : null
  const now = nowISO()
  if (existing) {
    await updateById('self_care_completions', ['completed_at', 'status', 'actual_duration', 'notes', 'session_id', 'activity_id', 'item_name'], existing.id, {
      activity_id: data.activity_id ?? existing.activity_id,
      item_name: data.item_name ?? existing.item_name,
      session_id: data.session_id ?? existing.session_id,
      completed_at: data.completed_at ?? null,
      status: data.status,
      actual_duration: Number(data.actual_duration) || 0,
      notes: data.notes ?? ''
    })
    return query('SELECT * FROM self_care_completions WHERE id = ?', [existing.id]).then(rows => rows[0] || null)
  }
  const id = await insert(
    `INSERT INTO self_care_completions (
      routine_id, activity_id, routine_item_id, item_name, session_id, log_date, completed_at,
      status, actual_duration, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.routine_id, data.activity_id ?? null, data.routine_item_id ?? null, data.item_name ?? '',
      data.session_id ?? null, data.log_date, data.completed_at ?? null, data.status || 'completed',
      Number(data.actual_duration) || 0, data.notes ?? '', now, now
    ]
  )
  const rows = await query('SELECT * FROM self_care_completions WHERE id = ?', [id])
  return rows[0] || null
}

export async function deleteCompletion(id) {
  await run('DELETE FROM self_care_completions WHERE id = ?', [id])
}

export async function getSession(id) {
  const rows = await query('SELECT * FROM self_care_sessions WHERE id = ?', [id])
  return rows[0] || null
}

export async function getOpenSession(routineId, sessionDate) {
  const rows = await query(
    `SELECT * FROM self_care_sessions
     WHERE routine_id = ? AND session_date = ? AND status IN ('running','paused')
     ORDER BY id DESC LIMIT 1`,
    [routineId, sessionDate]
  )
  return rows[0] || null
}

export async function createSession(data) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO self_care_sessions (
      routine_id, session_date, started_at, paused_at, accumulated_seconds, current_item_id,
      status, ended_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.routine_id, data.session_date, data.started_at ?? null, data.paused_at ?? null,
      Number(data.accumulated_seconds) || 0, data.current_item_id ?? null,
      data.status || 'running', data.ended_at ?? null, now, now
    ]
  )
  return getSession(id)
}

export async function updateSession(id, data) {
  await updateById('self_care_sessions', SESSION_COLUMNS, id, data)
  return getSession(id)
}
