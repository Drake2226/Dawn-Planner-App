import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeUnit, convertQuantity, packagesNeeded, unitPriceMinor, displayUnit, formatQuantity
} from '../../src/utils/shopping/units.js'
import {
  compareProducts, searchMatchScore, normalizeIdentifier, comparableOffers
} from '../../src/utils/shopping/productMatching.js'
import {
  classifyStoreName, buildOverpassQuery, normalizeOsmElement, normalizeOverpassResponse, haversineKm,
  normalizeOsrmDistanceMeters
} from '../../src/utils/shopping/storeClassification.js'
import {
  evaluatePriceStatus, isVerifiedPriceStatus, isSelectablePriceStatus, isEstimatedPriceStatus, priceStatusLabel
} from '../../src/utils/shopping/priceFreshness.js'
import { parseShoppingRequest, detectShoppingCategory } from '../../src/utils/shopping/intentParser.js'
import { buildMealPlan } from '../../src/utils/shopping/mealPlanner.js'
import {
  validateMealPlanOutput, validateShoppingAdviceOutput, validateShoppingRequirementsOutput
} from '../../src/utils/shopping/shoppingPlanValidation.js'
import { optimizeBasket } from '../../src/utils/shopping/budgetOptimizer.js'

// ---------- Units ----------

test('unit normalization, conversion and package counting are conservative and decimal-safe', () => {
  assert.equal(normalizeUnit('Kilos'), 'kg')
  assert.equal(normalizeUnit('Liters'), 'l')
  assert.equal(normalizeUnit('pcs'), 'pc')
  assert.equal(convertQuantity(1, 'kg', 'g'), 1000)
  assert.equal(convertQuantity(500, 'ml', 'l'), 0.5)
  assert.equal(convertQuantity(1, 'kg', 'l'), null)
  assert.equal(convertQuantity(1, 'can', 'pc'), null)
  assert.equal(packagesNeeded(3, 'kg', 5, 'kg'), 1)
  assert.equal(packagesNeeded(6, 'kg', 5, 'kg'), 2)
  assert.equal(packagesNeeded(1, 'kg', 500, 'g'), 2)
  assert.equal(packagesNeeded(1, 'l', 500, 'ml'), 2)
  assert.equal(packagesNeeded(1, 'kg', 1, 'l'), null)
  assert.deepEqual(unitPriceMinor(25000, 5, 'kg'), { unitPriceMinor: 5000, normalizedUnit: 'kg' })
  assert.deepEqual(unitPriceMinor(6000, 1, 'kg'), { unitPriceMinor: 6000, normalizedUnit: 'kg' })
  assert.deepEqual(unitPriceMinor(12000, 12, 'pc'), { unitPriceMinor: 1000, normalizedUnit: 'pc' })
  assert.deepEqual(unitPriceMinor(36000, 1, 'dozen'), { unitPriceMinor: 3000, normalizedUnit: 'pc' })
  assert.deepEqual(unitPriceMinor(9000, 1, 'can'), { unitPriceMinor: 9000, normalizedUnit: 'can' })
  assert.equal(displayUnit('g'), 'kg')
  assert.equal(displayUnit('ml'), 'L')
  assert.equal(displayUnit('pc'), 'pc')
  assert.equal(formatQuantity(1.5, 'kg'), '1.5 kg')
})

// ---------- Product matching ----------

