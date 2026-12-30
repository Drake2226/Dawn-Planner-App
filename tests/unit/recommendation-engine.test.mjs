import test from 'node:test'
import assert from 'node:assert/strict'
import { generateRecommendations, summarizeBenchmarks } from '../../src/utils/recommendationEngine.js'
import { analyzeSpending, categorySummaries, forecastMonth } from '../../src/utils/budgetEngine.js'

function buildContext(overrides = {}) {
  const month = '2026-12'
  const today = '2026-12-10'
  const transactions = overrides.transactions || [
    { type: 'expense', amount: 6000, category: 'Food', transaction_date: '2026-12-04', note: 'Groceries' }
  ]
  const budgets = overrides.budgets || [
    { month, category: 'Food', amount: 5000 },
    { month, category: 'Overall', amount: 10000 }
  ]
  const profile = overrides.profile === undefined
    ? {
        monthly_income: 30000,
        income_frequency: 'monthly',
        existing_savings: 5000,
        monthly_savings_goal: 3000,
        savings_target: 0
      }
    : overrides.profile
  const analysis = analyzeSpending({ transactions, month, today })
  const forecast = forecastMonth({ transactions, budgets, bills: overrides.bills || [], profile, month, today })
  const budgetSummary = categorySummaries({
    month,
    budgets,
    transactions,
    plan: overrides.plan ? { allocations: overrides.plan.allocations } : null
  })
  return {
    month,
    today,
    profile,
    plan: overrides.plan || null,
    analysis,
    forecast,
    budgetSummary,
    bills: overrides.bills || [],
    savingsGoals: overrides.savingsGoals || [],
    recurringCandidates: overrides.recurringCandidates || []
  }
}

test('empty context still returns only safe, evidence-backed advice', () => {
  const recs = generateRecommendations({ month: '2026-12', today: '2026-12-10', profile: null })
  assert.ok(Array.isArray(recs))
  assert.ok(recs.every(item => item.dedupeKey && item.title && item.explanation))
  assert.ok(recs.some(item => item.dedupeKey === 'profile:income'))
})

test('essential deficit from a plan becomes a critical recommendation', () => {
  const plan = {
    ok: true,
    income: 10000,
    essentialTotal: 14000,
    deficit: true,
    deficitAmount: 4000,
    allocations: [{ category: 'Bills', amount: 6000, essential: true, basis: 'recurring' }]
  }
  const recs = generateRecommendations(buildContext({ plan }))
  const rec = recs.find(item => item.dedupeKey === 'plan:deficit:2026-12')
  assert.ok(rec)
  assert.equal(rec.priority, 'critical')
  assert.equal(rec.potentialSavings, 4000)
  assert.equal(rec.currentBudget, 10000)
  assert.equal(rec.suggestedBudget, 14000)
  assert.ok(rec.supportingData.essentialTotal === 14000)
  // Critical comes first.
  assert.equal(recs[0].dedupeKey, rec.dedupeKey)
})

test('category overspending recommendation includes evidence and potential savings', () => {
  const recs = generateRecommendations(buildContext())
  const rec = recs.find(item => item.dedupeKey === 'over_budget:Food:2026-12')
  assert.ok(rec)
  assert.equal(rec.priority, 'high')
  assert.equal(rec.category, 'Food')
  assert.equal(rec.potentialSavings, 1000)
  assert.equal(rec.currentBudget, 5000)
  assert.equal(rec.suggestedBudget, 6000)
  assert.equal(rec.supportingData.spent, 6000)
  assert.equal(rec.supportingData.budget, 5000)
  assert.equal(rec.confidence, 0.95)
})

test('forecast overspend creates a projection-labelled recommendation when there is enough data', () => {
  const transactions = [
    { type: 'expense', amount: 4000, category: 'Food', transaction_date: '2026-12-02' },
    { type: 'expense', amount: 4000, category: 'Food', transaction_date: '2026-12-05' }
  ]
  const recs = generateRecommendations(buildContext({ transactions }))
  const rec = recs.find(item => item.dedupeKey === 'forecast_over:2026-12')
  assert.ok(rec)
  assert.equal(rec.priority, 'high')
  assert.equal(rec.supportingData.isProjection, true)
  assert.equal(rec.potentialSavings, rec.supportingData.expectedOverspend)
  assert.match(rec.explanation, /estimate/i)
})

test('very early in the month forecast overspend is not raised', () => {
  const ctx = buildContext({
    transactions: [{ type: 'expense', amount: 3000, category: 'Food', transaction_date: '2026-12-01' }]
  })
  ctx.today = '2026-12-02'
  ctx.forecast = forecastMonth({
    month: '2026-12',
    today: '2026-12-02',
    transactions: ctx.analysis.categories.length ? [
      { type: 'expense', amount: 3000, category: 'Food', transaction_date: '2026-12-01' }
    ] : [],
    budgets: [{ month: '2026-12', category: 'Overall', amount: 10000 }]
  })
  const recs = generateRecommendations(ctx)
  assert.equal(recs.some(item => item.type === 'forecast_overspend'), false)
})

