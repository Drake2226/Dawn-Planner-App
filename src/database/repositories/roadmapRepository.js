import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const ROADMAP_COLUMNS = [
  'title', 'description', 'start_date', 'target_date', 'priority', 'life_area_id', 'status',
  'reminder_enabled', 'reminder_time', 'reminder_days_before'
]

export async function listRoadmaps() {
  return query('SELECT * FROM goal_roadmaps ORDER BY updated_at DESC, id DESC')
}

export async function getRoadmap(id) {
  const rows = await query('SELECT * FROM goal_roadmaps WHERE id = ?', [id])
  return rows[0] || null
}

export async function getRoadmapByGoal(goalId) {
  const rows = await query('SELECT * FROM goal_roadmaps WHERE goal_id = ?', [goalId])
  return rows[0] || null
}

export async function createRoadmap(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO goal_roadmaps (
      goal_id, title, description, start_date, target_date, priority, life_area_id, status,
      reminder_enabled, reminder_time, reminder_days_before, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      Number(data.goal_id),
      String(data.title || '').trim(),
      String(data.description || '').trim(),
      data.start_date || null,
      data.target_date || null,
      data.priority || 'medium',
      data.life_area_id ? Number(data.life_area_id) : null,
      data.status || 'not_started',
      data.reminder_enabled === false || Number(data.reminder_enabled) === 0 ? 0 : 1,
      data.reminder_time || '09:00',
      Math.max(0, Number(data.reminder_days_before) || 0),
      now,
      now
    ]
  )
}

export async function updateRoadmap(id, data) {
  const copy = { ...data }
  if (copy.reminder_enabled !== undefined) copy.reminder_enabled = copy.reminder_enabled ? 1 : 0
  if (copy.life_area_id !== undefined) copy.life_area_id = copy.life_area_id ? Number(copy.life_area_id) : null
  await updateById('goal_roadmaps', ROADMAP_COLUMNS, id, copy)
}

export async function deleteRoadmap(id) {
  await run('DELETE FROM goal_roadmaps WHERE id = ?', [id])
}

export async function listMilestoneTasks(milestoneIds = []) {
  if (!milestoneIds.length) return []
  const placeholders = milestoneIds.map(() => '?').join(', ')
  return query(
    `SELECT * FROM tasks WHERE goal_milestone_id IN (${placeholders})
     ORDER BY due_date ASC, sort_order ASC, id ASC`,
    milestoneIds
  )
}

export async function listGoalTasks(goalId) {
  return query(
    'SELECT * FROM tasks WHERE goal_id = ? ORDER BY due_date ASC, sort_order ASC, id ASC',
    [goalId]
  )
}