test('product matching never treats different package sizes or brands as identical products', () => {
  const rice5kg = { brand: 'Brand A', product_name: 'Rice', package_quantity: 5, unit: 'kg', barcode: '' }
  const rice1kg = { brand: 'Brand A', product_name: 'Rice', package_quantity: 1, unit: 'kg', barcode: '' }
  const rice5kgGrams = { brand: 'Brand A', product_name: 'Rice', package_quantity: 5000, unit: 'g', barcode: '' }
  const otherBrandRice = { brand: 'Brand B', product_name: 'Rice', package_quantity: 5, unit: 'kg', barcode: '' }
  const sameBarcode = { brand: 'Different display name', product_name: 'Rice premium', package_quantity: 1, unit: 'kg', barcode: '4801234567890' }

  const diffSize = compareProducts(rice5kg, rice1kg)
  assert.equal(diffSize.comparable, false)
  assert.ok(diffSize.reasons.includes('Different package sizes'))
  assert.equal(compareProducts(rice5kg, rice5kgGrams).comparable, true)
  assert.equal(compareProducts(rice5kg, otherBrandRice).comparable, false)
  assert.equal(compareProducts({ ...rice5kg, barcode: '4801234567890' }, { ...sameBarcode }).score, 1)
  assert.equal(compareProducts({ ...rice5kg, barcode: '4801' }, { ...rice5kg, barcode: '4802' }).comparable, false)
  assert.equal(comparableOffers({ variant_id: 1 }, { variant_id: 2 }).comparable, false)
  assert.equal(comparableOffers({ variant_id: 1 }, { variant_id: 1 }).comparable, true)
  assert.equal(normalizeIdentifier('4801-2345'), '48012345')
})

test('search ranking matches barcode, exact names and keywords', () => {
  assert.equal(searchMatchScore('4801234567890', { barcode: '4801234567890', product_name: 'Rice' }).score, 1)
  assert.equal(searchMatchScore('Rice 5 kg', { product_name: 'Rice', variant_label: '5 kg', brand: 'A' }).match, true)
  assert.equal(searchMatchScore('wireless mouse', { product_name: 'Wireless Optical Mouse', brand: 'Logitech' }).match, true)
  assert.equal(searchMatchScore('shampoo', { product_name: 'Rice 5kg', brand: 'A' }).match, false)
})

// ---------- Store classification & Overpass/OSRM ----------

test('store classification supports the four required categories and keeps unverified SM formats separate', () => {
  assert.equal(classifyStoreName('Puregold Price Club - Makati').categoryKey, 'puregold')
  assert.equal(classifyStoreName('Robinsons Supermarket Town Center').categoryKey, 'robinsons_supermarket')
  assert.equal(classifyStoreName('SM Supermarket North EDSA').categoryKey, 'sm_supermarket')
  assert.equal(classifyStoreName('SM Supermarket Savemore').categoryKey, 'sm_supermarket')
  assert.equal(classifyStoreName('SM Savemore Market').categoryKey, 'other_grocery')
  assert.equal(classifyStoreName('SM Hypermarket').categoryKey, 'other_grocery')
  assert.equal(classifyStoreName('Robinsons Easymart').categoryKey, 'other_grocery')
  assert.equal(classifyStoreName('Aling Nena Grocery').categoryKey, 'other_grocery')
})