test('upcoming and overdue bills produce high priority recommendations with stable dedupe keys', () => {
  const bills = [
    { id: 7, name: 'Electricity', category: 'Bills', amount: 2500, frequency: 'monthly', active: 1, next_due_date: '2026-12-12' },
    { id: 8, name: 'Water', category: 'Bills', amount: 600, frequency: 'monthly', active: 1, next_due_date: '2026-12-01' },
    { id: 9, name: 'Far away', category: 'Bills', amount: 900, frequency: 'monthly', active: 1, next_due_date: '2026-12-28' },
    { id: 10, name: 'Paused', category: 'Bills', amount: 100, frequency: 'monthly', active: 0, next_due_date: '2026-12-11' }
  ]
  const recs = generateRecommendations(buildContext({ bills }))
  const electricity = recs.find(item => item.dedupeKey === 'bill:7:2026-12-12')
  const water = recs.find(item => item.dedupeKey === 'bill:8:2026-12-01')
  assert.ok(electricity)
  assert.equal(electricity.priority, 'high')
  assert.equal(electricity.category, 'Bills')
  assert.match(electricity.title, /Upcoming bill: Electricity/)
  assert.equal(electricity.supportingData.daysUntil, 2)
  assert.ok(water)
  assert.match(water.title, /Overdue bill: Water/)
  assert.equal(water.supportingData.overdue, true)
  assert.equal(recs.some(item => item.dedupeKey.includes('bill:9')), false)
  assert.equal(recs.some(item => item.dedupeKey.includes('bill:10')), false)
})

test('subscriptions are flagged for review without inventing unused savings', () => {
  const bills = [
    { id: 1, name: 'Netflix', category: 'Fun', amount: 549, frequency: 'monthly', active: 1, next_due_date: '2026-12-20' },
    { id: 2, name: 'Spotify', category: 'Fun', amount: 149, frequency: 'monthly', active: 1, next_due_date: '2026-12-25' }
  ]
  const recs = generateRecommendations(buildContext({ bills }))
  const rec = recs.find(item => item.dedupeKey === 'subscriptions:2026-12')
  assert.ok(rec)
  assert.equal(rec.category, 'Fun')
  assert.equal(rec.potentialSavings, null)
  assert.equal(rec.supportingData.monthlyTotal, 698)
  assert.equal(rec.supportingData.subscriptions.length, 2)
})

test('recurring candidates become low priority suggestions with their confidence', () => {
  const candidate = {
    key: 'Bills|meralco', name: 'Meralco', category: 'Bills', amount: 2500, frequency: 'monthly',
    occurrences: 4, intervalDays: 30, lastDate: '2026-11-05', nextPredictedDate: '2026-12-05', consistency: 0.9, confidence: 0.8
  }
  const recs = generateRecommendations(buildContext({ recurringCandidates: [candidate] }))
  const rec = recs.find(item => item.dedupeKey === 'recurring_suggest:Bills|meralco')
  assert.ok(rec)
  assert.equal(rec.priority, 'low')
  assert.equal(rec.confidence, 0.8)
  assert.match(rec.explanation, /recurring bill/i)
})

test('savings behind goal and emergency fund recommendations use real profile values', () => {
  const transactions = [
    { type: 'income', amount: 30000, category: 'Salary', transaction_date: '2026-12-01' },
    { type: 'expense', amount: 28000, category: 'Food', transaction_date: '2026-12-04' }
  ]
  const profile = {
    monthly_income: 30000,
    income_frequency: 'monthly',
    existing_savings: 1000,
    monthly_savings_goal: 5000,
    savings_target: 0
  }
  const recs = generateRecommendations(buildContext({ transactions, profile, budgets: [] }))
  const behind = recs.find(item => item.dedupeKey === 'savings_behind:2026-12')
  assert.ok(behind)
  assert.equal(behind.potentialSavings, 5000)
  const emergency = recs.find(item => item.dedupeKey === 'emergency_fund:2026-12')
  assert.ok(emergency)
  assert.equal(emergency.supportingData.existingSavings, 1000)
})

test('no savings goal generates a one-off suggestion when income exists', () => {
  const profile = {
    monthly_income: 30000, income_frequency: 'monthly', existing_savings: 5000,
    monthly_savings_goal: 0, savings_target: 0
  }
  const recs = generateRecommendations(buildContext({ profile }))
  const rec = recs.find(item => item.dedupeKey === 'savings:no_goal')
  assert.ok(rec)
  assert.equal(rec.priority, 'low')
})

test('recommendations are unique by dedupe key and sorted by priority', () => {
  const bills = [
    { id: 7, name: 'Electricity', category: 'Bills', amount: 2500, frequency: 'monthly', active: 1, next_due_date: '2026-12-12' }
  ]
  const recs = generateRecommendations(buildContext({ bills }))
  const keys = recs.map(item => item.dedupeKey)
  assert.equal(new Set(keys).size, keys.length)
  const order = { critical: 0, high: 1, medium: 2, low: 3 }
  for (let index = 1; index < recs.length; index += 1) {
    assert.ok(order[recs[index - 1].priority] <= order[recs[index].priority])
  }
})

test('every recommendation has the full required shape', () => {
  const recs = generateRecommendations(buildContext())
  assert.ok(recs.length > 0)
  for (const rec of recs) {
    assert.ok(rec.month)
    assert.ok(rec.category)
    assert.ok(rec.type)
    assert.ok(rec.title)
    assert.ok(rec.explanation)
    assert.ok(rec.supportingData && typeof rec.supportingData === 'object')
    assert.ok(rec.confidence >= 0 && rec.confidence <= 1)
    assert.ok(['critical', 'high', 'medium', 'low'].includes(rec.priority))
    assert.ok(rec.dedupeKey)
  }
})

test('summarizeBenchmarks flags missing or outdated reference dates honestly', () => {
  const list = summarizeBenchmarks([
    { category: 'Food', value: 100, observed_at: '2026-12-01' },
    { category: 'Bills', value: 50, observed_at: '2026-06-01' },
    { category: 'Transport', value: 20, observed_at: null, period: '2026' }
  ], { today: '2026-12-30', maxAgeDays: 90 })
  assert.equal(list[0].freshness, 'current')
  assert.equal(list[0].outdated, false)
  assert.equal(list[1].freshness, 'outdated')
  assert.equal(list[1].outdated, true)
  assert.equal(list[2].freshness, 'unknown')
  assert.equal(list[2].outdated, true)
})
