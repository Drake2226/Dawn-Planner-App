import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const AREA_COLUMNS = ['name', 'description', 'icon', 'color', 'sort_order', 'is_archived']
const ASSESSMENT_COLUMNS = ['rating', 'note', 'assessed_at']

export async function listLifeAreas({ includeArchived = true } = {}) {
  const where = includeArchived ? '1 = 1' : 'is_archived = 0'
  return query(
    `SELECT * FROM life_areas WHERE ${where}
     ORDER BY is_archived ASC, sort_order ASC, id ASC`
  )
}

export async function getLifeArea(id) {
  const rows = await query('SELECT * FROM life_areas WHERE id = ?', [id])
  return rows[0] || null
}

export async function findLifeAreaByName(name, excludeId = null) {
  const rows = await query(
    'SELECT * FROM life_areas WHERE LOWER(name) = LOWER(?) AND id != ?',
    [String(name || '').trim(), excludeId ?? 0]
  )
  return rows[0] || null
}

export async function createLifeArea(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO life_areas (name, description, icon, color, sort_order, is_default, is_archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`,
    [
      String(data.name || '').trim(),
      String(data.description || '').trim(),
      data.icon || 'sparkles',
      data.color || '#DCD2FF',
      Number(data.sort_order) || 0,
      now,
      now
    ]
  )
}

export async function updateLifeArea(id, data) {
  await updateById('life_areas', AREA_COLUMNS, id, data)
}

export async function deleteLifeArea(id) {
  await run('DELETE FROM life_areas WHERE id = ?', [id])
}

export async function setLifeAreaOrder(orderedIds = []) {
  let order = 0
  for (const id of orderedIds) {
    await updateById('life_areas', ['sort_order'], Number(id), { sort_order: order })
    order += 1
  }
}

export async function listAssessments({ areaId = null } = {}) {
  if (areaId) {
    return query(
      'SELECT * FROM life_area_assessments WHERE life_area_id = ? ORDER BY assessed_at ASC, id ASC',
      [areaId]
    )
  }
  return query('SELECT * FROM life_area_assessments ORDER BY assessed_at ASC, id ASC')
}

export async function getAssessment(id) {
  const rows = await query('SELECT * FROM life_area_assessments WHERE id = ?', [id])
  return rows[0] || null
}

export async function createAssessment(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO life_area_assessments (life_area_id, rating, note, assessed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      Number(data.life_area_id),
      Number(data.rating),
      String(data.note || '').trim(),
      data.assessed_at,
      now,
      now
    ]
  )
}

export async function updateAssessment(id, data) {
  await updateById('life_area_assessments', ASSESSMENT_COLUMNS, id, data)
}

export async function deleteAssessment(id) {
  await run('DELETE FROM life_area_assessments WHERE id = ?', [id])
}

export async function countGoalsForArea(areaId) {
  const rows = await query('SELECT COUNT(*) AS total FROM personal_goals WHERE life_area_id = ?', [areaId])
  return Number(rows[0]?.total ?? 0)
}

export async function reassignGoals(fromAreaId, toAreaId) {
  await run(
    'UPDATE personal_goals SET life_area_id = ?, updated_at = ? WHERE life_area_id = ?',
    [toAreaId ?? null, nowISO(), fromAreaId]
  )
  await run(
    'UPDATE goal_roadmaps SET life_area_id = ?, updated_at = ? WHERE life_area_id = ?',
    [toAreaId ?? null, nowISO(), fromAreaId]
  )
  await run(
    'UPDATE vision_boards SET life_area_id = ?, updated_at = ? WHERE life_area_id = ?',
    [toAreaId ?? null, nowISO(), fromAreaId]
  )
  await run(
    'UPDATE vision_board_items SET life_area_id = ?, updated_at = ? WHERE life_area_id = ?',
    [toAreaId ?? null, nowISO(), fromAreaId]
  )
}