test('Overpass query and normalization produce traceable branch data without inventing fields', () => {
  const query = buildOverpassQuery({ latitude: 14.6091, longitude: 120.9822, radiusMeters: 10000 })
  assert.match(query, /around:10000,14\.6091,120\.9822/)
  assert.match(query, /supermarket\|grocery\|convenience/)
  assert.match(query, /Puregold\|Robinsons Supermarket\|SM Supermarket/)
  assert.throws(() => buildOverpassQuery({ latitude: 'bad', longitude: 120 }))

  const element = {
    type: 'way', id: 12345, center: { lat: 14.61, lon: 120.99 },
    tags: { shop: 'supermarket', name: 'Puregold Junior - Makati', 'addr:street': 'Ayala Ave', 'addr:city': 'Makati', opening_hours: 'Mo-Su 08:00-22:00', phone: '123' }
  }
  const branch = normalizeOsmElement(element)
  assert.equal(branch.category_key, 'puregold')
  assert.equal(branch.name, 'Puregold Junior - Makati')
  assert.equal(branch.address, 'Ayala Ave, Makati')
  assert.equal(branch.opening_hours, 'Mo-Su 08:00-22:00')
  assert.equal(branch.opening_hours_source, 'OpenStreetMap opening_hours tag')
  assert.equal(branch.source, 'openstreetmap')
  assert.equal(branch.external_id, 'osm:way/12345')
  assert.equal(branch.latitude, 14.61)
  assert.equal(branch.price_sync_status, undefined) // never set by discovery; price sync is separate
  assert.equal(branch.metadata.classification_verified, true)

  const missingHours = normalizeOsmElement({ type: 'node', id: 2, lat: 14.6, lon: 121, tags: { shop: 'grocery', name: 'Corner Store' } })
  assert.equal(missingHours.opening_hours, '')
  assert.equal(missingHours.opening_hours_source, '')
  assert.equal(missingHours.address, '')
  assert.equal(missingHours.phone, '')
  assert.equal(normalizeOsmElement({ type: 'node', id: 3, lat: 14.6, lon: 121, tags: { shop: 'clothes', name: 'Clothing' } }), null)
  assert.equal(normalizeOsmElement({ type: 'node', id: 4, tags: { shop: 'grocery', name: 'No coords' } }), null)

  const parsed = normalizeOverpassResponse({ elements: [element, { ...element }, { type: 'node', id: 9, lat: 14.6, lon: 121, tags: { shop: 'grocery', name: 'Other' } }] })
  assert.equal(parsed.length, 2)
  assert.ok(haversineKm({ latitude: 14.6, longitude: 121 }, { latitude: 14.7, longitude: 121 }) > 10)
  assert.deepEqual(normalizeOsrmDistanceMeters({ routes: [{ distance: 4200, duration: 600 }] }), { distanceKm: 4.2, durationMinutes: 10 })
  assert.equal(normalizeOsrmDistanceMeters({}), null)
})

// ---------- Price freshness ----------

test('price freshness downgrades old statuses and never upgrades unverified or reference data', () => {
  const now = new Date('2026-01-20T12:00:00Z')
  const obs = (verification_status, date) => ({ verification_status, observation_timestamp: date })
  assert.equal(evaluatePriceStatus(obs('live', '2026-01-19T12:00:00Z'), now), 'live')
  assert.equal(evaluatePriceStatus(obs('live', '2026-01-10T12:00:00Z'), now), 'recently_verified')
  assert.equal(evaluatePriceStatus(obs('live', '2025-11-01T12:00:00Z'), now), 'historical')
  assert.equal(evaluatePriceStatus(obs('live', '2024-01-01T12:00:00Z'), now), 'expired')
  assert.equal(evaluatePriceStatus(obs('community_verified', '2026-01-19T12:00:00Z'), now), 'community_verified')
  assert.equal(evaluatePriceStatus(obs('community_verified', '2025-08-01T12:00:00Z'), now), 'historical')
  assert.equal(evaluatePriceStatus(obs('unverified', '2026-01-19T12:00:00Z'), now), 'unverified')
  assert.equal(evaluatePriceStatus(obs('unverified', '2025-01-01T12:00:00Z'), now), 'expired')
  assert.equal(evaluatePriceStatus(obs('reference_estimate', '2026-01-19T12:00:00Z'), now), 'reference_estimate')
  assert.equal(evaluatePriceStatus(obs('expired', '2026-01-19T12:00:00Z'), now), 'expired')
  assert.equal(evaluatePriceStatus(obs('unavailable', '2026-01-19T12:00:00Z'), now), 'unavailable')
  assert.equal(isVerifiedPriceStatus('live'), true)
  assert.equal(isVerifiedPriceStatus('community_verified'), true)
  assert.equal(isVerifiedPriceStatus('unverified'), false)
  assert.equal(isVerifiedPriceStatus('reference_estimate'), false)
  assert.equal(isSelectablePriceStatus('expired'), false)
  assert.equal(isSelectablePriceStatus('unavailable'), false)
  assert.equal(isSelectablePriceStatus('historical'), true)
  assert.equal(isEstimatedPriceStatus('historical'), true)
  assert.equal(isEstimatedPriceStatus('live'), false)
  assert.equal(priceStatusLabel('reference_estimate'), 'Reference estimate')
})

