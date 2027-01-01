import * as foodRepo from 'src/database/repositories/foodDiaryRepository'
import * as mealRepo from 'src/database/repositories/mealPlanRepository'
import { runExclusive } from 'src/database/connection'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import { cancelRecord } from 'src/services/NotificationService'
import { revokeActivity, trackActivity } from 'src/services/GamificationService'
import { uiRef } from 'src/services/wellnessShared'
import { addDays, currentTimeHHMM, isValidISO, parseLocalDateTime, todayISO } from 'src/utils/dates'
import {
  MEAL_CATEGORIES,
  NUTRITION_FIELDS,
  normalizeNullableNumber,
  nutritionSeriesByDate,
  scaleNutrition,
  sumNutrition
} from 'src/utils/wellness'

const CATEGORY_VALUES = MEAL_CATEGORIES.map(item => item.value)
export const NUTRITION_TARGETS_KEY = 'wellness_nutrition_targets'

function normalizeFood(form, existing = null) {
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Food name is required.')
  const servingSize = Number(form.serving_size)
  return {
    name,
    brand: String(form.brand ?? existing?.brand ?? '').trim(),
    serving_size: Number.isFinite(servingSize) && servingSize > 0 ? servingSize : 1,
    serving_unit: String(form.serving_unit || existing?.serving_unit || 'serving').trim() || 'serving',
    calories: normalizeNullableNumber(form.calories),
    protein: normalizeNullableNumber(form.protein),
    carbohydrates: normalizeNullableNumber(form.carbohydrates),
    fat: normalizeNullableNumber(form.fat),
    fiber: normalizeNullableNumber(form.fiber),
    is_custom: 1,
    is_favorite: form.is_favorite !== undefined ? (form.is_favorite ? 1 : 0) : Number(existing?.is_favorite || 0)
  }
}

export async function listFoods(term = '') {
  return foodRepo.listFoodItems(term)
}

export async function getFood(id) {
  return foodRepo.getFoodItem(id)
}

export async function saveFood(form, { id = null } = {}) {
  const existing = id ? await foodRepo.getFoodItem(id) : null
  if (id && !existing) throw new Error('Food not found.')
  const payload = normalizeFood(form, existing)
  let foodId = id
  if (existing) await foodRepo.updateFoodItem(id, payload)
  else foodId = await foodRepo.createFoodItem(payload)
  uiRef().notify(existing ? 'Food updated' : 'Food saved')
  uiRef().bump()
  return foodId
}

export async function deleteFood(id) {
  await foodRepo.deleteFoodItem(id)
  uiRef().notify('Food deleted', 'info')
  uiRef().bump()
}

export async function toggleFoodFavorite(id, favorite) {
  await foodRepo.setFoodFavorite(id, favorite)
  uiRef().bump()
}

function normalizeEntry(form, existing = null) {
  const foodName = String(form.food_name || '').trim()
  if (!foodName) throw new Error('Food name is required.')
  const category = CATEGORY_VALUES.includes(form.meal_category) ? form.meal_category : (existing?.meal_category || 'custom')
  let consumedAt = String(form.consumed_at || '').trim()
  if (!consumedAt) consumedAt = `${form.date || todayISO()}T${form.time || currentTimeHHMM()}`
  if (!parseLocalDateTime(consumedAt)) throw new Error('Enter a valid date and time.')
  const quantity = Number(form.quantity)
  if (Number.isFinite(quantity) && quantity < 0) throw new Error('Quantity cannot be negative.')
  const servingSize = Number(form.serving_size)
  return {
    food_id: form.food_id ? Number(form.food_id) : (existing?.food_id ?? null),
    meal_plan_id: existing?.meal_plan_id ?? null,
    source_key: existing?.source_key ?? null,
    food_name: foodName,
    meal_category: category,
    quantity: Number.isFinite(quantity) ? quantity : 1,
    serving_size: Number.isFinite(servingSize) && servingSize > 0 ? servingSize : 1,
    serving_unit: String(form.serving_unit || existing?.serving_unit || 'serving').trim() || 'serving',
    calories: normalizeNullableNumber(form.calories),
    protein: normalizeNullableNumber(form.protein),
    carbohydrates: normalizeNullableNumber(form.carbohydrates),
    fat: normalizeNullableNumber(form.fat),
    fiber: normalizeNullableNumber(form.fiber),
    consumed_at: consumedAt.slice(0, 16),
    notes: String(form.notes ?? existing?.notes ?? '').trim(),
    photo_path: String(form.photo_path ?? existing?.photo_path ?? '')
  }
}

