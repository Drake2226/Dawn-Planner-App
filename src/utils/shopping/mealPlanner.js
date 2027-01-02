// Deterministic meal template planner for Food & Groceries. Pure module.
// Quantities are planning estimates (not prices) and clearly labeled as such.
// Nutrition is never fabricated; it is only shown when a matched catalog
// product provides reliable Open Food Facts data.

const TEMPLATES = [
  {
    id: 'garlic_fried_rice_egg',
    name: 'Garlic fried rice with egg',
    mealTypes: ['breakfast'],
    tags: ['vegetarian'],
    ingredients: [
      { name: 'rice', quantity: 0.08, unit: 'kg' },
      { name: 'eggs', quantity: 1, unit: 'pc' },
      { name: 'cooking oil', quantity: 0.01, unit: 'l' },
      { name: 'garlic', quantity: 0.004, unit: 'kg' }
    ],
    instructions: [
      'Cook leftover or freshly steamed rice and set aside.',
      'Sauté minced garlic in a little oil until golden, then add rice and stir-fry.',
      'Fry or scramble the egg and serve on top.'
    ],
    substitutions: [{ for: 'eggs', options: ['tofu', 'extra vegetables'] }]
  },
  {
    id: 'chicken_adobo_rice',
    name: 'Chicken adobo with rice',
    mealTypes: ['lunch', 'dinner'],
    tags: ['meat'],
    ingredients: [
      { name: 'chicken', quantity: 0.12, unit: 'kg' },
      { name: 'soy sauce', quantity: 0.015, unit: 'l' },
      { name: 'vinegar', quantity: 0.01, unit: 'l' },
      { name: 'garlic', quantity: 0.005, unit: 'kg' },
      { name: 'rice', quantity: 0.1, unit: 'kg' },
      { name: 'cooking oil', quantity: 0.005, unit: 'l' }
    ],
    instructions: [
      'Marinate chicken in soy sauce, vinegar and crushed garlic.',
      'Simmer until the chicken is tender and the sauce reduces.',
      'Serve with steamed rice.'
    ],
    substitutions: [{ for: 'chicken', options: ['pork', 'tofu', 'chickpeas'] }]
  },
  {
    id: 'sauteed_vegetables_rice',
    name: 'Sautéed vegetables with rice',
    mealTypes: ['lunch', 'dinner'],
    tags: ['vegetarian', 'vegan'],
    ingredients: [
      { name: 'vegetables', quantity: 0.12, unit: 'kg' },
      { name: 'cooking oil', quantity: 0.01, unit: 'l' },
      { name: 'garlic', quantity: 0.003, unit: 'kg' },
      { name: 'rice', quantity: 0.1, unit: 'kg' }
    ],
    instructions: [
      'Wash and cut seasonal vegetables into bite-sized pieces.',
      'Sauté garlic in oil, add vegetables and cook until tender-crisp.',
      'Season lightly and serve with rice.'
    ],
    substitutions: [{ for: 'vegetables', options: ['cabbage', 'kangkong', 'carrots', 'pechay'] }]
  },
  {
    id: 'sardines_rice',
    name: 'Canned sardines with rice',
    mealTypes: ['lunch', 'dinner'],
    tags: ['seafood', 'quick'],
    ingredients: [
      { name: 'canned sardines', quantity: 1, unit: 'can' },
      { name: 'rice', quantity: 0.1, unit: 'kg' },
      { name: 'cooking oil', quantity: 0.005, unit: 'l' },
      { name: 'onion', quantity: 0.02, unit: 'kg' }
    ],
    instructions: [
      'Sauté sliced onion in oil until soft.',
      'Add canned sardines and simmer briefly.',
      'Serve with hot steamed rice.'
    ],
    substitutions: [{ for: 'canned sardines', options: ['canned mackerel', 'tuna', 'canned beans'] }]
  },
  {
    id: 'chicken_vegetable_soup',
    name: 'Chicken and vegetable soup with rice',
    mealTypes: ['lunch', 'dinner'],
    tags: ['meat'],
    ingredients: [
      { name: 'chicken', quantity: 0.1, unit: 'kg' },
      { name: 'vegetables', quantity: 0.08, unit: 'kg' },
      { name: 'rice', quantity: 0.08, unit: 'kg' },
      { name: 'onion', quantity: 0.02, unit: 'kg' }
    ],
    instructions: [
      'Simmer chicken with onion in water until cooked.',
      'Add vegetables and cook until tender.',
      'Serve with rice.'
    ],
    substitutions: [{ for: 'chicken', options: ['fish', 'tofu', 'mushrooms'] }]
  },
  {
    id: 'bread_egg_breakfast',
    name: 'Bread with egg',
    mealTypes: ['breakfast'],
    tags: ['vegetarian', 'quick'],
    ingredients: [
      { name: 'bread', quantity: 2, unit: 'pc' },
      { name: 'eggs', quantity: 1, unit: 'pc' },
      { name: 'cooking oil', quantity: 0.005, unit: 'l' }
    ],
    instructions: ['Toast or warm the bread.', 'Cook the egg to preference and serve together.'],
    substitutions: [{ for: 'eggs', options: ['peanut butter', 'cheese'] }]
  }
]