// ---------- Intent parser ----------

test('shopping request parser extracts budgets, categories, durations and items for example requests', () => {
  const groceries = parseShoppingRequest('I have ₱1,500. Help me buy groceries for three days.')
  assert.equal(groceries.budgetMinor, 150000)
  assert.equal(groceries.categorySlug, 'food_groceries')
  assert.equal(groceries.days, 3)
  assert.equal(groceries.people, 1)
  assert.equal(groceries.budgetMode, 'strict')
  assert.ok(groceries.items.length > 3)
  assert.ok(groceries.items.every(item => item.name && item.quantity > 0 && item.unit))
  assert.equal(groceries.usedStapleTemplate, true)
  assert.equal(groceries.missing.includes('budget'), false)

  const gadgets = parseShoppingRequest('I have ₱5,000 and need a new keyboard, mouse and headphones.')
  assert.equal(gadgets.budgetMinor, 500000)
  assert.equal(gadgets.categorySlug, 'electronics_gadgets')
  assert.deepEqual(gadgets.items.map(item => item.name), ['keyboard', 'mouse', 'headphones'])
  assert.ok(gadgets.items.every(item => item.quantity === 1 && item.unit === 'pc'))

  const clothes = parseShoppingRequest('I need affordable clothes for work with a ₱3,000 budget.')
  assert.equal(clothes.budgetMinor, 300000)
  assert.equal(clothes.categorySlug, 'clothing_fashion')
  assert.deepEqual(clothes.items.map(item => item.name), ['clothes'])

  const cleaning = parseShoppingRequest('I want to buy cleaning supplies for my apartment with ₱1,000')
  assert.equal(cleaning.budgetMinor, 100000)
  assert.equal(cleaning.categorySlug, 'household_home')
  assert.deepEqual(cleaning.items.map(item => item.name), ['cleaning supplies'])

  const mouse = parseShoppingRequest('Find an affordable wireless mouse under ₱500.')
  assert.equal(mouse.budgetMinor, 50000)
  assert.equal(mouse.categorySlug, 'electronics_gadgets')
  assert.deepEqual(mouse.items.map(item => item.name), ['wireless mouse'])

  assert.equal(detectShoppingCategory('I need shampoo and toothpaste'), 'personal_care')
  assert.equal(detectShoppingCategory('notebook and pens for school'), 'school_office')
  assert.equal(detectShoppingCategory('vitamins and first aid'), 'health_wellness')
})

test('shopping request parser respects explicit quantities, brands, flexible mode and missing budget', () => {
  const explicit = parseShoppingRequest('Buy 5 kg rice, 1 liter cooking oil and 12 pieces eggs. Budget flexible up to ₱1,200. Prefer brand: Bounty Fresh')
  assert.equal(explicit.budgetMinor, 120000)
  assert.equal(explicit.budgetMode, 'flexible')
  assert.deepEqual(explicit.items.map(item => `${item.quantity}${item.unit} ${item.name}`), ['5kg rice', '1l cooking oil', '12pc eggs'])
  assert.ok(explicit.brands.length >= 1)

  const noBudget = parseShoppingRequest('I need milk and bread')
  assert.equal(noBudget.budgetMinor, null)
  assert.ok(noBudget.missing.includes('budget'))
  assert.equal(noBudget.categorySlug, 'food_groceries')
  assert.ok(noBudget.items.some(item => item.name === 'milk'))
  assert.ok(noBudget.items.some(item => item.name === 'bread'))
  assert.ok(noBudget.assumptions.some(note => /Assumed 1 person/.test(note)))
})

// ---------- Meal planner & validators ----------

