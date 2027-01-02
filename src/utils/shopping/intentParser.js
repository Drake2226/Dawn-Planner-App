// Deterministic shopping request parser. Extracts budget, category, days /
// people / meals and product requirements from natural language. Pure module.
// Prices are NEVER invented here; only user-stated budgets and planning
// quantities are extracted.
import { parseMoney } from '../money.js'
import { normalizeUnit } from './units.js'
import { SHOPPING_CATEGORY_KEYWORDS } from './constants.js'
import { defaultGroceryRequirements } from './mealPlanner.js'

const WORD_NUMBERS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30
}

const GROCERY_LEXICON = [
  { name: 'rice', patterns: ['rice', 'bigas'], perPersonDay: 0.1, unit: 'kg' },
  { name: 'chicken', patterns: ['chicken', 'manok'], perPersonDay: 0.12, unit: 'kg' },
  { name: 'pork', patterns: ['pork', 'baboy'], perPersonDay: 0.1, unit: 'kg' },
  { name: 'beef', patterns: ['beef', 'baka'], perPersonDay: 0.1, unit: 'kg' },
  { name: 'fish', patterns: ['fish', 'isda', 'tilapia', 'bangus'], perPersonDay: 0.12, unit: 'kg' },
  { name: 'eggs', patterns: ['eggs', 'egg', 'itlog'], perPersonDay: 1.5, unit: 'pc' },
  { name: 'cooking oil', patterns: ['cooking oil', 'oil'], perPersonDay: 0.03, unit: 'l' },
  { name: 'vegetables', patterns: ['vegetables', 'veggies', 'gulay', 'kangkong', 'cabbage', 'pechay'], perPersonDay: 0.12, unit: 'kg' },
  { name: 'fruits', patterns: ['fruits', 'fruit', 'banana', 'apple', 'mango'], perPersonDay: 0.15, unit: 'kg' },
  { name: 'milk', patterns: ['milk', 'gatas'], perPersonDay: 0.2, unit: 'l' },
  { name: 'bread', patterns: ['bread', 'pandesal', 'tinapay'], perPersonDay: 2, unit: 'pc' },
  { name: 'canned sardines', patterns: ['canned sardines', 'sardines', 'canned goods', 'canned'], perPersonDay: 0.5, unit: 'can' },
  { name: 'noodles', patterns: ['noodles', 'pancit canton', 'instant noodles'], perPersonDay: 0.5, unit: 'pack' },
  { name: 'soy sauce', patterns: ['soy sauce', 'toyo'], perPersonDay: 0.015, unit: 'l' },
  { name: 'vinegar', patterns: ['vinegar', 'suka'], perPersonDay: 0.015, unit: 'l' },
  { name: 'garlic', patterns: ['garlic', 'bawang'], perPersonDay: 0.005, unit: 'kg' },
  { name: 'onion', patterns: ['onion', 'onions', 'sibuyas'], perPersonDay: 0.02, unit: 'kg' },
  { name: 'sugar', patterns: ['sugar', 'asukal'], perPersonDay: 0.02, unit: 'kg' },
  { name: 'coffee', patterns: ['coffee', 'kapeng'], perPersonDay: 0.015, unit: 'kg' },
  { name: 'tomatoes', patterns: ['tomatoes', 'tomato', 'tomatoes', 'kamatis'], perPersonDay: 0.08, unit: 'kg' }
]

