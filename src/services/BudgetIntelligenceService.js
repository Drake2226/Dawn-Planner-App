import { transaction } from 'src/database/connection'
import * as budgetRepo from 'src/database/repositories/budgetRepository'
import * as recRepo from 'src/database/repositories/recommendationRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { endOfMonth, isValidISO, shiftMonth, todayISO } from 'src/utils/dates'
import {
  analyzeSpending,
  categorySummaries,
  forecastMonth,
  generateBudgetPlan as buildBudgetPlan,
  normalizeMonthlyIncome,
  savingsProgressFor,
  upcomingBills
} from 'src/utils/budgetEngine'
import {
  generateRecommendations as buildRecommendations,
  RECOMMENDATION_STATUSES
} from 'src/utils/recommendationEngine'
import { detectRecurringCandidates } from 'src/utils/recurringDetection'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import {
  listBenchmarks,
  listIntegrations
} from 'src/services/IntegrationService'

// Integration and benchmark operations live in IntegrationService; re-exported
// here so existing callers and getInsights keep working unchanged.
export {
  deleteBenchmark,
  getSourceStatus,
  importBenchmarks,
  importCsvBenchmarks,
  listBenchmarks,
  listIntegrations,
  listPsaOpenstatLocations,
  lookupOpenFoodFactsProduct,
  syncIntegration,
  syncOpenPrices,
  syncPsaOpenstat,
  testOpenFoodFactsConnection
} from 'src/services/IntegrationService'

const VALID_FREQUENCIES = ['monthly', 'semi_monthly', 'biweekly', 'weekly', 'yearly', 'irregular']
const MONTH_PATTERN = /^\d{4}-\d{2}$/

function uiRef() {
  return useUiStore(piniaInstance)
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text) ?? fallback
  } catch {
    return fallback
  }
}

function assertMonth(month) {
  if (!MONTH_PATTERN.test(String(month || ''))) throw new Error('Choose a valid month.')
  return month
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}

// Converts a stored plan row into the camelCase shape used by the pure engines and UI.
export function expandPlan(row) {
  if (!row) return null
  if (row.allocations && row.essentialTotal !== undefined && row.unallocated !== undefined) return row
  const income = Number(row.income) || 0
  const totalAllocated = Number(row.total_allocated ?? row.totalAllocated) || 0
  return {
    ...row,
    ok: row.ok ?? true,
    income,
    essentialTotal: Number(row.essential_total ?? row.essentialTotal) || 0,
    discretionaryTotal: Number(row.discretionary_total ?? row.discretionaryTotal) || 0,
    savingsAllocation: Number(row.savings_allocation ?? row.savingsAllocation) || 0,
    totalAllocated,
    unallocated: round2(income - totalAllocated),
    deficit: Boolean(row.deficit),
    deficitAmount: Number(row.deficit_amount ?? row.deficitAmount) || 0,
    feasible: Boolean(row.feasible),
    hasHistory: Boolean(row.has_history ?? row.hasHistory),
    warnings: Array.isArray(row.warnings) ? row.warnings : safeParse(row.warnings, []),
    allocations: (row.allocations || []).map(item => ({
      ...item,
      amount: Number(item.amount) || 0,
      essential: Boolean(item.essential),
      historicalAvg: Number(item.historicalAvg ?? item.historical_avg) || 0,
      recurringMonthly: Number(item.recurringMonthly ?? item.recurring_monthly) || 0
    }))
  }
}

// ---------- Profile ----------

export async function getProfile() {
  return budgetRepo.getBudgetProfile()
}

export async function saveProfile(form = {}) {
  const monthlyIncome = Number(form.monthly_income)
  if (!Number.isFinite(monthlyIncome) || monthlyIncome < 0) {
    throw new Error('Enter a valid monthly income (0 or more).')
  }
  const frequency = VALID_FREQUENCIES.includes(form.income_frequency) ? form.income_frequency : 'monthly'
  const amounts = ['existing_savings', 'savings_target', 'monthly_savings_goal', 'fixed_monthly_expenses', 'variable_expenses']
  const parsed = {}
  for (const key of amounts) {
    const value = Number(form[key])
    if (!Number.isFinite(value) || value < 0) throw new Error('Enter amounts as zero or more.')
    parsed[key] = round2(value)
  }
  let targetDate = form.savings_target_date || null
  if (targetDate && !isValidISO(targetDate)) throw new Error('Choose a valid target date.')
  await budgetRepo.upsertBudgetProfile({
    monthly_income: round2(monthlyIncome),
    income_frequency: frequency,
    existing_savings: parsed.existing_savings,
    savings_target: parsed.savings_target,
    savings_target_date: targetDate,
    monthly_savings_goal: parsed.monthly_savings_goal,
    fixed_monthly_expenses: parsed.fixed_monthly_expenses,
    variable_expenses: parsed.variable_expenses,
    preferences: JSON.stringify({
      focus: form.focus === 'aggressive_savings' || form.focus === 'essential_first' ? form.focus : 'balanced'
    })
  })
  uiRef().notify('Financial profile saved')
  uiRef().bump()
  return getProfile()
}

