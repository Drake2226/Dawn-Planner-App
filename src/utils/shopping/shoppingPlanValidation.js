// Validators for AI shopping outputs. AI may propose requirement lists, meal
// plans and explanations, but price/total fields are never trusted or stored
// from AI output. All prices/totals come from deterministic engines.
import { normalizeUnit } from './units.js'

function cleanText(value, max = 160) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max)
}

function cleanQuantity(value, fallback = 1) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return fallback
  return Math.min(100000, Math.round(number * 1000) / 1000)
}

function validateIngredient(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = cleanText(raw.name ?? raw.item ?? raw.product, 100)
  if (!name) return null
  return {
    name,
    quantity: cleanQuantity(raw.quantity ?? raw.qty, 1),
    unit: normalizeUnit(cleanText(raw.unit, 20) || 'pc')
  }
}

export function validateShoppingRequirementsOutput(output) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const summary = cleanText(output.summary ?? output.explanation, 1500)
  const requirements = []
  const rawList = Array.isArray(output.requirements) ? output.requirements : Array.isArray(output.items) ? output.items : []
  for (const raw of rawList.slice(0, 60)) {
    if (typeof raw === 'string') {
      const name = cleanText(raw, 100)
      if (name) requirements.push({ name, quantity: 1, unit: 'pc', essential: true, notes: '' })
      continue
    }
    if (!raw || typeof raw !== 'object') continue
    const name = cleanText(raw.name ?? raw.item ?? raw.product, 100)
    if (!name) continue
    requirements.push({
      name,
      quantity: cleanQuantity(raw.quantity ?? raw.qty, 1),
      unit: normalizeUnit(cleanText(raw.unit, 20) || 'pc'),
      essential: raw.essential === undefined ? raw.priority !== 'optional' : Boolean(raw.essential),
      notes: cleanText(raw.notes ?? raw.note, 240)
    })
  }
  if (!summary && !requirements.length) errors.push('summary or requirements are required.')
  if (!requirements.length) errors.push('At least one requirement is required.')
  const warnings = Array.isArray(output.warnings)
    ? output.warnings.slice(0, 8).map(item => cleanText(item, 300)).filter(Boolean)
    : []
  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : {
      summary: summary || 'Shopping requirements prepared.',
      requirements,
      warnings,
      days: Number.isFinite(Number(output.days)) ? Math.max(1, Math.min(60, Math.round(Number(output.days)))) : null,
      people: Number.isFinite(Number(output.people)) ? Math.max(1, Math.min(50, Math.round(Number(output.people)))) : null,
      meals_per_day: Number.isFinite(Number(output.meals_per_day)) ? Math.max(1, Math.min(6, Math.round(Number(output.meals_per_day)))) : null
    }
  }
}

export function validateMealPlanOutput(output, { days = 3, people = 1 } = {}) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const meals = []
  for (const raw of Array.isArray(output.meals) ? output.meals.slice(0, 60) : []) {
    if (!raw || typeof raw !== 'object') continue
    const name = cleanText(raw.name ?? raw.meal, 160)
    if (!name) continue
    const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : [])
      .map(validateIngredient)
      .filter(Boolean)
      .slice(0, 20)
    const substitutions = Array.isArray(raw.substitutions)
      ? raw.substitutions.slice(0, 6).map(item => {
          if (typeof item === 'string') return { for: '', options: [cleanText(item, 80)] }
          if (!item || typeof item !== 'object') return null
          const options = Array.isArray(item.options) ? item.options.slice(0, 5).map(opt => cleanText(opt, 80)).filter(Boolean) : []
          const forItem = cleanText(item.for ?? item.ingredient, 80)
          return forItem || options.length ? { for: forItem, options } : null
        }).filter(Boolean)
      : []
    const instructions = Array.isArray(raw.instructions)
      ? raw.instructions.slice(0, 12).map(item => cleanText(item, 400)).filter(Boolean)
      : []
    meals.push({
      day: Number.isFinite(Number(raw.day)) ? Math.max(1, Math.min(60, Math.round(Number(raw.day)))) : 1,
      meal_type: cleanText(raw.meal_type ?? raw.type, 24).toLowerCase() || 'meal',
      name,
      servings: Number.isFinite(Number(raw.servings)) ? Math.max(1, Math.min(50, Math.round(Number(raw.servings)))) : Math.max(1, Number(people) || 1),
      ingredients,
      instructions,
      substitutions,
      nutrition: null
    })
  }
  const grocery = []
  const rawRequirements = Array.isArray(output.grocery_requirements)
    ? output.grocery_requirements
    : Array.isArray(output.groceryRequirements)
      ? output.groceryRequirements
      : []
  for (const raw of rawRequirements.slice(0, 80)) {
    const ingredient = validateIngredient(raw)
    if (!ingredient) continue
    grocery.push({ ...ingredient, essential: raw.essential === false ? false : true, source: 'meal_plan' })
  }
  if (!meals.length && !grocery.length) errors.push('The meal plan needs at least one meal or grocery requirement.')
  const warnings = Array.isArray(output.warnings)
    ? output.warnings.slice(0, 8).map(item => cleanText(item, 300)).filter(Boolean)
    : []
  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : {
      days: Number.isFinite(Number(output.days)) ? Math.max(1, Math.min(14, Math.round(Number(output.days)))) : Number(days) || 3,
      people: Number.isFinite(Number(output.people)) ? Math.max(1, Math.min(20, Math.round(Number(output.people)))) : Number(people) || 1,
      mealsPerDay: Number.isFinite(Number(output.meals_per_day ?? output.mealsPerDay)) ? Math.max(1, Math.min(4, Math.round(Number(output.meals_per_day ?? output.mealsPerDay)))) : 3,
      meals,
      groceryRequirements: grocery,
      warnings,
      note: 'Ingredient quantities are planning estimates. Prices, totals and availability are calculated from retrieved product/pricing data, never from AI output.',
      nutrition_note: 'Nutrition is only shown when reliable matched product data provides it.'
    }
  }
}

export function validateShoppingAdviceOutput(output) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const summary = cleanText(output.summary ?? output.explanation, 3000)
  if (!summary) errors.push('summary is required.')
  const recommendations = []
  for (const raw of Array.isArray(output.recommendations) ? output.recommendations.slice(0, 8) : []) {
    if (typeof raw === 'string') {
      const title = cleanText(raw, 200)
      if (title) recommendations.push({ title, explanation: '', priority: 'medium' })
      continue
    }
    if (!raw || typeof raw !== 'object') continue
    const title = cleanText(raw.title, 200)
    if (!title) continue
    recommendations.push({
      title,
      explanation: cleanText(raw.explanation, 1000),
      priority: ['low', 'medium', 'high'].includes(raw.priority) ? raw.priority : 'medium'
    })
  }
  const warnings = Array.isArray(output.warnings)
    ? output.warnings.slice(0, 8).map(item => cleanText(item, 300)).filter(Boolean)
    : []
  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : { summary, recommendations, warnings }
  }
}