export async function saveDiaryEntry(form, { id = null } = {}) {
  const existing = id ? await foodRepo.getDiaryEntry(id) : null
  if (id && !existing) throw new Error('Food diary entry not found.')
  const payload = normalizeEntry(form, existing)
  let entryId = id
  if (existing) await foodRepo.updateDiaryEntry(id, payload)
  else entryId = await foodRepo.createDiaryEntry(payload)
  if (!existing) {
    await trackActivity({
      activityType: 'meal_logged',
      sourceType: 'food_diary',
      sourceId: entryId,
      title: `Meal: ${payload.food_name}`
    })
  }
  uiRef().notify(existing ? 'Entry updated' : 'Food logged')
  uiRef().bump()
  return entryId
}

export async function deleteDiaryEntry(id) {
  await foodRepo.deleteDiaryEntry(id)
  await revokeActivity({
    activityType: 'meal_logged',
    sourceType: 'food_diary',
    sourceId: id
  })
  uiRef().notify('Food entry deleted', 'info')
  uiRef().bump()
}

// Returns the latest distinct foods recorded in the last 45 days for quick reuse.
export async function listRecentFoodEntries(limit = 8) {
  const end = todayISO()
  const rows = await foodRepo.listDiaryEntriesInRange(addDays(end, -45), end)
  const sorted = [...rows].sort((a, b) => String(b.consumed_at || '').localeCompare(String(a.consumed_at || '')))
  const seen = new Set()
  const out = []
  for (const row of sorted) {
    const key = `${row.food_name}|${row.serving_unit}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(row)
    if (out.length >= limit) break
  }
  return out
}

export async function getDayDiary(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Choose a valid date.')
  const entries = await foodRepo.listDiaryEntriesByDate(date)
  const groups = MEAL_CATEGORIES.map(category => {
    const rows = entries.filter(entry => entry.meal_category === category.value)
    return { ...category, entries: rows, totals: sumNutrition(rows) }
  })
  const plans = await mealRepo.listMealPlansInRange(date, date)
  const planItems = await mealRepo.listMealPlanItems(plans.map(plan => plan.id))
  const itemsByPlan = new Map()
  for (const item of planItems) {
    if (!itemsByPlan.has(item.meal_plan_id)) itemsByPlan.set(item.meal_plan_id, [])
    itemsByPlan.get(item.meal_plan_id).push(item)
  }
  const plannedMeals = plans.map(plan => ({ ...plan, items: itemsByPlan.get(plan.id) || [] }))
  return {
    date,
    entries,
    groups,
    totals: sumNutrition(entries),
    plannedMeals,
    consumedPlanIds: new Set(entries.map(entry => Number(entry.meal_plan_id)).filter(Boolean))
  }
}

// Converts a planned meal into diary entries once. Later calls return the same rows.
export async function consumePlannedMeal(mealPlanId, { adjustments = [], consumedAt = null } = {}) {
  return runExclusive(async () => {
    const plan = await mealRepo.getMealPlan(mealPlanId)
    if (!plan) throw new Error('Meal not found.')
    const existing = await foodRepo.listDiaryEntriesByMealPlan(mealPlanId)
    if (existing.length) return { entries: existing, already: true, planId: mealPlanId }
    const items = await mealRepo.listMealPlanItems([mealPlanId])
    const timestamp = consumedAt && parseLocalDateTime(consumedAt)
      ? String(consumedAt).slice(0, 16)
      : `${plan.planned_date}T${plan.planned_time || currentTimeHHMM()}`
    const created = []
    if (items.length) {
      let index = 0
      for (const item of items) {
        const adjustment = adjustments.find(row => Number(row.index) === index)
        const actualQtyRaw = adjustment ? Number(adjustment.quantity) : Number(item.quantity)
        const actualQty = Number.isFinite(actualQtyRaw) ? Math.max(0, actualQtyRaw) : Number(item.quantity) || 0
        const baseQty = Number(item.quantity) > 0 ? Number(item.quantity) : 1
        const scaled = scaleNutrition(item, actualQty, baseQty)
        const entryId = await foodRepo.createDiaryEntry({
          food_id: item.food_id,
          meal_plan_id: plan.id,
          source_key: `meal_plan:${plan.id}:${index}`,
          food_name: item.food_name,
          meal_category: plan.meal_category,
          quantity: actualQty,
          serving_size: 1,
          serving_unit: item.serving_unit,
          calories: scaled.calories,
          protein: scaled.protein,
          carbohydrates: scaled.carbohydrates,
          fat: scaled.fat,
          fiber: scaled.fiber,
          consumed_at: timestamp,
          notes: item.notes,
          photo_path: ''
        })
        created.push(await foodRepo.getDiaryEntry(entryId))
        index += 1
      }
    } else {
      const entryId = await foodRepo.createDiaryEntry({
        food_id: null,
        meal_plan_id: plan.id,
        source_key: `meal_plan:${plan.id}:0`,
        food_name: plan.meal_name,
        meal_category: plan.meal_category,
        quantity: 1,
        serving_size: 1,
        serving_unit: 'serving',
        calories: null,
        protein: null,
        carbohydrates: null,
        fat: null,
        fiber: null,
        consumed_at: timestamp,
        notes: plan.notes,
        photo_path: plan.photo_path
      })
      created.push(await foodRepo.getDiaryEntry(entryId))
    }
    await mealRepo.setMealPlanStatus(plan.id, 'consumed', new Date().toISOString())
    await cancelRecord('meal', plan.id)
    for (const entry of created) {
      await trackActivity({
        activityType: 'meal_logged',
        sourceType: 'food_diary',
        sourceId: entry.id,
        title: `Meal: ${entry.food_name}`
      })
    }
    uiRef().notify('Meal recorded in Food Diary')
    uiRef().bump()
    return { entries: created, already: false, planId: plan.id }
  })
}

export async function getNutritionTargets() {
  const saved = await getSetting(NUTRITION_TARGETS_KEY, null)
  const data = saved && typeof saved === 'object' ? saved : {}
  const targets = {}
  for (const field of NUTRITION_FIELDS) targets[field] = normalizeNullableNumber(data[field])
  return targets
}

export async function saveNutritionTargets(form = {}) {
  const targets = {}
  for (const field of NUTRITION_FIELDS) {
    const value = normalizeNullableNumber(form[field])
    targets[field] = value !== null && value < 0 ? null : value
  }
  await setSetting(NUTRITION_TARGETS_KEY, targets)
  uiRef().notify('Nutrition targets saved')
  uiRef().bump()
  return targets
}

function round1(value) {
  return Math.round(value * 10) / 10
}

export async function getNutritionAnalytics(days = 7, endDate = todayISO()) {
  if (!isValidISO(endDate)) throw new Error('Choose a valid end date.')
  const safeDays = Math.max(1, Math.min(90, Number(days) || 7))
  const startDate = addDays(endDate, -(safeDays - 1))
  const [entries, plans, foods] = await Promise.all([
    foodRepo.listDiaryEntriesInRange(startDate, endDate),
    mealRepo.listMealPlansInRange(startDate, endDate),
    foodRepo.listFoodItems('')
  ])
  const series = nutritionSeriesByDate(entries, startDate, endDate)
  const totals = sumNutrition(entries)
  const knownCalorieDays = series.filter(day => day.entries > 0 && !day.unknown.calories)
  const avgCalories = knownCalorieDays.length
    ? round1(knownCalorieDays.reduce((sum, day) => sum + day.calories, 0) / knownCalorieDays.length)
    : null
  const foodCounts = new Map()
  for (const entry of entries) {
    const name = entry.food_name
    const current = foodCounts.get(name) || { name, count: 0, calories: null }
    current.count += 1
    const kcal = normalizeNullableNumber(entry.calories)
    if (kcal !== null) current.calories = round1((current.calories || 0) + kcal)
    foodCounts.set(name, current)
  }
  const topFoods = [...foodCounts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 5)
  const mealDistribution = MEAL_CATEGORIES.map(category => {
    const rows = entries.filter(entry => entry.meal_category === category.value)
    const known = rows.filter(row => normalizeNullableNumber(row.calories) !== null)
    return {
      category: category.value,
      label: category.label,
      entries: rows.length,
      calories: known.length ? round1(known.reduce((sum, row) => sum + Number(row.calories), 0)) : null
    }
  }).filter(item => item.entries > 0)
  const mealCounts = new Map()
  for (const plan of plans.filter(item => item.status === 'consumed')) {
    mealCounts.set(plan.meal_name, (mealCounts.get(plan.meal_name) || 0) + 1)
  }
  const frequentMeals = [...mealCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 5)
  return {
    startDate,
    endDate,
    days: series,
    totals,
    hasData: entries.length > 0,
    avgCalories: Number.isFinite(avgCalories) ? avgCalories : null,
    topFoods,
    frequentMeals,
    mealDistribution,
    favoriteFoods: foods.filter(food => Number(food.is_favorite) === 1)
  }
}