test('meal planner generates deterministic meals, aggregated requirements and respects dietary preferences', () => {
  const plan = buildMealPlan({ days: 2, people: 2, mealsPerDay: 3 })
  assert.equal(plan.days, 2)
  assert.equal(plan.people, 2)
  assert.equal(plan.meals.length, 6)
  assert.ok(plan.groceryRequirements.some(item => item.name === 'rice'))
  assert.ok(plan.groceryRequirements.every(item => item.quantity > 0))
  assert.match(plan.nutrition_note, /never estimated here/i)
  assert.ok(plan.meals.every(meal => meal.instructions.length && meal.ingredients.length && meal.servings === 2))

  const vegan = buildMealPlan({ days: 2, people: 1, mealsPerDay: 3, dietaryPreferences: ['vegan'] })
  assert.equal(vegan.meals.some(meal => meal.name.includes('Chicken') || meal.name.includes('sardines') || meal.ingredients.some(i => i.name === 'eggs')), false)
  const noSeafood = buildMealPlan({ days: 2, people: 1, mealsPerDay: 3, dietaryPreferences: ['no seafood'] })
  assert.equal(noSeafood.meals.some(meal => meal.ingredients.some(i => i.name === 'canned sardines')), false)
})

test('shopping AI validators ignore prices/totals, normalize fields and reject empty records', () => {
  const req = validateShoppingRequirementsOutput({
    summary: 'Budget groceries',
    requirements: [
      { name: 'Rice', quantity: 5, unit: 'kilos', essential: true, price: 999, total: 1 },
      { name: 'Eggs', qty: 12, unit: 'pcs' },
      { name: '', quantity: 2 }
    ],
    warnings: ['Check local prices'],
    price: 12345,
    total: 9999
  })
  assert.equal(req.ok, true)
  assert.equal(req.value.requirements.length, 2)
  assert.equal(req.value.requirements[0].unit, 'kg')
  assert.equal(req.value.requirements[1].unit, 'pc')
  assert.equal('price' in req.value.requirements[0], false)
  assert.equal(req.value.price, undefined)
  assert.equal(validateShoppingRequirementsOutput({ summary: 'nothing', requirements: [] }).ok, false)
  assert.equal(validateShoppingRequirementsOutput(null).ok, false)

  const meal = validateMealPlanOutput({
    summary: 'Plan',
    meals: [{ day: '1', meal_type: 'Dinner', name: 'Rice bowl', servings: 2, ingredients: [{ name: 'Rice', quantity: 1, unit: 'kgs' }], instructions: ['Cook'], substitutes: [] }],
    grocery_requirements: [{ name: 'Rice', quantity: 1, unit: 'kgs', price: 999 }],
    price: 123,
    total: 500
  }, { days: 2, people: 2 })
  assert.equal(meal.ok, true)
  assert.equal(meal.value.meals.length, 1)
  assert.equal(meal.value.meals[0].ingredients[0].unit, 'kg')
  assert.equal(meal.value.groceryRequirements.length, 1)
  assert.equal('price' in meal.value.groceryRequirements[0], false)
  assert.equal(meal.value.meals[0].nutrition, null)
  assert.equal(validateMealPlanOutput({}).ok, false)

  const advice = validateShoppingAdviceOutput({ summary: 'Single-store saves trips.', recommendations: [{ title: 'Buy at one store', explanation: 'x', priority: 'high' }, 'Compare unit prices'], warnings: ['One price unverified'] })
  assert.equal(advice.ok, true)
  assert.equal(advice.value.recommendations.length, 2)
  assert.equal(validateShoppingAdviceOutput({}).ok, false)
})

// ---------- Optimizer ----------

const NOW = new Date('2026-01-20T12:00:00Z')
const freshDate = '2026-01-20T09:00:00Z'

function offer(overrides = {}) {
  return {
    requirement_index: 0,
    variant_id: 1,
    product_id: 10,
    product_name: 'Rice 5 kg',
    brand: 'Brand A',
    package_quantity: 5,
    unit: 'kg',
    price_minor: 25000,
    price_status: 'live',
    observation_timestamp: freshDate,
    source_key: 'manual',
    branch_id: 11,
    store_id: 1,
    store_name: 'Puregold',
    branch_name: 'Puregold A',
    distance_km: 2,
    availability_status: 'in_stock',
    observation_id: 100,
    ...overrides
  }
}