export function normalizeMealPreferences(preferences = []) {
  if (Array.isArray(preferences)) return preferences.map(item => String(item).toLowerCase())
  return String(preferences || '').split(/[,;]+/).map(item => item.trim().toLowerCase()).filter(Boolean)
}

function templateAllowed(template, prefs) {
  const tags = template.tags || []
  const names = template.ingredients.map(item => item.name)
  if ((prefs.includes('vegetarian') || prefs.includes('vegan') || prefs.includes('no meat')) && (tags.includes('meat') || tags.includes('seafood'))) return false
  if (prefs.includes('vegan') && (names.includes('eggs') || template.id === 'bread_egg_breakfast')) return false
  if ((prefs.includes('no seafood') || prefs.includes('seafood allergy')) && tags.includes('seafood')) return false
  if ((prefs.includes('no egg') || prefs.includes('egg allergy')) && names.includes('eggs')) return false
  if ((prefs.includes('no chicken') || prefs.includes('poultry allergy')) && names.includes('chicken')) return false
  if ((prefs.includes('no pork')) && names.includes('pork')) return false
  return true
}

function roundQuantity(value) {
  if (value >= 1 && (value >= 10 || Number.isInteger(value))) return Math.round(value * 100) / 100
  return Math.round(value * 1000) / 1000
}

function aggregateRequirements(meals) {
  const map = new Map()
  for (const meal of meals) {
    for (const ingredient of meal.ingredients) {
      const key = `${ingredient.name.toLowerCase()}|${ingredient.unit}`
      const existing = map.get(key)
      if (existing) existing.quantity += ingredient.quantity
      else {
        map.set(key, {
          name: ingredient.name,
          quantity: ingredient.quantity,
          unit: ingredient.unit,
          essential: true,
          source: 'meal_plan'
        })
      }
    }
  }
  return [...map.values()].map(item => ({ ...item, quantity: roundQuantity(item.quantity) }))
}

// Generates a meal plan and aggregated grocery requirements for a number of
// days, people and meals per day. Deterministic and offline-friendly.
export function buildMealPlan({ days = 3, people = 1, mealsPerDay = 3, dietaryPreferences = [] } = {}) {
  const safeDays = Math.max(1, Math.min(14, Math.round(Number(days) || 3)))
  const safePeople = Math.max(1, Math.min(20, Math.round(Number(people) || 1)))
  const safeMeals = Math.max(1, Math.min(4, Math.round(Number(mealsPerDay) || 3)))
  const prefs = normalizeMealPreferences(dietaryPreferences)
  const allowed = TEMPLATES.filter(template => templateAllowed(template, prefs))
  const pool = allowed.length ? allowed : TEMPLATES.filter(template => template.id === 'sauteed_vegetables_rice')
  const breakfasts = pool.filter(template => template.mealTypes.includes('breakfast'))
  const mains = pool.filter(template => template.mealTypes.includes('lunch') || template.mealTypes.includes('dinner'))
  const mainPool = mains.length ? mains : pool
  const breakfastPool = breakfasts.length ? breakfasts : mainPool

  const mealTypes = safeMeals >= 3
    ? ['breakfast', ...Array.from({ length: safeMeals - 2 }, () => 'lunch'), 'dinner']
    : safeMeals === 2 ? ['lunch', 'dinner'] : ['lunch']

  const meals = []
  let mainIndex = 0
  let breakfastIndex = 0
  for (let day = 1; day <= safeDays; day += 1) {
    for (const mealType of mealTypes) {
      const template = mealType === 'breakfast'
        ? breakfastPool[breakfastIndex++ % breakfastPool.length]
        : mainPool[mainIndex++ % mainPool.length]
      meals.push({
        day,
        meal_type: mealType,
        name: template.name,
        servings: safePeople,
        ingredients: template.ingredients.map(item => ({
          name: item.name,
          quantity: roundQuantity(item.quantity * safePeople),
          unit: item.unit
        })),
        instructions: [...template.instructions],
        substitutions: template.substitutions || []
      })
    }
  }
  const groceryRequirements = aggregateRequirements(meals)
  return {
    days: safeDays,
    people: safePeople,
    mealsPerDay: safeMeals,
    dietaryPreferences: prefs,
    meals,
    groceryRequirements,
    note: 'Ingredient quantities are planning estimates for the selected days and people, not store packages. Actual prices and available package sizes come from retrieved store product data.',
    nutrition_note: 'Nutrition information is only shown when a matched product has reliable nutrition data (for example from Open Food Facts). It is never estimated here.',
    substitutionsNote: 'If a required ingredient has no available price, the shopping plan lists suitable substitutions instead of inventing a price.'
  }
}

export function defaultGroceryRequirements({ days = 3, people = 1 } = {}) {
  return buildMealPlan({ days, people, mealsPerDay: 3 }).groceryRequirements
}
