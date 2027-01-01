import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const FOOD_COLUMNS = [
  'name', 'brand', 'serving_size', 'serving_unit', 'calories', 'protein', 'carbohydrates',
  'fat', 'fiber', 'is_custom', 'is_favorite'
]
const ENTRY_COLUMNS = [
  'food_id', 'meal_plan_id', 'source_key', 'food_name', 'meal_category', 'quantity',
  'serving_size', 'serving_unit', 'calories', 'protein', 'carbohydrates', 'fat', 'fiber',
  'consumed_at', 'notes', 'photo_path'
]

export async function listFoodItems(term = '') {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM food_items
     WHERE LOWER(name) LIKE ? OR LOWER(brand) LIKE ?
     ORDER BY is_favorite DESC, name ASC`,
    [like, like]
  )
}

export async function getFoodItem(id) {
  const rows = await query('SELECT * FROM food_items WHERE id = ?', [id])
  return rows[0] || null
}

export async function createFoodItem(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO food_items (
      name, brand, serving_size, serving_unit, calories, protein, carbohydrates, fat, fiber,
      is_custom, is_favorite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.brand ?? '', Number(data.serving_size) || 1, data.serving_unit || 'serving',
      data.calories ?? null, data.protein ?? null, data.carbohydrates ?? null, data.fat ?? null,
      data.fiber ?? null, data.is_custom ? 1 : 0, data.is_favorite ? 1 : 0, now, now
    ]
  )
}

export async function updateFoodItem(id, data) {
  await updateById('food_items', FOOD_COLUMNS, id, data)
}

export async function deleteFoodItem(id) {
  await run('DELETE FROM food_items WHERE id = ?', [id])
}

export async function setFoodFavorite(id, favorite) {
  await updateById('food_items', ['is_favorite'], id, { is_favorite: favorite ? 1 : 0 })
}

export async function listDiaryEntriesByDate(date) {
  return query(
    `SELECT * FROM food_diary_entries WHERE substr(consumed_at, 1, 10) = ?
     ORDER BY consumed_at ASC, id ASC`,
    [date]
  )
}

export async function listDiaryEntriesInRange(startDate, endDate) {
  return query(
    `SELECT * FROM food_diary_entries WHERE substr(consumed_at, 1, 10) >= ? AND substr(consumed_at, 1, 10) <= ?
     ORDER BY consumed_at ASC, id ASC`,
    [startDate, endDate]
  )
}

export async function getDiaryEntry(id) {
  const rows = await query('SELECT * FROM food_diary_entries WHERE id = ?', [id])
  return rows[0] || null
}

export async function listDiaryEntriesByMealPlan(mealPlanId) {
  return query('SELECT * FROM food_diary_entries WHERE meal_plan_id = ? ORDER BY id ASC', [mealPlanId])
}

export async function findDiaryEntryBySourceKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM food_diary_entries WHERE source_key = ?', [key])
  return rows[0] || null
}

export async function createDiaryEntry(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO food_diary_entries (
      food_id, meal_plan_id, source_key, food_name, meal_category, quantity, serving_size, serving_unit,
      calories, protein, carbohydrates, fat, fiber, consumed_at, notes, photo_path, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.food_id ?? null, data.meal_plan_id ?? null, data.source_key ?? null, data.food_name,
      data.meal_category || 'custom', Number(data.quantity) || 0, Number(data.serving_size) || 1,
      data.serving_unit || 'serving', data.calories ?? null, data.protein ?? null,
      data.carbohydrates ?? null, data.fat ?? null, data.fiber ?? null, data.consumed_at,
      data.notes ?? '', data.photo_path ?? '', now, now
    ]
  )
}

export async function updateDiaryEntry(id, data) {
  await updateById('food_diary_entries', ENTRY_COLUMNS, id, data)
}

export async function deleteDiaryEntry(id) {
  await run('DELETE FROM food_diary_entries WHERE id = ?', [id])
}