test('optimizer computes package totals, unit prices and single-store cheapest complete basket in integer minor units', () => {
  const requirements = [
    { name: 'Rice', quantity: 5, unit: 'kg', essential: true },
    { name: 'Eggs', quantity: 12, unit: 'pc', essential: true }
  ]
  const offers = [
    offer({ requirement_index: 0, variant_id: 1, package_quantity: 5, unit: 'kg', price_minor: 25000, branch_id: 11, branch_name: 'Puregold A' }),
    offer({ requirement_index: 0, variant_id: 2, package_quantity: 1, unit: 'kg', price_minor: 6000, branch_id: 22, branch_name: 'SM A', store_name: 'SM Supermarket' }),
    offer({ requirement_index: 1, variant_id: 3, product_name: 'Eggs 12pc', package_quantity: 12, unit: 'pc', price_minor: 9000, branch_id: 11, branch_name: 'Puregold A' }),
    offer({ requirement_index: 1, variant_id: 4, product_name: 'Eggs 12pc', package_quantity: 12, unit: 'pc', price_minor: 8500, branch_id: 22, branch_name: 'SM A', store_name: 'SM Supermarket' })
  ]
  const result = optimizeBasket({ requirements, offers, budgetMinor: 40000, budgetMode: 'strict', transportEstimateMinor: 0, now: NOW })
  assert.equal(result.budgetStatus, 'within_budget')
  assert.equal(result.confirmable, true)
  assert.equal(result.strategies.single_store.totalMinor, 34000)
  // Cheapest individual: rice 25000 at Puregold + eggs 8500 at SM = 33500 across 2 stores.
  assert.equal(result.strategies.cheapest_individual.subtotalMinor, 33500)
  assert.equal(result.strategies.cheapest_individual.storeCount, 2)
  assert.equal(result.strategies.multi_store.worthwhile, true)
  assert.equal(result.strategies.multi_store.totalMinor, 33500)
  assert.equal(result.recommendedStrategy, 'multi_store')
  assert.equal(result.recommended.totalMinor, 33500)
  assert.equal(result.recommended.subtotalMinor, 33500)
  assert.equal(result.recommended.items.length, 2)
  assert.equal(result.recommended.isFullyVerified, true)
})

test('optimizer respects strict budgets and flexible approval rules', () => {
  const requirements = [{ name: 'Rice', quantity: 5, unit: 'kg', essential: true }]
  const offers = [offer({ price_minor: 25000, branch_id: 11 })]
  const strict = optimizeBasket({ requirements, offers, budgetMinor: 20000, budgetMode: 'strict', transportEstimateMinor: 0, now: NOW })
  assert.equal(strict.budgetStatus, 'over_budget')
  assert.equal(strict.confirmable, false)
  assert.equal(strict.requiresApproval, false)
  assert.equal(strict.recommended.overageMinor, 5000)
  assert.equal(strict.recommended.withinBudget, false)

  const flexible = optimizeBasket({ requirements, offers, budgetMinor: 20000, budgetMode: 'flexible', transportEstimateMinor: 0, now: NOW })
  assert.equal(flexible.budgetStatus, 'over_budget_requires_approval')
  assert.equal(flexible.confirmable, true)
  assert.equal(flexible.requiresApproval, true)
  assert.equal(flexible.recommended.requiresApproval, true)
  assert.equal(flexible.recommended.overageMinor, 5000)

  const noBudget = optimizeBasket({ requirements, offers, budgetMinor: null, budgetMode: 'strict', now: NOW })
  assert.equal(noBudget.budgetStatus, 'no_budget')
  assert.equal(noBudget.confirmable, true)
  assert.equal(noBudget.recommended.withinBudget, null)
})

