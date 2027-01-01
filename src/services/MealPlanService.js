import * as mealRepo from 'src/database/repositories/mealPlanRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'
import { deleteTaskById, saveTask, toggleTaskComplete } from 'src/services/TaskService'
import { uiRef } from 'src/services/wellnessShared'
import { addDays, isValidISO, parseLocalDateTime, toLocalDateTimeInput, todayISO } from 'src/utils/dates'
import {
  MEAL_CATEGORIES,
  aggregateShoppingItems,
  mealCategoryLabel,
  normalizeNullableNumber,
  normalizeTimeHHMM
} from 'src/utils/wellness'
import { normalizeTitle } from 'src/utils/taskDedupe'

const CATEGORY_VALUES = MEAL_CATEGORIES.map(item => item.value)

function normalizeItem(item) {
  const name = String(item.food_name || item.name || '').trim()
  const quantity = Number(item.quantity)
  return {
    food_id: item.food_id ? Number(item.food_id) : null,
    food_name: name,
    quantity: Number.isFinite(quantity) && quantity >= 0 ? quantity : 0,
    serving_unit: String(item.serving_unit || 'serving').trim() || 'serving',
    calories: normalizeNullableNumber(item.calories),
    protein: normalizeNullableNumber(item.protein),
    carbohydrates: normalizeNullableNumber(item.carbohydrates),
    fat: normalizeNullableNumber(item.fat),
    fiber: normalizeNullableNumber(item.fiber),
    notes: String(item.notes || '').trim()
  }
}

function normalizePlan(form, existing = null) {
  const mealName = String(form.meal_name || form.name || '').trim()
  if (!mealName) throw new Error('Meal name is required.')
  const plannedDate = form.planned_date || existing?.planned_date
  if (!isValidISO(plannedDate)) throw new Error('Choose a valid planned date.')
  const category = CATEGORY_VALUES.includes(form.meal_category) ? form.meal_category : (existing?.meal_category || 'custom')
  const reminderMinutes = Math.max(0, Math.min(1440, Math.round(Number(form.reminder_minutes ?? existing?.reminder_minutes ?? 0) || 0)))
  return {
    meal_name: mealName,
    meal_category: category,
    planned_date: plannedDate,
    planned_time: normalizeTimeHHMM(form.planned_time) || null,
    notes: String(form.notes ?? existing?.notes ?? '').trim(),
    ingredients: String(form.ingredients ?? existing?.ingredients ?? '').trim(),
    instructions: String(form.instructions ?? existing?.instructions ?? '').trim(),
    photo_path: String(form.photo_path ?? existing?.photo_path ?? ''),
    status: existing?.status || 'planned',
    consumed_at: existing?.consumed_at ?? null,
    reminder_enabled: form.reminder_enabled ? 1 : 0,
    reminder_minutes: reminderMinutes,
    task_id: existing?.task_id ?? form.task_id ?? null,
    journal_entry_id: form.journal_entry_id ? Number(form.journal_entry_id) : (existing?.journal_entry_id ?? null)
  }
}

async function attachItems(plans) {
  const items = await mealRepo.listMealPlanItems(plans.map(plan => plan.id))
  const grouped = new Map()
  for (const item of items) {
    if (!grouped.has(item.meal_plan_id)) grouped.set(item.meal_plan_id, [])
    grouped.get(item.meal_plan_id).push(item)
  }
  return plans.map(plan => ({ ...plan, items: grouped.get(plan.id) || [] }))
}

export async function listMealsInRange(startDate, endDate) {
  return attachItems(await mealRepo.listMealPlansInRange(startDate, endDate))
}

export async function listMealsForDate(date) {
  return listMealsInRange(date, date)
}

export async function getMealWithItems(id) {
  const plan = await mealRepo.getMealPlan(id)
  if (!plan) return null
  const items = await mealRepo.listMealPlanItems([id])
  return { ...plan, items }
}

export function mealPlanAt(plan) {
  const parsed = parseLocalDateTime(`${plan.planned_date}T${plan.planned_time || '00:00'}`)
  if (!parsed) return null
  return new Date(parsed.getTime() - (Number(plan.reminder_minutes) || 0) * 60000)
}

export async function syncMealReminder(plan, { requestPermission = false } = {}) {
  if (!plan) return
  if (plan.status !== 'planned' || !Number(plan.reminder_enabled) || !plan.planned_time) {
    await cancelRecord('meal', plan.id)
    return
  }
  const when = mealPlanAt(plan)
  if (!when || when.getTime() <= Date.now()) {
    await cancelRecord('meal', plan.id)
    return
  }
  await scheduleNotification({
    module: 'meal',
    recordId: plan.id,
    title: `Meal: ${plan.meal_name}`,
    body: `${mealCategoryLabel(plan.meal_category)} at ${plan.planned_time}`,
    at: toLocalDateTimeInput(when),
    requestPermission
  })
}

