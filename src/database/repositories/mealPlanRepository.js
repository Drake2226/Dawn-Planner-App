import { insert, query, run, transaction } from 'src/database/connection'
import { nowISO, placeholders, updateById } from './helpers'

const PLAN_COLUMNS = [
  'meal_name', 'meal_category', 'planned_date', 'planned_time', 'notes', 'ingredients',
  'instructions', 'photo_path', 'status', 'consumed_at', 'reminder_enabled', 'reminder_minutes',
  'task_id', 'journal_entry_id'
]
const ITEM_COLUMNS = [
  'food_id', 'food_name', 'quantity', 'serving_unit', 'calories', 'protein',
  'carbohydrates', 'fat', 'fiber', 'notes'
]
const TEMPLATE_COLUMNS = ['name', 'meal_category', 'items', 'ingredients', 'instructions', 'is_favorite']

export async function listMealPlansInRange(startDate, endDate) {
  return query(
    `SELECT * FROM meal_plans WHERE planned_date >= ? AND planned_date <= ?
     ORDER BY planned_date ASC, planned_time IS NULL, planned_time ASC, id ASC`,
    [startDate, endDate]
  )
}

export async function listRecentMealPlans(limit = 60) {
  return query(
    'SELECT * FROM meal_plans ORDER BY planned_date DESC, planned_time IS NULL, planned_time ASC, id DESC LIMIT ?',
    [Math.max(1, Number(limit) || 60)]
  )
}

export async function getMealPlan(id) {
  const rows = await query('SELECT * FROM meal_plans WHERE id = ?', [id])
  return rows[0] || null
}

export async function listMealPlanItems(planIds = []) {
  if (!planIds.length) return []
  return query(
    `SELECT * FROM meal_plan_items WHERE meal_plan_id IN (${placeholders(planIds.length)})
     ORDER BY meal_plan_id ASC, id ASC`,
    planIds
  )
}

async function replaceItems(planId, items = []) {
  await run('DELETE FROM meal_plan_items WHERE meal_plan_id = ?', [planId])
  const now = nowISO()
  for (const item of items) {
    const name = String(item.food_name || '').trim()
    if (!name) continue
    await insert(
      `INSERT INTO meal_plan_items (
        meal_plan_id, food_id, food_name, quantity, serving_unit, calories, protein, carbohydrates,
        fat, fiber, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        planId, item.food_id ?? null, name, Number(item.quantity) || 0, item.serving_unit || 'serving',
        item.calories ?? null, item.protein ?? null, item.carbohydrates ?? null,
        item.fat ?? null, item.fiber ?? null, String(item.notes || '').trim(), now, now
      ]
    )
  }
}

export async function createMealPlan(data, items = []) {
  return transaction(async () => {
    const now = nowISO()
    const id = await insert(
      `INSERT INTO meal_plans (
        meal_name, meal_category, planned_date, planned_time, notes, ingredients, instructions, photo_path,
        status, consumed_at, reminder_enabled, reminder_minutes, task_id, journal_entry_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.meal_name, data.meal_category || 'custom', data.planned_date, data.planned_time ?? null,
        data.notes ?? '', data.ingredients ?? '', data.instructions ?? '', data.photo_path ?? '',
        data.status || 'planned', data.consumed_at ?? null, data.reminder_enabled ? 1 : 0,
        Number(data.reminder_minutes) || 0, data.task_id ?? null, data.journal_entry_id ?? null, now, now
      ]
    )
    await replaceItems(id, items)
    return id
  })
}

export async function updateMealPlan(id, data, items) {
  return transaction(async () => {
    await updateById('meal_plans', PLAN_COLUMNS, id, data)
    if (Array.isArray(items)) await replaceItems(id, items)
  })
}

export async function deleteMealPlan(id) {
  await run('DELETE FROM meal_plans WHERE id = ?', [id])
}

export async function setMealPlanStatus(id, status, consumedAt = null) {
  await updateById('meal_plans', ['status', 'consumed_at'], id, { status, consumed_at: consumedAt })
}

export async function moveMealPlan(id, newDate) {
  await updateById('meal_plans', ['planned_date'], id, { planned_date: newDate })
}

export async function duplicateMealPlan(id, newDate = null) {
  return transaction(async () => {
    const plan = await getMealPlan(id)
    if (!plan) throw new Error('Meal not found.')
    const items = (await listMealPlanItems([id])).map(item => ({ ...item }))
    return createMealPlan(
      {
        ...plan,
        id: undefined,
        planned_date: newDate || plan.planned_date,
        status: 'planned',
        consumed_at: null,
        reminder_enabled: 0,
        task_id: null
      },
      items
    )
  })
}

// Copies all meals from one date to another date. Returns the new plan ids.
export async function copyMealsToDate(fromDate, toDate) {
  return transaction(async () => {
    const plans = await listMealPlansInRange(fromDate, fromDate)
    const ids = []
    for (const plan of plans) {
      const copyId = await duplicateMealPlan(plan.id, toDate)
      ids.push(copyId)
    }
    return ids
  })
}

export async function listMealTemplates(term = '') {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM meal_templates
     WHERE LOWER(name) LIKE ? OR LOWER(ingredients) LIKE ?
     ORDER BY is_favorite DESC, name ASC`,
    [like, like]
  )
}

export async function getMealTemplate(id) {
  const rows = await query('SELECT * FROM meal_templates WHERE id = ?', [id])
  return rows[0] || null
}

export async function createMealTemplate(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO meal_templates (name, meal_category, items, ingredients, instructions, is_favorite, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.meal_category || 'custom', data.items || '[]', data.ingredients ?? '',
      data.instructions ?? '', data.is_favorite ? 1 : 0, now, now
    ]
  )
}

export async function updateMealTemplate(id, data) {
  await updateById('meal_templates', TEMPLATE_COLUMNS, id, data)
}

export async function deleteMealTemplate(id) {
  await run('DELETE FROM meal_templates WHERE id = ?', [id])
}

export async function setMealTemplateFavorite(id, favorite) {
  await updateById('meal_templates', ['is_favorite'], id, { is_favorite: favorite ? 1 : 0 })
}