test('multi-store trip is rejected when extra transport outweighs savings', () => {
  const requirements = [
    { name: 'Rice', quantity: 5, unit: 'kg', essential: true },
    { name: 'Eggs', quantity: 12, unit: 'pc', essential: true }
  ]
  const offers = [
    offer({ requirement_index: 0, variant_id: 1, price_minor: 25000, branch_id: 11 }),
    offer({ requirement_index: 0, variant_id: 1, price_minor: 25500, branch_id: 22, store_name: 'SM', branch_name: 'SM A' }),
    offer({ requirement_index: 1, variant_id: 2, product_name: 'Eggs', package_quantity: 12, unit: 'pc', price_minor: 9000, branch_id: 11 }),
    offer({ requirement_index: 1, variant_id: 2, product_name: 'Eggs', package_quantity: 12, unit: 'pc', price_minor: 8000, branch_id: 22, store_name: 'SM', branch_name: 'SM A' })
  ]
  const cheapTrip = optimizeBasket({ requirements, offers, budgetMinor: 50000, budgetMode: 'strict', transportEstimateMinor: 100, now: NOW })
  assert.equal(cheapTrip.strategies.single_store.totalMinor, 33600) // best single store SM: 33500 subtotal + 100 one trip
  assert.equal(cheapTrip.strategies.multi_store.subtotalMinor, 33000)
  assert.equal(cheapTrip.strategies.multi_store.transportMinor, 200)
  assert.equal(cheapTrip.strategies.multi_store.totalMinor, 33200)
  assert.equal(cheapTrip.strategies.multi_store.worthwhile, true)
  assert.equal(cheapTrip.recommendedStrategy, 'multi_store')

  const expensiveTrip = optimizeBasket({ requirements, offers, budgetMinor: 50000, budgetMode: 'strict', transportEstimateMinor: 1500, now: NOW })
  assert.equal(expensiveTrip.strategies.multi_store.subtotalMinor, 33000)
  assert.equal(expensiveTrip.strategies.multi_store.transportMinor, 3000)
  assert.equal(expensiveTrip.strategies.multi_store.totalMinor, 36000)
  assert.equal(expensiveTrip.strategies.multi_store.worthwhile, false)
  assert.equal(expensiveTrip.recommendedStrategy, 'single_store')
  assert.equal(expensiveTrip.recommended.totalMinor, 35000)
})

test('optimizer reports missing and incompatible offers instead of inventing prices', () => {
  const requirements = [
    { name: 'Rice', quantity: 5, unit: 'kg', essential: true },
    { name: 'Cooking oil', quantity: 1, unit: 'l', essential: true }
  ]
  const offers = [
    offer({ requirement_index: 0, variant_id: 1, package_quantity: 5, unit: 'kg', price_minor: 25000, branch_id: 11 })
    // no oil offers
  ]
  const result = optimizeBasket({ requirements, offers, budgetMinor: 50000, budgetMode: 'strict', now: NOW })
  assert.equal(result.budgetStatus, 'incomplete')
  assert.equal(result.confirmable, false)
  assert.equal(result.isComplete, false)
  assert.equal(result.missingCount, 1)
  assert.equal(result.recommended.missing.length, 1)
  assert.equal(result.recommended.missing[0].requirement_name, 'Cooking oil')
  assert.equal(result.recommended.totalMinor, 25000)

  // Incompatible unit: oil requirement in L, offer measured in kg → not comparable.
  const incompatible = optimizeBasket({
    requirements: [{ name: 'Cooking oil', quantity: 1, unit: 'l', essential: true }],
    offers: [offer({ requirement_index: 0, variant_id: 9, package_quantity: 1, unit: 'kg', price_minor: 9000, branch_id: 11 })],
    budgetMinor: null, budgetMode: 'strict', now: NOW
  })
  assert.equal(incompatible.budgetStatus, 'incomplete')
  assert.equal(incompatible.recommended, null)
  assert.equal(incompatible.missingCount, 1)
  assert.equal(incompatible.confirmable, false)
})