function parseWordNumber(value) {
  const raw = String(value || '').trim().toLowerCase()
  if (/^\d+$/.test(raw)) return Number(raw)
  return WORD_NUMBERS[raw] ?? null
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function detectBudgetMinor(text) {
  const explicit = String(text || '').match(/(?:₱|php\s*|p\s*)([\d,]+(?:\.\d{1,2})?)/i)
  if (explicit) {
    const minor = parseMoney(explicit[1], 'PHP')
    if (Number.isFinite(minor) && minor > 0) return minor
  }
  const pesoWords = String(text || '').match(/([\d,]+(?:\.\d{1,2})?)\s*(?:pesos?|php|₱)\b/i)
  if (pesoWords) {
    const minor = parseMoney(pesoWords[1], 'PHP')
    if (Number.isFinite(minor) && minor > 0) return minor
  }
  const phrase = String(text || '').match(/\b(?:budget|have|with|under|spend|afford|only|around|about)\b[^\d₱]{0,18}(?:₱|php|p)?\s*([\d,]{1,12}(?:\.\d{1,2})?)(?!\s*(?:days?|people|persons?|pax|meals?|kg|kilos?|g|grams?|l|liters?|ml|pcs?|pieces?|times?|x\b))/i)
  if (phrase) {
    const minor = parseMoney(phrase[1], 'PHP')
    if (Number.isFinite(minor) && minor > 0) return minor
  }
  return null
}

function detectCount(text, pattern) {
  const match = String(text || '').match(pattern)
  if (!match) return null
  return parseWordNumber(match[1])
}

export function detectShoppingCategory(text) {
  const lower = String(text || '').toLowerCase()
  let best = { key: 'other', score: 0 }
  for (const [key, keywords] of Object.entries(SHOPPING_CATEGORY_KEYWORDS)) {
    let score = 0
    for (const keyword of keywords) {
      if (new RegExp(`(?:^|[^a-z])${escapeRegExp(keyword)}(?=$|[^a-z])`, 'i').test(lower)) score += keyword.length > 4 ? 2 : 1
    }
    if (score > best.score) best = { key, score }
  }
  if (best.score === 0 && /\b(groceries|grocery|meal plan|cook|food for)\b/i.test(lower)) best = { key: 'food_groceries', score: 1 }
  return best.key
}

function extractExplicitGroceryItems(text) {
  const input = String(text || '')
  const items = []
  const regex = /(\d+(?:\.\d+)?)\s*(kg|kilos?|kilograms?|g|grams?|l|liters?|litres?|ml|pcs?|pieces?|dozen|packs?|packets?|cans?|bottles?|sachets?|trays?)\s+(?:of\s+)?([a-zA-Z][a-zA-Z ]{1,28})/gi
  let match
  while ((match = regex.exec(input))) {
    const rawName = match[3].replace(/\b(today|tomorrow|for|and|with|please|budget|fresh|good)\b.*$/i, '').trim()
    if (!rawName) continue
    items.push({
      name: rawName.toLowerCase(),
      quantity: Number(match[1]),
      unit: normalizeUnit(match[2]),
      essential: true,
      source: 'explicit_quantity',
      notes: ''
    })
  }
  const colonRegex = /([a-zA-Z][a-zA-Z ]{1,28})\s*:\s*(\d+(?:\.\d+)?)\s*(kg|kilos?|g|grams?|l|liters?|ml|pcs?|pieces?|dozen|packs?|cans?|bottles?|sachets?)/gi
  while ((match = colonRegex.exec(input))) {
    const name = match[1].replace(/\b(need|buy|want|and|with|for|add)\b/gi, '').trim().toLowerCase()
    if (!name) continue
    items.push({ name, quantity: Number(match[2]), unit: normalizeUnit(match[3]), essential: true, source: 'explicit_quantity', notes: '' })
  }
  return items
}

function extractGroceryItems(text, { days, people, hasDuration }) {
  const lower = String(text || '').toLowerCase()
  const explicit = extractExplicitGroceryItems(text)
  const items = [...explicit]
  const seen = new Set(items.map(item => item.name.toLowerCase()))
  for (const entry of GROCERY_LEXICON) {
    if (seen.has(entry.name)) continue
    const mentioned = entry.patterns.some(pattern => new RegExp(`(?:^|[^a-z])${escapeRegExp(pattern)}(?=$|[^a-z])`, 'i').test(lower))
    if (!mentioned) continue
    const matchedExplicit = explicit.find(item => entry.patterns.some(pattern => item.name.includes(pattern) || pattern.includes(item.name)))
    if (matchedExplicit) continue
    const multiplier = hasDuration ? Math.max(1, days) * Math.max(1, people) : 1
    items.push({
      name: entry.name,
      quantity: Math.round(entry.perPersonDay * multiplier * 1000) / 1000,
      unit: entry.unit,
      essential: true,
      source: hasDuration ? 'estimated_from_days_people' : 'mentioned_item_default',
      notes: hasDuration ? `Quantity estimated for ${days} day(s) and ${people} person(s).` : 'Default planning quantity. Adjust before buying.'
    })
    seen.add(entry.name)
  }
  if (!items.length) {
    const defaultDays = Math.max(1, days || 3)
    const requirements = defaultGroceryRequirements({ days: defaultDays, people: Math.max(1, people) })
    for (const req of requirements) {
      items.push({ ...req, source: 'staple_template', notes: `Staple meal-plan estimate for ${defaultDays} day(s), ${Math.max(1, people)} person(s). Adjust to your needs.` })
    }
    return { items, usedStapleTemplate: true }
  }
  return { items, usedStapleTemplate: false }
}

function extractProductFragments(text) {
  let source = String(text || '').trim()
  const verbMatch = source.match(/\b(?:need|want to buy|want|looking for|look for|find|buy|purchase|get)\b\s+(.+)$/i)
  if (verbMatch) source = verbMatch[1]
  source = source
    .replace(/\b(?:with|under|within|for)\s+(?:a\s+|an\s+|my\s+|our\s+)?(?:budget|₱|php|p\s*[\d,])[\s\S]*$/i, '')
    .replace(/\bwith\s+₱[\s\S]*$/i, '')
    .replace(/\bfor\s+(?:my|our|a|an)?\s*(?:apartment|house|home|work|school|office|gym|travel|college)\b[\s\S]*$/i, '')
    .replace(/\b(?:this week|today|tomorrow)\b[\s\S]*$/i, '')
    .replace(/[.?!]+$/g, '')
  const fragments = source
    .split(/,\s*|\s+and\s+|\s*&\s*|\s*;\s*/i)
    .map(fragment => fragment
      .replace(/^(?:(?:a|an|the|some|new|affordable|cheap|budget|good|quality|pair of)\s+)+/i, '')
      .replace(/\b(?:budget|please|for me|under)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim())
    .filter(fragment => fragment.length >= 2 && fragment.length <= 60 && !/^\d+$/.test(fragment) && !/^(?:pesos?|php)$/i.test(fragment))
  return [...new Set(fragments)]
}

function extractBrands(text) {
  const brands = []
  const patterns = [
    /\bprefer(?:red)?\s+(?:brand\s*:?\s*)?([a-zA-Z0-9][a-zA-Z0-9\s-]{1,30})/gi,
    /\bbrands?\s*:?\s+([a-zA-Z0-9][a-zA-Z0-9\s-]{1,30})/gi
  ]
  for (const pattern of patterns) {
    let match
    while ((match = pattern.exec(String(text || '')))) {
      const brand = match[1].split(/\b(?:for|with|and|under|but|please)\b|[,.;]/i)[0].trim()
      if (brand) brands.push(brand)
    }
  }
  return [...new Set(brands)]
}

// Main local parser. Deterministic fallback and grounding context for AI.
export function parseShoppingRequest(input, { now = new Date() } = {}) {
  const text = String(input || '').trim()
  const lower = text.toLowerCase()
  const budgetMinor = detectBudgetMinor(text)
  const days = detectCount(lower, /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|fifteen)\s*(?:days?|araw)\b/)
  const people = detectCount(lower, /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\s*(?:people|persons?|pax|adults?|members?|servings?)\b/)
  const mealsPerDay = detectCount(lower, /\b(\d+|one|two|three|four)\s*(?:meals?|meals?\s+per\s+day|times?\s+a\s+day)\b/)
  const categorySlug = detectShoppingCategory(text)
  const budgetMode = /\b(flexible|slightly above|a little over|can go over|stretch|extra budget)\b/i.test(lower) ? 'flexible' : 'strict'
  const brands = extractBrands(text)
  const dietaryPreferences = []
  for (const pref of ['vegetarian', 'vegan', 'no meat', 'no pork', 'no seafood', 'no egg', 'no chicken']) {
    if (lower.includes(pref)) dietaryPreferences.push(pref)
  }
  const missing = []
  if (budgetMinor === null) missing.push('budget')
  const assumptions = []
  let items = []
  const mealPlan = null
  let usedStapleTemplate = false
  if (categorySlug === 'food_groceries') {
    const hasDuration = days !== null || /\b(groceries|grocery|meal plan|meals?)\b/i.test(lower)
    const resolvedDays = days || (hasDuration ? 3 : 1)
    const resolvedPeople = people || 1
    if (days === null && hasDuration) assumptions.push('Assumed 3 days of groceries.')
    if (people === null) assumptions.push('Assumed 1 person.')
    const extracted = extractGroceryItems(text, { days: resolvedDays, people: resolvedPeople, hasDuration })
    items = extracted.items
    usedStapleTemplate = extracted.usedStapleTemplate
  } else {
    const fragments = extractProductFragments(text)
    const knownItems = []
    for (const keyword of SHOPPING_CATEGORY_KEYWORDS[categorySlug] || []) {
      if (new RegExp(`(?:^|[^a-z])${escapeRegExp(keyword)}(?=$|[^a-z])`, 'i').test(lower)) knownItems.push(keyword)
    }
    const names = fragments.length ? fragments : [...new Set(knownItems)]
    items = names.map(name => ({ name, quantity: 1, unit: 'pc', essential: true, source: 'requested_item', notes: '' }))
    if (!items.length) items = [{ name: categorySlug.replace(/_/g, ' '), quantity: 1, unit: 'pc', essential: true, source: 'category_default', notes: 'Add a specific product name for better matching.' }]
  }
  if (!items.length) missing.push('items')
  const beyondBudgetWords = /\b(strict|must not exceed|do not exceed|within budget)\b/i.test(lower)
  return {
    request_text: text,
    budgetMinor,
    currency: 'PHP',
    budgetMode: beyondBudgetWords ? 'strict' : budgetMode,
    categorySlug,
    days: days ?? (categorySlug === 'food_groceries' ? 3 : null),
    people: people ?? 1,
    mealsPerDay: mealsPerDay ?? (categorySlug === 'food_groceries' ? 3 : null),
    dietaryPreferences,
    items,
    brands,
    usedStapleTemplate,
    mealPlan,
    assumptions,
    missing,
    confidence: budgetMinor !== null && items.length ? 0.85 : budgetMinor !== null || items.length ? 0.6 : 0.3,
    parsedBy: 'local',
    parsed_at: (now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()).toISOString()
  }
}

export { GROCERY_LEXICON }