export async function saveMealPlan(form, { id = null } = {}) {
  const existing = id ? await mealRepo.getMealPlan(id) : null
  if (id && !existing) throw new Error('Meal not found.')
  const payload = normalizePlan(form, existing)
  const items = Array.isArray(form.items)
    ? form.items.map(normalizeItem).filter(item => item.food_name)
    : undefined
  let planId = id
  if (existing) await mealRepo.updateMealPlan(id, payload, items)
  else planId = await mealRepo.createMealPlan(payload, items || [])
  const saved = await mealRepo.getMealPlan(planId)
  await syncMealReminder(saved)
  uiRef().notify(existing ? 'Meal updated' : 'Meal planned')
  uiRef().bump()
  return planId
}

export async function deleteMealPlan(id) {
  await cancelRecord('meal', id)
  await mealRepo.deleteMealPlan(id)
  uiRef().notify('Meal removed', 'info')
  uiRef().bump()
}

export async function setMealPlanStatus(id, status) {
  if (!['planned', 'skipped'].includes(status)) throw new Error('Use the Food Diary to mark a meal consumed.')
  const plan = await mealRepo.getMealPlan(id)
  if (!plan) throw new Error('Meal not found.')
  await mealRepo.setMealPlanStatus(id, status, null)
  const saved = await mealRepo.getMealPlan(id)
  await syncMealReminder(saved)
  uiRef().notify(status === 'skipped' ? 'Meal skipped' : 'Meal restored to planned')
  uiRef().bump()
}

export async function duplicateMealPlan(id, newDate = null) {
  if (newDate && !isValidISO(newDate)) throw new Error('Choose a valid date.')
  const copyId = await mealRepo.duplicateMealPlan(id, newDate)
  uiRef().notify('Meal duplicated')
  uiRef().bump()
  return copyId
}

export async function moveMealPlan(id, newDate) {
  if (!isValidISO(newDate)) throw new Error('Choose a valid date.')
  const plan = await mealRepo.getMealPlan(id)
  if (!plan) throw new Error('Meal not found.')
  await mealRepo.moveMealPlan(id, newDate)
  const saved = await mealRepo.getMealPlan(id)
  await syncMealReminder(saved)
  uiRef().notify('Meal moved')
  uiRef().bump()
}

export async function copyMealsToDate(fromDate, toDate) {
  if (!isValidISO(fromDate) || !isValidISO(toDate)) throw new Error('Choose valid dates.')
  const ids = await mealRepo.copyMealsToDate(fromDate, toDate)
  uiRef().notify(ids.length ? `${ids.length} ${ids.length === 1 ? 'meal' : 'meals'} copied` : 'No meals to copy', ids.length ? 'success' : 'info')
  uiRef().bump()
  return ids
}

export async function listMealTemplates(term = '') {
  const rows = await mealRepo.listMealTemplates(term)
  return rows.map(row => {
    let items = []
    try {
      items = JSON.parse(row.items || '[]')
    } catch {
      items = []
    }
    return { ...row, itemsArray: Array.isArray(items) ? items : [] }
  })
}

export async function saveMealAsTemplate(planId, { name = '', isFavorite = true } = {}) {
  const plan = await getMealWithItems(planId)
  if (!plan) throw new Error('Meal not found.')
  const templateName = String(name || plan.meal_name).trim()
  if (!templateName) throw new Error('Template name is required.')
  const items = plan.items.map(item => normalizeItem(item))
  const id = await mealRepo.createMealTemplate({
    name: templateName,
    meal_category: plan.meal_category,
    items: JSON.stringify(items),
    ingredients: plan.ingredients,
    instructions: plan.instructions,
    is_favorite: isFavorite
  })
  uiRef().notify('Meal saved to templates')
  uiRef().bump()
  return id
}

export async function deleteMealTemplate(id) {
  await mealRepo.deleteMealTemplate(id)
  uiRef().notify('Template deleted', 'info')
  uiRef().bump()
}

export async function toggleMealTemplateFavorite(id, favorite) {
  await mealRepo.setMealTemplateFavorite(id, favorite)
  uiRef().bump()
}

