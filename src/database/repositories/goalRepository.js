import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const GOAL_COLUMNS = [
  'title', 'description', 'category', 'goal_type', 'target_date', 'progress', 'status', 'image',
  'color', 'reminder_at', 'life_area_id', 'priority', 'is_on_hold', 'start_date'
]
const MILESTONE_COLUMNS = ['title', 'is_done', 'due_date', 'sort_order', 'description', 'notes', 'completed_at']

function buildGoalFilter({ goalType = '', status = '', category = '', search = '', lifeAreaId = null } = {}) {
  const where = ['1 = 1']
  const values = []
  if (goalType) {
    where.push('goal_type = ?')
    values.push(goalType)
  }
  if (status) {
    where.push('status = ?')
    values.push(status)
  } else {
    where.push(`status != 'archived'`)
  }
  if (category) {
    where.push('category = ?')
    values.push(category)
  }
  if (lifeAreaId) {
    where.push('life_area_id = ?')
    values.push(Number(lifeAreaId))
  }
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    where.push('(LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(category) LIKE ?)')
    values.push(like, like, like)
  }
  return { clause: where.join(' AND '), values }
}

export async function listGoals(options = {}) {
  const { clause, values } = buildGoalFilter(options)
  return query(
    `SELECT * FROM personal_goals WHERE ${clause}
     ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END, target_date IS NULL, target_date ASC, id DESC`,
    values
  )
}

export async function getGoal(id) {
  const rows = await query('SELECT * FROM personal_goals WHERE id = ?', [id])
  return rows[0] || null
}

export async function createGoal(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO personal_goals (
      title, description, category, goal_type, target_date, progress, status, image, color, reminder_at,
      life_area_id, priority, is_on_hold, start_date, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title, data.description ?? '', data.category ?? 'Personal', data.goal_type ?? 'short',
      data.target_date ?? null, Math.min(100, Math.max(0, Number(data.progress) || 0)), data.status ?? 'active',
      data.image ?? '', data.color ?? '#DCD2FF', data.reminder_at ?? null,
      data.life_area_id ?? null, data.priority ?? 'medium', Number(data.is_on_hold) ? 1 : 0, data.start_date ?? null,
      now, now
    ]
  )
}

export async function updateGoal(id, data) {
  await updateById('personal_goals', GOAL_COLUMNS, id, data)
}

export async function deleteGoal(id) {
  await run('DELETE FROM personal_goals WHERE id = ?', [id])
}

export async function getMilestones(goalId) {
  return query('SELECT * FROM goal_milestones WHERE goal_id = ? ORDER BY sort_order ASC, id ASC', [goalId])
}

export async function getAllMilestones() {
  return query('SELECT * FROM goal_milestones ORDER BY goal_id ASC, sort_order ASC, id ASC')
}

export async function getMilestone(id) {
  const rows = await query('SELECT * FROM goal_milestones WHERE id = ?', [id])
  return rows[0] || null
}

export async function addMilestone(goalId, data) {
  const now = nowISO()
  const title = String(data.title || '').trim()
  if (!title) throw new Error('Milestone title is required.')
  return insert(
    `INSERT INTO goal_milestones (goal_id, title, is_done, due_date, sort_order, description, notes, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      goalId, title, data.is_done ? 1 : 0, data.due_date ?? null, Number(data.sort_order) || 0,
      String(data.description || '').trim(), String(data.notes || '').trim(), data.completed_at ?? null, now, now
    ]
  )
}

export async function updateMilestone(id, data) {
  const copy = { ...data }
  if (copy.is_done !== undefined) copy.is_done = copy.is_done ? 1 : 0
  await updateById('goal_milestones', MILESTONE_COLUMNS, id, copy)
}

export async function reorderMilestones(orderedIds = []) {
  let order = 0
  for (const id of orderedIds) {
    await updateById('goal_milestones', ['sort_order'], Number(id), { sort_order: order })
    order += 1
  }
}

export async function deleteMilestone(id) {
  await run('DELETE FROM goal_milestones WHERE id = ?', [id])
}

export async function searchGoals(term, limit = 30) {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM personal_goals
     WHERE LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(category) LIKE ?
     ORDER BY id DESC LIMIT ?`,
    [like, like, like, limit]
  )
}

export async function countGoalsByStatus(status) {
  const rows = await query('SELECT COUNT(*) AS total FROM personal_goals WHERE status = ?', [status])
  return Number(rows[0]?.total ?? 0)
}