// ---------- Data assembly ----------

async function loadTransactionsForMonth(month) {
  const start = `${shiftMonth(month, -6)}-01`
  const end = endOfMonth(`${month}-01`)
  return financeRepo.getTransactionsInRange(start, end)
}

async function buildContext(month, today = todayISO()) {
  const start = `${shiftMonth(month, -6)}-01`
  const end = endOfMonth(`${month}-01`)
  const [transactions, budgets, bills, profile, savingsGoals, goals, planRow] = await Promise.all([
    financeRepo.getTransactionsInRange(start, end),
    financeRepo.getBudgetsForMonth(month),
    budgetRepo.listRecurringBills(),
    budgetRepo.getBudgetProfile(),
    financeRepo.listSavingsGoals(),
    budgetRepo.listFinancialGoals(),
    budgetRepo.getLatestPlanForMonth(month)
  ])
  const plan = expandPlan(planRow)
  const analysis = analyzeSpending({ transactions, month, today })
  const forecast = forecastMonth({ transactions, budgets, bills, profile, month, today })
  const budgetSummary = categorySummaries({ month, budgets, transactions, plan })
  const recurringCandidates = detectRecurringCandidates({
    transactions,
    existingBills: bills,
    today
  })
  return {
    month,
    today,
    transactions,
    budgets,
    bills,
    profile,
    savingsGoals,
    goals,
    plan,
    analysis,
    forecast,
    budgetSummary,
    recurringCandidates
  }
}

// ---------- Overview / categories / analysis / forecast ----------

export async function getOverview(month, today = todayISO()) {
  assertMonth(month)
  const ctx = await buildContext(month, today)
  const monthlyIncome = normalizeMonthlyIncome(ctx.profile)
  return {
    month,
    monthlyIncome,
    incomeSource: monthlyIncome > 0 ? 'profile' : ctx.analysis.income > 0 ? 'transactions' : 'none',
    recordedIncome: ctx.analysis.income,
    allocatedBudget: ctx.budgetSummary.totalBudget,
    actualSpending: ctx.analysis.expenses,
    remainingBudget: round2(ctx.budgetSummary.totalBudget - ctx.analysis.expenses),
    savingsAllocation: ctx.plan?.savingsAllocation ?? 0,
    savingsProgress: savingsProgressFor(ctx.profile, ctx.savingsGoals),
    profileComplete: monthlyIncome > 0,
    categories: ctx.budgetSummary.categories
  }
}

export async function getCategories(month) {
  assertMonth(month)
  const ctx = await buildContext(month)
  return ctx.budgetSummary
}

export async function getAnalysis(month, today = todayISO()) {
  assertMonth(month)
  const ctx = await buildContext(month, today)
  return ctx.analysis
}

export async function getForecast(month, today = todayISO()) {
  assertMonth(month)
  const ctx = await buildContext(month, today)
  return ctx.forecast
}

// Aggregated payload for the Budget Insights tab.
export async function getInsights(month, today = todayISO()) {
  assertMonth(month)
  const ctx = await buildContext(month, today)
  const [recommendations, recommendationCounts, integrationInfo, benchmarkRows] = await Promise.all([
    recRepo.listRecommendations({ status: 'all', month, limit: 100 }),
    recRepo.countRecommendationsByStatus(),
    listIntegrations(),
    listBenchmarks()
  ])
  const activeRecs = recommendations.filter(item => item.status === 'active')
  return {
    ...ctx,
    monthlyIncome: normalizeMonthlyIncome(ctx.profile),
    savingsProgress: savingsProgressFor(ctx.profile, ctx.savingsGoals),
    upcoming: upcomingBills({ bills: ctx.bills, today, days: 14 }),
    recommendations,
    activeRecommendations: activeRecs,
    resolvedRecommendations: recommendations.filter(item => item.status !== 'active'),
    recommendationCounts,
    integrations: integrationInfo,
    benchmarks: benchmarkRows,
    categories: ctx.budgetSummary.categories
  }
}

