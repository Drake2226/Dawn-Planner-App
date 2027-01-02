import { insert, query, run, transaction } from 'src/database/connection'
import { nowISO, placeholders, updateById } from './helpers'

const TASK_COLUMNS = [
  'title', 'description', 'due_date', 'start_time', 'end_time', 'priority', 'category', 'color',
  'status', 'is_recurring', 'recurrence', 'reminder_at', 'notes', 'tags', 'sort_order', 'completed_at',
  'is_urgent', 'is_important', 'idempotency_key', 'goal_id', 'goal_milestone_id'
]

const SUBTASK_COLUMNS = ['title', 'is_done', 'sort_order']

const TASK_SORTS = {
  due_asc: "due_date ASC, (start_time IS NULL OR start_time = '') ASC, start_time ASC, sort_order ASC, id ASC",
  due_desc: 'due_date DESC, sort_order ASC, id DESC',
  created_desc: 'created_at DESC, id DESC',
  title_asc: 'LOWER(title) ASC, id ASC',
  priority: "CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, due_date ASC, sort_order ASC, id ASC"
}

export async function listAllTasks() {
  return query('SELECT * FROM tasks ORDER BY due_date ASC, sort_order ASC, id ASC')
}

export async function listTasksByDate(date) {
  return query('SELECT * FROM tasks WHERE due_date = ? ORDER BY sort_order ASC, start_time IS NULL, start_time ASC, id ASC', [date])
}

export async function listTasksInRange(startDate, endDate) {
  return query(
    'SELECT * FROM tasks WHERE due_date >= ? AND due_date <= ? ORDER BY due_date ASC, sort_order ASC, id ASC',
    [startDate, endDate]
  )
}

// Parameterized task list used by the Planner's All tasks view and filters.
export async function listTasksFiltered(filters = {}) {
  const where = []
  const values = []
  const status = String(filters.status || 'all')
  const today = String(filters.today || '')

  if (status === 'active') {
    where.push("status IN ('pending', 'in_progress')")
  } else if (status === 'overdue') {
    where.push("status IN ('pending', 'in_progress') AND due_date < ?")
    values.push(today || '0000-00-00')
  } else if (status === 'upcoming') {
    where.push("status IN ('pending', 'in_progress') AND due_date > ?")
    values.push(today || '0000-00-00')
  } else if (status === 'today') {
    where.push('due_date = ?')
    values.push(today || '0000-00-00')
  } else if (['pending', 'in_progress', 'completed', 'cancelled'].includes(status)) {
    where.push('status = ?')
    values.push(status)
  }

  if (filters.category) {
    where.push('LOWER(category) = LOWER(?)')
    values.push(String(filters.category).trim())
  }
  if (filters.priority) {
    where.push('priority = ?')
    values.push(String(filters.priority))
  }
  if (filters.tag) {
    const tag = String(filters.tag).trim().replace(/^#+/, '').toLowerCase()
    if (tag) {
      where.push("(',' || LOWER(REPLACE(tags, ', ', ',')) || ',') LIKE ?")
      values.push(`%,${tag},%`)
    }
  }
  const term = String(filters.search || '').trim().toLowerCase()
  if (term) {
    where.push(`(LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(notes) LIKE ? OR LOWER(category) LIKE ? OR LOWER(tags) LIKE ?)`)
    const like = `%${term}%`
    values.push(like, like, like, like, like)
  }
  if (filters.dueFrom) {
    where.push('due_date >= ?')
    values.push(String(filters.dueFrom))
  }
  if (filters.dueTo) {
    where.push('due_date <= ?')
    values.push(String(filters.dueTo))
  }

  const sort = TASK_SORTS[filters.sort] || TASK_SORTS.due_asc
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  let sql = `SELECT * FROM tasks ${clause} ORDER BY ${sort}`
  if (filters.limit !== undefined && filters.limit !== null) {
    sql += ' LIMIT ?'
    values.push(Number(filters.limit))
    if (filters.offset) {
      sql += ' OFFSET ?'
      values.push(Number(filters.offset))
    }
  }
  return query(sql, values)
}

export async function listOverdueTasks(today) {
  return query(
    `SELECT * FROM tasks
     WHERE due_date < ? AND status IN ('pending', 'in_progress')
     ORDER BY due_date ASC, id ASC`,
    [today]
  )
}

export async function listUpcomingTasks(today, limit = 20) {
  return query(
    `SELECT * FROM tasks
     WHERE due_date > ? AND status IN ('pending', 'in_progress')
     ORDER BY due_date ASC, (start_time IS NULL OR start_time = '') ASC, start_time ASC, id ASC
     LIMIT ?`,
    [today, Number(limit)]
  )
}

export async function getTask(id) {
  const rows = await query('SELECT * FROM tasks WHERE id = ?', [id])
  return rows[0] || null
}

export async function getTaskByIdempotencyKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM tasks WHERE idempotency_key = ?', [key])
  return rows[0] || null
}