export async function planFromTemplate(templateId, { planned_date = todayISO(), meal_category = null, planned_time = null } = {}) {
  if (!isValidISO(planned_date)) throw new Error('Choose a valid planned date.')
  const template = await mealRepo.getMealTemplate(templateId)
  if (!template) throw new Error('Template not found.')
  let items = []
  try {
    items = JSON.parse(template.items || '[]')
  } catch {
    items = []
  }
  return saveMealPlan({
    meal_name: template.name,
    meal_category: meal_category || template.meal_category,
    planned_date,
    planned_time,
    ingredients: template.ingredients,
    instructions: template.instructions,
    items: Array.isArray(items) ? items : []
  })
}

// Creates or reuses task rows for a shopping list. Existing records are updated, not duplicated.
export async function generateShoppingList({ startDate, endDate }) {
  if (!isValidISO(startDate) || !isValidISO(endDate)) throw new Error('Choose valid dates.')
  if (endDate < startDate) throw new Error('The end date cannot be before the start date.')
  const plans = (await listMealsInRange(startDate, endDate)).filter(plan => plan.status !== 'skipped')
  const items = aggregateShoppingItems(plans)
  let created = 0
  let reused = 0
  for (const item of items) {
    const unit = String(item.unit || '').trim()
    const quantity = Number(item.quantity) > 0 ? item.quantity : null
    const key = `shopping:${normalizeTitle(item.name)}|${unit.toLowerCase()}`
    const title = `Buy ${item.name}${quantity ? ` (${quantity}${unit ? ` ${unit}` : ''})` : ''}`
    const existing = await taskRepo.getTaskByIdempotencyKey(key)
    if (existing) {
      if (existing.status === 'completed' || existing.title !== title) {
        await saveTask(
          { ...existing, title, status: 'pending', notes: `Shopping list from meal plan (${startDate} to ${endDate})` },
          { id: existing.id, dedupeWindowMs: 0 }
        )
      }
      reused += 1
      continue
    }
    await saveTask(
      {
        title,
        description: `Shopping list from meal plan (${startDate} to ${endDate})`,
        due_date: startDate,
        priority: 'medium',
        category: 'Errands',
        notes: 'Generated from Meal Planner',
        status: 'pending'
      },
      { subtasks: [], idempotencyKey: key, dedupeWindowMs: 0 }
    )
    created += 1
  }
  uiRef().notify(items.length ? `Shopping list ready: ${created} new, ${reused} existing` : 'No planned ingredients found', items.length ? 'success' : 'info')
  uiRef().bump()
  return { items, created, reused }
}

export async function getShoppingTasks() {
  return taskRepo.listTasksByIdempotencyPrefix('shopping:')
}

export async function addCustomShoppingItem(name, dueDate = todayISO()) {
  const clean = String(name || '').trim()
  if (!clean) throw new Error('Enter a shopping item.')
  const date = isValidISO(dueDate) ? dueDate : todayISO()
  return saveTask(
    {
      title: clean.startsWith('Buy ') ? clean : `Buy ${clean}`,
      description: 'Custom shopping list item',
      due_date: date,
      category: 'Errands',
      notes: 'Added to Meal Planner shopping list',
      status: 'pending'
    },
    { subtasks: [], idempotencyKey: `shopping:custom:${normalizeTitle(clean)}:${Date.now()}`, dedupeWindowMs: 0 }
  )
}

export async function toggleShoppingTask(task) {
  if (!task) return
  await toggleTaskComplete(task.id, task.status === 'completed' ? false : true)
}

export async function removeShoppingTask(id) {
  await deleteTaskById(id)
}

export async function createMealTask(planId) {
  const plan = await mealRepo.getMealPlan(planId)
  if (!plan) throw new Error('Meal not found.')
  const key = `wellness:meal:${planId}`
  const existing = await taskRepo.getTaskByIdempotencyKey(key)
  const taskId = await saveTask(
    {
      title: existing ? existing.title : `Meal: ${plan.meal_name}`,
      description: plan.instructions || plan.ingredients || plan.notes || '',
      due_date: existing?.due_date || plan.planned_date,
      start_time: plan.planned_time || null,
      category: 'Health',
      status: 'pending',
      notes: 'Created from Meal Planner'
    },
    { id: existing?.id ?? null, idempotencyKey: key, dedupeWindowMs: 0 }
  )
  if (Number(plan.task_id) !== Number(taskId)) await mealRepo.updateMealPlan(planId, { task_id: taskId })
  uiRef().notify(existing ? 'Task already exists' : 'Task created')
  return taskId
}

export function weekRangeFor(dateISO, weekStart = 1) {
  const start = new Date(`${dateISO}T12:00:00`)
  const day = start.getDay()
  const diff = (day - Number(weekStart) + 7) % 7
  start.setDate(start.getDate() - diff)
  const startISO = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`
  return { start: startISO, end: addDays(startISO, 6) }
}