// ---------- Budget plan generation & consent ----------

export async function generateBudgetPlan(month, today = todayISO()) {
  assertMonth(month)
  const ctx = await buildContext(month, today)
  const result = buildBudgetPlan({
    profile: ctx.profile,
    transactions: ctx.transactions,
    bills: ctx.bills,
    goals: ctx.goals,
    month,
    today
  })

  if (!result.ok) {
    return { ...result, stored: false, id: null, allocations: result.allocations || [] }
  }

  const planId = await transaction(async () => {
    await budgetRepo.supersedePlansForMonth(month)
    const id = await budgetRepo.createBudgetPlan({
      month,
      income: result.income,
      income_basis: result.incomeBasis,
      essential_total: result.essentialTotal,
      discretionary_total: result.discretionaryTotal,
      savings_allocation: result.savingsAllocation,
      total_allocated: result.totalAllocated,
      deficit: result.deficit,
      deficit_amount: result.deficitAmount,
      feasible: result.feasible,
      has_history: result.hasHistory,
      warnings: result.warnings
    })
    await budgetRepo.insertPlanAllocations(id, result.allocations.map(item => ({
      category: item.category,
      amount: item.amount,
      essential: item.essential,
      basis: item.basis,
      historicalAvg: item.historicalAvg,
      recurringMonthly: item.recurringMonthly,
      explanation: item.explanation
    })))
    return id
  })

  const stored = expandPlan(await budgetRepo.getBudgetPlan(planId))
  uiRef().notify('Budget plan generated — review before applying')
  uiRef().bump()
  return { ...stored, stored: true }
}

// Applies a generated plan to the user's real budgets. Only call after explicit consent.
export async function acceptBudgetPlan(planId) {
  const rawPlan = await budgetRepo.getBudgetPlan(planId)
  if (!rawPlan) throw new Error('Budget plan not found.')
  const plan = expandPlan(rawPlan)
  const month = plan.month

  await transaction(async () => {
    const existingBudgets = await financeRepo.getBudgetsForMonth(month)
    const overallRow = existingBudgets.find(item => item.category === 'Overall')
    if (overallRow) await financeRepo.deleteBudget(overallRow.id)

    const allocationByCategory = new Map(plan.allocations.map(item => [item.category, item.amount]))
    for (const category of EXPENSE_CATEGORIES) {
      const amount = round2(Number(allocationByCategory.get(category)) || 0)
      const existing = existingBudgets.find(item => item.category === category)
      if (amount > 0) {
        await financeRepo.upsertBudget(category, month, amount)
      } else if (existing) {
        await financeRepo.deleteBudget(existing.id)
      }
    }

    await budgetRepo.supersedePlansForMonth(month, planId)
    await budgetRepo.markBudgetPlanAccepted(planId)

    const missing = await recRepo.findRecommendationsByKeys([`budget:missing:${month}`])
    for (const rec of missing) {
      if (rec.status === 'active') {
        await recRepo.setRecommendationStatus(rec.id, 'completed')
        await recRepo.addRecommendationHistory(rec.id, 'completed', 'Budget plan applied')
      }
    }
  })

  uiRef().notify('Budget applied to your categories')
  uiRef().bump()
  return expandPlan(await budgetRepo.getBudgetPlan(planId))
}

// ---------- Recommendations ----------

export async function listRecommendations(filters = {}) {
  return recRepo.listRecommendations(filters)
}