export async function listTasksCreatedSince(isoTimestamp) {
  return query(
    'SELECT * FROM tasks WHERE created_at >= ? ORDER BY id ASC',
    [isoTimestamp]
  )
}

export async function listTasksByIdempotencyPrefix(prefix) {
  const clean = String(prefix || '').trim()
  if (!clean) return []
  return query(
    'SELECT * FROM tasks WHERE idempotency_key LIKE ? ORDER BY created_at ASC, id ASC',
    [`${clean}%`]
  )
}

export async function getSubtasks(taskId) {
  return query('SELECT * FROM subtasks WHERE task_id = ? ORDER BY sort_order ASC, id ASC', [taskId])
}

export async function getSubtasksForTasks(taskIds = []) {
  if (!taskIds.length) return []
  return query(
    `SELECT * FROM subtasks WHERE task_id IN (${placeholders(taskIds.length)}) ORDER BY task_id ASC, sort_order ASC, id ASC`,
    taskIds
  )
}

export async function insertSubtask(taskId, subtask, index = 0) {
  const now = nowISO()
  return insert(
    `INSERT INTO subtasks (task_id, title, is_done, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [taskId, String(subtask.title || '').trim(), subtask.is_done ? 1 : 0, Number(subtask.sort_order ?? index), now, now]
  )
}

// Syncs subtasks in place so existing rows keep their ids (and any reference to them).
async function syncSubtasks(taskId, subtasks = []) {
  const existing = await query('SELECT * FROM subtasks WHERE task_id = ? ORDER BY sort_order ASC, id ASC', [taskId])
  const existingById = new Map(existing.map(row => [Number(row.id), row]))
  const keptIds = new Set()
  const now = nowISO()
  let index = 0

  for (const subtask of subtasks) {
    const title = String(subtask?.title || '').trim()
    if (!title) continue
    const id = Number(subtask.id)
    const isDone = subtask.is_done ? 1 : 0
    if (id && existingById.has(id) && !keptIds.has(id)) {
      keptIds.add(id)
      await run(
        `UPDATE subtasks SET title = ?, is_done = ?, sort_order = ?, updated_at = ?
         WHERE id = ? AND task_id = ?`,
        [title, isDone, index, now, id, taskId]
      )
    } else {
      await insertSubtask(taskId, { title, is_done: isDone, sort_order: index }, index)
    }
    index += 1
  }

  for (const row of existing) {
    if (!keptIds.has(Number(row.id))) {
      await run('DELETE FROM subtasks WHERE id = ?', [row.id])
    }
  }
}

export async function createTask(data, subtasks = []) {
  return transaction(async () => {
    const now = nowISO()
    const id = await insert(
      `INSERT INTO tasks (
        title, description, due_date, start_time, end_time, priority, category, color, status,
        is_recurring, recurrence, reminder_at, notes, tags, sort_order, completed_at, is_urgent, is_important,
        idempotency_key, goal_id, goal_milestone_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.title, data.description ?? '', data.due_date, data.start_time ?? null, data.end_time ?? null,
        data.priority ?? 'medium', data.category ?? 'Personal', data.color ?? '#FFC9B5', data.status ?? 'pending',
        data.is_recurring ? 1 : 0, data.recurrence ?? 'none', data.reminder_at ?? null, data.notes ?? '',
        data.tags ?? '',
        Number(data.sort_order) || 0, data.completed_at ?? null,
        data.is_urgent ? 1 : 0, data.is_important ? 1 : 0,
        data.idempotency_key ?? null,
        data.goal_id ? Number(data.goal_id) : null, data.goal_milestone_id ? Number(data.goal_milestone_id) : null,
        now, now
      ]
    )
    await syncSubtasks(id, subtasks)
    return id
  })
}

export async function updateTask(id, data, subtasks) {
  return transaction(async () => {
    await updateById('tasks', TASK_COLUMNS, id, data)
    if (Array.isArray(subtasks)) {
      await syncSubtasks(id, subtasks)
    }
  })
}

