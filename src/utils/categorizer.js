// Keyword-based category suggestions for transaction notes.
// Suggestions are advisory only — the user always confirms the category.

import { EXPENSE_CATEGORIES } from './budgetCategories.js'

const KEYWORDS = {
  Bills: [
    'electric bill', 'electricity', 'meralco', 'water bill', 'maynilad', 'manila water', 'nawasa',
    'internet', 'wifi', 'fiber', 'pldt', 'converge', 'globe', 'smart', 'sun cellular', 'mobile bill',
    'phone bill', 'load', 'rent', 'apartment', 'condo', 'housing', 'bill', 'utility', 'utilities',
    'association dues', 'hoa', 'netflix', 'spotify', 'youtube premium', 'disney', 'subscription',
    'insurance premium', 'lpg', 'gasul', 'cable', 'postpaid'
  ],
  Education: [
    'tuition', 'school fee', 'school fees', 'enrollment', 'enrolment', 'matriculation', 'semester',
    'books', 'textbook', 'notebook', 'school supplies', 'supplies', 'uniform', 'school uniform',
    'ched', 'tesda', 'training', 'certification', 'review', 'exam fee', 'student fee', 'school'
  ],
  Food: [
    'grocery', 'groceries', 'supermarket', 'palengke', 'wet market', 'market', 'puregold', 'sm market',
    'robinsons', 'savemore', 'landers', 's&r', 'restaurant', 'resto', 'cafe', 'coffee', 'starbucks',
    'jollibee', 'mcdonald', 'chowking', 'food', 'lunch', 'dinner', 'breakfast', 'snack', 'merienda',
    'grabfood', 'foodpanda', 'delivery', 'rice', 'bigas', 'milk', 'bread', 'pandesal', 'viand', 'eat'
  ],
  Fun: [
    'movie', 'cinema', 'game', 'gaming', 'steam', 'playstation', 'xbox', 'nintendo', 'concert',
    'ticket', 'event', 'party', 'birthday', 'vacation', 'travel', 'trip', 'hobby', 'bar', 'beer',
    'karaoke', 'bowling', 'billiards', 'amusement', 'theme park', 'museum', 'sports', 'gym'
  ],
  Health: [
    'medicine', 'gamot', 'pharmacy', 'drugstore', 'mercury drug', 'watsons', 'rose pharmacy',
    'doctor', 'consultation', 'checkup', 'check up', 'hospital', 'clinic', 'laboratory', 'lab test',
    'dental', 'dentist', 'vitamins', 'medical', 'philhealth', 'therapy', 'eyeglasses', 'vaccine',
    'maintenance', 'prescription'
  ],
  Shopping: [
    'clothes', 'clothing', 'shirt', 'pants', 'shoes', 'sneakers', 'sandals', 'bag', 'accessory',
    'accessories', 'electronics', 'laptop', 'computer', 'appliance', 'furniture', 'personal care',
    'shampoo', 'soap', 'toothpaste', 'household', 'lazada', 'shopee', 'mall', 'department store',
    'tiktok shop', 'online shopping', 'gadget', 'charger', 'headphones'
  ],
  Transport: [
    'fuel', 'gasoline', 'diesel', 'gas', 'petron', 'shell', 'seaoil', 'caltex', 'phoenix',
    'jeep', 'jeepney', 'bus', 'tricycle', 'taxi', 'grab', 'angkas', 'joyride', 'move it', 'ferry',
    'fare', 'parking', 'toll', 'rfid', 'autosweep', 'easytrip', 'change oil', 'tire', 'maintenance',
    'car wash', 'mrt', 'lrt', 'pnr', 'commute', 'transport', 'ride'
  ]
}

const KEYWORD_ENTRIES = EXPENSE_CATEGORIES
  .filter(category => Array.isArray(KEYWORDS[category]))
  .flatMap(category => KEYWORDS[category].map(keyword => ({ category, keyword })))
  .sort((a, b) => b.keyword.length - a.keyword.length)

function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function includesKeyword(text, keyword) {
  if (!text || !keyword) return false
  if (keyword.includes(' ')) return text.includes(keyword)
  return new RegExp(`(^|\\s)${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(text)
}

function round2(value) {
  return Math.round(value * 100) / 100
}

// Suggests one of the eight Dawn Planner expense categories from a note or merchant text.
export function suggestCategory(note, { categories = EXPENSE_CATEGORIES } = {}) {
  const text = normalize(note)
  const allowed = new Set(categories)
  if (!text) {
    return { category: 'Other', confidence: 0, needsConfirmation: true, matches: [], alternatives: [] }
  }

  const scores = new Map()
  const matchesByCategory = new Map()
  for (const entry of KEYWORD_ENTRIES) {
    if (!allowed.has(entry.category)) continue
    if (!includesKeyword(text, entry.keyword)) continue
    const weight = entry.keyword.length + (entry.keyword.includes(' ') ? 3 : 0)
    scores.set(entry.category, (scores.get(entry.category) || 0) + weight)
    if (!matchesByCategory.has(entry.category)) matchesByCategory.set(entry.category, [])
    matchesByCategory.get(entry.category).push(entry.keyword)
  }

  if (!scores.size) {
    return {
      category: allowed.has('Other') ? 'Other' : [...allowed][0],
      confidence: 0.15,
      needsConfirmation: true,
      matches: [],
      alternatives: []
    }
  }

  const ranked = [...scores.entries()]
    .map(([category, score]) => ({
      category,
      score,
      matches: matchesByCategory.get(category) || []
    }))
    .sort((a, b) => b.score - a.score || a.category.localeCompare(b.category))

  const top = ranked[0]
  const runnerUp = ranked[1]
  const matchCount = top.matches.length
  let confidence = 0.4 + Math.min(0.25, matchCount * 0.1)
  if (top.matches.some(keyword => keyword.length >= 8)) confidence += 0.15
  if (!runnerUp) confidence += 0.1
  if (runnerUp && runnerUp.score >= top.score * 0.8) confidence -= 0.2
  confidence = Math.max(0.2, Math.min(0.95, round2(confidence)))

  return {
    category: top.category,
    confidence,
    needsConfirmation: confidence <= 0.6,
    matches: top.matches,
    alternatives: ranked.slice(1, 3).map(item => ({ category: item.category, score: item.score }))
  }
}