test('optimizer filters out expired, out-of-stock and reference-only offers; marks unverified offers as estimated', () => {
  const requirements = [{ name: 'Rice', quantity: 5, unit: 'kg', essential: true }]
  const offers = [
    offer({ requirement_index: 0, variant_id: 1, price_minor: 10000, verification_status: 'live', observation_timestamp: '2024-01-01T00:00:00Z' }), // expired
    offer({ requirement_index: 0, variant_id: 2, price_minor: 11000, price_status: 'live', observation_timestamp: freshDate, availability_status: 'out_of_stock' }),
    offer({ requirement_index: 0, variant_id: 3, price_minor: 12000, price_status: 'reference_estimate', observation_timestamp: freshDate }),
    offer({ requirement_index: 0, variant_id: 4, price_minor: 20000, price_status: 'unverified', observation_timestamp: freshDate, branch_id: 11 }),
    offer({ requirement_index: 0, variant_id: 5, price_minor: 22000, price_status: 'live', observation_timestamp: freshDate, branch_id: 11 })
  ]
  const result = optimizeBasket({ requirements, offers, budgetMinor: 50000, budgetMode: 'strict', now: NOW })
  assert.equal(result.recommended.items.length, 1)
  assert.equal(result.recommended.items[0].variant_id, 4)
  assert.equal(result.recommended.items[0].is_estimated, true)
  assert.equal(result.recommended.isFullyVerified, false)
  assert.equal(result.recommended.totalMinor, 20000)
  assert.equal(result.confirmable, true)
  // If only reference/expired/out-of-stock offers exist nothing is selectable.
  const none = optimizeBasket({ requirements, offers: offers.slice(0, 3), budgetMode: 'strict', now: NOW })
  assert.equal(none.recommended, null)
  assert.equal(none.budgetStatus, 'incomplete')
  assert.equal(none.confirmable, false)
})

test('optimizer handles optional items under strict budget and preferred store strategy', () => {
  const requirements = [
    { name: 'Rice', quantity: 5, unit: 'kg', essential: true },
    { name: 'Ice cream', quantity: 1, unit: 'pc', essential: false }
  ]
  const offers = [
    offer({ requirement_index: 0, variant_id: 1, package_quantity: 5, unit: 'kg', price_minor: 25000, branch_id: 11 }),
    offer({ requirement_index: 1, variant_id: 2, product_name: 'Ice cream', package_quantity: 1, unit: 'pc', price_minor: 15000, branch_id: 11 })
  ]
  const strict = optimizeBasket({ requirements, offers, budgetMinor: 30000, budgetMode: 'strict', now: NOW })
  assert.equal(strict.recommended.items.length, 1)
  assert.equal(strict.recommended.droppedOptional.length, 1)
  assert.equal(strict.recommended.totalMinor, 25000)
  assert.equal(strict.budgetStatus, 'within_budget')
  assert.equal(strict.confirmable, true)

  const preferredOffers = [
    offer({ requirement_index: 0, variant_id: 1, price_minor: 25000, branch_id: 11, branch_name: 'Puregold A', store_name: 'Puregold' }),
    offer({ requirement_index: 0, variant_id: 1, price_minor: 28000, branch_id: 22, branch_name: 'SM A', store_name: 'SM Supermarket', store_id: 2 })
  ]
  const preferred = optimizeBasket({ requirements: [{ name: 'Rice', quantity: 5, unit: 'kg', essential: true }], offers: preferredOffers, budgetMinor: 50000, budgetMode: 'strict', preferredBranchId: 22, now: NOW })
  assert.equal(preferred.strategies.preferred_store.applicable, true)
  assert.equal(preferred.strategies.preferred_store.items[0].branch_id, 22)
  assert.equal(preferred.strategies.preferred_store.totalMinor, 28000)
  assert.equal(preferred.strategies.single_store.totalMinor, 25000)
  assert.equal(preferred.recommendedStrategy, 'single_store') // cheaper single-store wins; preferred strategy is still available explicitly
})