export async function updateSubtask(id, data) {
  await updateById('subtasks', SUBTASK_COLUMNS, id, data)
}

export async function deleteSubtask(id) {
  await run('DELETE FROM subtasks WHERE id = ?', [id])
}

export async function deleteTask(id) {
  await run('DELETE FROM tasks WHERE id = ?', [id])
}

export async function setTaskStatus(id, status, completedAt = null) {
  await updateById('tasks', ['status', 'completed_at'], id, { status, completed_at: completedAt })
}

export async function nextSortOrder(date) {
  const rows = await query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM tasks WHERE due_date = ?', [date])
  return Number(rows[0]?.next_order ?? 0)
}

export async function reorderTasks(orderedIds = []) {
  if (!orderedIds.length) return
  await transaction(async () => {
    let index = 0
    for (const id of orderedIds) {
      await updateById('tasks', ['sort_order'], Number(id), { sort_order: index })
      index += 1
    }
  })
}

export async function duplicateTask(id, newDate = null, { reminderAt } = {}) {
  return transaction(async () => {
    const original = await getTask(id)
    if (!original) throw new Error('Task not found.')
    const subtasks = await getSubtasks(id)
    const dueDate = newDate || original.due_date
    const nextOrder = await nextSortOrder(dueDate)
    const reminder = reminderAt === undefined ? original.reminder_at : reminderAt
    const now = nowISO()
    const copyId = await insert(
      `INSERT INTO tasks (
        title, description, due_date, start_time, end_time, priority, category, color, status,
        is_recurring, recurrence, reminder_at, notes, tags, sort_order, completed_at, is_urgent, is_important,
        goal_id, goal_milestone_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `${original.title} (copy)`, original.description, dueDate, original.start_time, original.end_time,
        original.priority, original.category, original.color, 'pending', 0, 'none', reminder,
        original.notes, original.tags ?? '', nextOrder, null,
        original.is_urgent ? 1 : 0, original.is_important ? 1 : 0,
        original.goal_id ? Number(original.goal_id) : null,
        original.goal_milestone_id ? Number(original.goal_milestone_id) : null,
        now, now
      ]
    )
    for (let index = 0; index < subtasks.length; index += 1) {
      await insertSubtask(copyId, { title: subtasks[index].title, is_done: 0, sort_order: index }, index)
    }
    return copyId
  })
}

export async function moveIncompleteTasks(fromDate, toDate) {
  return transaction(async () => {
    const tasks = await listTasksByDate(fromDate)
    const moving = tasks.filter(task => ['pending', 'in_progress'].includes(task.status))
    let nextOrder = await nextSortOrder(toDate)
    for (const task of moving) {
      await updateById('tasks', ['due_date', 'sort_order', 'reminder_at'], task.id, {
        due_date: toDate,
        sort_order: nextOrder,
        reminder_at: null
      })
      nextOrder += 1
    }
    return moving.map(task => task.id)
  })
}

export async function listCompletedTasks(limit = 20, offset = 0) {
  return query(
    `SELECT * FROM tasks WHERE status = 'completed'
     ORDER BY completed_at DESC, updated_at DESC LIMIT ? OFFSET ?`,
    [limit, offset]
  )
}

export async function countCompletedTasks() {
  const rows = await query(`SELECT COUNT(*) AS total FROM tasks WHERE status = 'completed'`)
  return Number(rows[0]?.total ?? 0)
}

export async function searchTasks(term, limit = 30) {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM tasks
     WHERE LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(notes) LIKE ? OR LOWER(category) LIKE ? OR LOWER(tags) LIKE ?
     ORDER BY due_date DESC, id DESC LIMIT ?`,
    [like, like, like, like, like, limit]
  )
}

export async function countTasksByStatus(status) {
  const rows = await query('SELECT COUNT(*) AS total FROM tasks WHERE status = ?', [status])
  return Number(rows[0]?.total ?? 0)
}

// Used when a custom task category is renamed or deleted.
export async function renameTaskCategory(fromName, toName) {
  const now = nowISO()
  await run(
    'UPDATE tasks SET category = ?, updated_at = ? WHERE LOWER(category) = LOWER(?)',
    [toName, now, fromName]
  )
}

export async function reassignTaskCategory(fromName, toName) {
  const now = nowISO()
  await run(
    'UPDATE tasks SET category = ?, updated_at = ? WHERE LOWER(category) = LOWER(?)',
    [toName, now, fromName]
  )
}