export async function generateRecommendationsForMonth(month, today = todayISO()) {
  assertMonth(month)
  const ctx = await buildContext(month, today)
  const candidates = buildRecommendations({ ...ctx })
  const existing = await recRepo.findRecommendationsByKeys(candidates.map(item => item.dedupeKey))
  const existingByKey = new Map(existing.map(item => [item.dedupe_key, item]))
  let created = 0
  let updated = 0
  let skipped = 0
  let resolved = 0

  for (const item of candidates) {
    const found = existingByKey.get(item.dedupeKey)
    const payload = {
      month: item.month,
      title: item.title,
      explanation: item.explanation,
      supporting_data: item.supportingData,
      current_budget: item.currentBudget,
      suggested_budget: item.suggestedBudget,
      potential_savings: item.potentialSavings,
      confidence: item.confidence,
      priority: item.priority
    }
    if (!found) {
      const id = await recRepo.createRecommendation(item)
      await recRepo.addRecommendationHistory(id, 'generated', 'Generated from recorded activity')
      created += 1
    } else if (found.status === 'active') {
      const changed = found.month !== item.month ||
        found.title !== item.title ||
        found.explanation !== item.explanation ||
        found.priority !== item.priority ||
        found.current_budget !== item.currentBudget ||
        found.suggested_budget !== item.suggestedBudget ||
        found.potential_savings !== item.potentialSavings ||
        JSON.stringify(found.supportingData) !== JSON.stringify(item.supportingData)
      if (changed) {
        await recRepo.updateRecommendation(found.id, payload)
        updated += 1
      } else {
        skipped += 1
      }
    } else {
      // Dismissed / accepted / completed issues never come back for the same dedupe key.
      skipped += 1
    }
  }

  // Active recommendations for this month whose condition no longer applies are
  // auto-resolved so the Insights list never shows stale advice.
  const candidateKeys = new Set(candidates.map(item => item.dedupeKey))
  const activeForMonth = await recRepo.listRecommendations({ status: 'active', month, limit: 500 })
  for (const rec of activeForMonth) {
    if (candidateKeys.has(rec.dedupe_key)) continue
    await recRepo.setRecommendationStatus(rec.id, 'completed')
    await recRepo.addRecommendationHistory(rec.id, 'completed', 'Auto-resolved — condition no longer applies')
    resolved += 1
  }

  return { created, updated, skipped, resolved, total: candidates.length }
}

export async function updateRecommendationStatus(id, status) {
  if (!RECOMMENDATION_STATUSES.includes(status)) throw new Error('Unknown recommendation status.')
  const rec = await recRepo.getRecommendation(id)
  if (!rec) throw new Error('Recommendation not found.')
  if (rec.status === status) return rec
  await recRepo.setRecommendationStatus(id, status)
  await recRepo.addRecommendationHistory(id, status, statusNote(status))
  const messages = {
    accepted: 'Recommendation accepted',
    dismissed: 'Recommendation dismissed',
    completed: 'Marked as completed',
    active: 'Recommendation reopened'
  }
  uiRef().notify(messages[status], status === 'dismissed' ? 'info' : 'success')
  uiRef().bump()
  return recRepo.getRecommendation(id)
}

function statusNote(status) {
  switch (status) {
    case 'accepted': return 'User accepted the recommendation'
    case 'dismissed': return 'User dismissed the recommendation'
    case 'completed': return 'User marked the recommendation as completed'
    case 'active': return 'Reopened'
    default: return ''
  }
}

export async function getRecommendationHistory(limit = 50) {
  return recRepo.listRecommendationHistory({ limit })
}

// ---------- Financial goals ----------

export async function listFinancialGoals() {
  return budgetRepo.listFinancialGoals()
}

export async function saveFinancialGoal(form = {}, { id = null } = {}) {
  const title = String(form.title || '').trim()
  if (!title) throw new Error('Goal title is required.')
  const target = Number(form.target_amount)
  if (!Number.isFinite(target) || target <= 0) throw new Error('Target amount must be greater than zero.')
  const monthly = Number(form.monthly_contribution) || 0
  if (monthly < 0) throw new Error('Monthly contribution cannot be negative.')
  const category = EXPENSE_CATEGORIES.includes(form.category) ? form.category : 'Other'
  const targetDate = form.target_date || null
  if (targetDate && !isValidISO(targetDate)) throw new Error('Choose a valid target date.')
  const payload = {
    title,
    category,
    goal_type: form.goal_type === 'spending_limit' ? 'spending_limit' : 'savings',
    target_amount: round2(target),
    monthly_contribution: round2(monthly),
    target_date: targetDate,
    savings_goal_id: form.savings_goal_id ?? null,
    note: String(form.note || '').trim(),
    active: form.active !== false
  }
  if (id) {
    const existing = await budgetRepo.getFinancialGoal(id)
    if (!existing) throw new Error('Financial goal not found.')
    await budgetRepo.updateFinancialGoal(id, payload)
  } else {
    await budgetRepo.createFinancialGoal(payload)
  }
  uiRef().notify(id ? 'Goal updated' : 'Goal added')
  uiRef().bump()
}

export async function deleteFinancialGoalById(id) {
  await budgetRepo.deleteFinancialGoal(id)
  uiRef().notify('Goal removed', 'info')
  uiRef().bump()
}
