// Turns spending analysis, forecasts and profile data into evidence-backed
// recommendations. Pure function so it can be unit-tested without a database.

import { clamp, roundMoney } from './format.js'
import { normalizeMonthlyAmount, normalizeMonthlyIncome, formatPlain, UNUSUAL_INCREASE_RATIO } from './budgetEngine.js'
import { diffDays } from './dates.js'

export const RECOMMENDATION_PRIORITIES = ['critical', 'high', 'medium', 'low']

export const PRIORITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 }

export const RECOMMENDATION_STATUSES = ['active', 'accepted', 'dismissed', 'completed']

const SUBSCRIPTION_PATTERN = /(subscr|membership|plan|premium|netflix|spotify|disney|youtube|prime|icloud|google one|gym)/i

function num(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function monthLabel(month) {
  const [year, mon] = String(month || '').split('-').map(Number)
  if (!year || !mon) return String(month || '')
  return new Date(year, mon - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function frequencyLabel(frequency) {
  const labels = { daily: 'daily', weekly: 'weekly', monthly: 'monthly', quarterly: 'quarterly', yearly: 'yearly' }
  return labels[frequency] || frequency || 'recurring'
}

// Generates all candidate recommendations for the given context.
// Does not touch the database; callers decide what to persist.
export function generateRecommendations(context = {}) {
  const {
    month,
    today,
    profile = null,
    plan = null,
    analysis = null,
    forecast = null,
    budgetSummary = null,
    bills = [],
    savingsGoals = [],
    recurringCandidates = []
  } = context

  const candidates = []
  const income = plan?.ok ? num(plan.income) : normalizeMonthlyIncome(profile)
  const label = monthLabel(month)

  const push = (item) => {
    candidates.push({
      month,
      category: 'Other',
      type: 'advice',
      title: '',
      explanation: '',
      supportingData: {},
      currentBudget: null,
      suggestedBudget: null,
      potentialSavings: null,
      confidence: 0.7,
      priority: 'medium',
      source: 'personal_history',
      ...item,
      confidence: roundMoney(clamp(num(item.confidence ?? 0.7), 0, 1)),
      potentialSavings: item.potentialSavings === null || item.potentialSavings === undefined
        ? null
        : roundMoney(Math.max(0, num(item.potentialSavings))),
      currentBudget: item.currentBudget === null || item.currentBudget === undefined ? null : roundMoney(item.currentBudget),
      suggestedBudget: item.suggestedBudget === null || item.suggestedBudget === undefined ? null : roundMoney(item.suggestedBudget)
    })
  }

  // 1. Profile missing income.
  if (!profile || income <= 0) {
    push({
      dedupeKey: 'profile:income',
      type: 'profile_incomplete',
      category: 'Other',
      priority: 'medium',
      title: 'Add your monthly income',
      explanation: 'Budget generation, savings planning and spending forecasts need your monthly income. Add it in your financial profile — it stays on this device.',
      supportingData: { hasProfile: Boolean(profile), monthlyIncome: income },
      confidence: 1,
      source: 'financial_profile'
    })
  }

  // 2. Essential costs exceed income in the generated plan.
  if (plan?.ok && plan.deficit) {
    push({
      dedupeKey: `plan:deficit:${month}`,
      type: 'budget_deficit',
      category: 'Other',
      priority: 'critical',
      title: 'Essential costs exceed your income',
      explanation: `Your essential categories need ${formatPlain(plan.essentialTotal)} a month, which is ${formatPlain(plan.deficitAmount)} more than your income of ${formatPlain(income)}. Cover essentials first and consider reducing recurring bills or adding income.`,
      supportingData: {
        income,
        essentialTotal: plan.essentialTotal,
        deficitAmount: plan.deficitAmount,
        essentials: (plan.allocations || []).filter(item => item.essential && item.amount > 0)
          .map(item => ({ category: item.category, amount: item.amount, basis: item.basis }))
      },
      currentBudget: income,
      suggestedBudget: plan.essentialTotal,
      potentialSavings: plan.deficitAmount,
      confidence: 0.9,
      source: 'financial_profile'
    })
  }

  // 3. Spending above income (actual or forecast) when there is no plan deficit.
  if (income > 0 && !(plan?.ok && plan.deficit) && analysis && forecast) {
    let overAmount = 0
    let comparison = ''
    let confidence = 0.8
    if (forecast.isComplete) {
      overAmount = roundMoney(Math.max(0, analysis.expenses - income))
      comparison = `You spent ${formatPlain(analysis.expenses)} in ${label} against an income of ${formatPlain(income)}.`
      confidence = 0.95
    } else if (forecast.isCurrentMonth && forecast.daysElapsed >= 7) {
      overAmount = roundMoney(Math.max(0, forecast.projectedSpending - income))
      comparison = `Spending is on pace for about ${formatPlain(forecast.projectedSpending)} this month against an income of ${formatPlain(income)}. This is an estimate, not a guaranteed amount.`
      confidence = forecast.confidence?.score ?? 0.5
    }
    if (overAmount > 0) {
      push({
        dedupeKey: `income_over:${month}`,
        type: 'income_over',
        category: 'Other',
        priority: forecast.isComplete ? 'critical' : 'high',
        title: 'Spending is above your income',
        explanation: `${comparison} That is ${formatPlain(overAmount)} more than you earn in a month.`,
        supportingData: {
          income,
          actualSpending: analysis.expenses,
          projectedSpending: forecast.projectedSpending,
          overBy: overAmount,
          isProjection: !forecast.isComplete
        },
        currentBudget: income,
        suggestedBudget: income,
        potentialSavings: overAmount,
        confidence,
        source: 'personal_history'
      })
    }
  }

  // 4. No budget set for the month.
  const hasBudgets = budgetSummary ? num(budgetSummary.totalBudget) > 0 : false
  if (budgetSummary && !hasBudgets) {
    push({
      dedupeKey: `budget:missing:${month}`,
      type: 'budget_missing',
      category: 'Other',
      priority: 'medium',
      title: `No budget set for ${label}`,
      explanation: plan?.ok
        ? 'A personalised budget plan is ready for review. Open it to see how each category was calculated, then apply it if it looks right — nothing changes until you accept.'
        : 'Generate a personalised budget from your income, recurring bills and recent spending, or set category budgets yourself.',
      supportingData: { month, hasPlan: Boolean(plan?.ok), suggestedTotal: plan?.ok ? plan.totalAllocated : null },
      currentBudget: 0,
      suggestedBudget: plan?.ok ? plan.totalAllocated : null,
      potentialSavings: null,
      confidence: 1,
      source: 'financial_profile'
    })
  }

  // 5. Category over budget / near budget / above plan allocation.
  const categories = budgetSummary?.categories || []
  for (const item of categories) {
    const budget = num(item.budget)
    const spent = num(item.spent)
    const planned = num(item.planned)
    if (budget > 0 && spent > budget) {
      const overBy = roundMoney(spent - budget)
      push({
        dedupeKey: `over_budget:${item.category}:${month}`,
        type: 'category_overspend',
        category: item.category,
        priority: 'high',
        title: `${item.category} is over budget`,
        explanation: `${formatPlain(spent)} spent against a ${formatPlain(budget)} budget (${Math.round(item.utilization)}%). ${item.essential ? 'This is an essential category, so consider adjusting its budget or trimming other categories.' : 'Consider pausing discretionary spending here until the month ends.'}`,
        supportingData: {
          spent, budget, overBy, utilization: roundMoney(item.utilization), essential: Boolean(item.essential), month
        },
        currentBudget: budget,
        suggestedBudget: spent,
        potentialSavings: overBy,
        confidence: 0.95,
        source: 'personal_history'
      })
    } else if (budget > 0 && spent <= budget && item.utilization >= 85 && forecast?.isCurrentMonth && forecast.remainingDays > 0) {
      push({
        dedupeKey: `near_budget:${item.category}:${month}`,
        type: 'category_near_limit',
        category: item.category,
        priority: 'medium',
        title: `${item.category} is close to its budget`,
        explanation: `${formatPlain(spent)} of ${formatPlain(budget)} is used (${Math.round(item.utilization)}%). Only ${formatPlain(Math.max(0, budget - spent))} remains for ${forecast.remainingDays} more day(s).`,
        supportingData: { spent, budget, remaining: roundMoney(budget - spent), utilization: roundMoney(item.utilization), month },
        currentBudget: budget,
        suggestedBudget: budget,
        potentialSavings: null,
        confidence: 0.8,
        source: 'personal_history'
      })
    } else if (budget <= 0 && planned > 0 && spent > planned * 1.15 && spent - planned >= 50) {
      const overBy = roundMoney(spent - planned)
      push({
        dedupeKey: `plan_over:${item.category}:${month}`,
        type: 'plan_overspend',
        category: item.category,
        priority: 'medium',
        title: `${item.category} is above your planned amount`,
        explanation: `You planned ${formatPlain(planned)} for ${item.category} but have spent ${formatPlain(spent)}. Your plan was based on your own income and history.`,
        supportingData: { spent, planned, overBy, month },
        currentBudget: planned,
        suggestedBudget: planned,
        potentialSavings: overBy,
        confidence: 0.7,
        source: 'financial_profile'
      })
    }
  }

  // 6. Forecast overspend for the current month.
  if (forecast && forecast.hasBudget && forecast.expectedOverspend > 0 && forecast.isCurrentMonth && forecast.daysElapsed >= 3) {
    push({
      dedupeKey: `forecast_over:${month}`,
      type: 'forecast_overspend',
      category: 'Other',
      priority: 'high',
      title: 'Month-end spending is projected over budget',
      explanation: `Actual spending is ${formatPlain(forecast.actualSpending)} and the projection is ${formatPlain(forecast.projectedSpending)} against a ${formatPlain(forecast.budgetLimit)} budget (${forecast.confidence.label.toLowerCase()}). ${formatPlain(forecast.expectedOverspend)} could be overspent by month end. This is an estimate based on recorded spending, not a guaranteed amount.`,
      supportingData: {
        actualSpending: forecast.actualSpending,
        projectedSpending: forecast.projectedSpending,
        budgetLimit: forecast.budgetLimit,
        expectedOverspend: forecast.expectedOverspend,
        daysElapsed: forecast.daysElapsed,
        remainingDays: forecast.remainingDays,
        confidence: forecast.confidence.level,
        isProjection: true
      },
      currentBudget: forecast.budgetLimit,
      suggestedBudget: forecast.budgetLimit,
      potentialSavings: forecast.expectedOverspend,
      confidence: forecast.confidence.score,
      source: 'personal_history'
    })
  }

  // 7. Unusual category increases.
  for (const item of analysis?.categories || []) {
    if (!item.isUnusual) continue
    const increase = roundMoney(item.amount - num(item.trailingAverage))
    push({
      dedupeKey: `unusual:${item.category}:${month}`,
      type: 'unusual_increase',
      category: item.category,
      priority: 'medium',
      title: `Unusual increase in ${item.category} spending`,
      explanation: `You spent ${formatPlain(item.amount)} on ${item.category} this month, ${Math.round(((item.amount / item.trailingAverage) - 1) * 100)}% above your recent monthly average of ${formatPlain(item.trailingAverage)} (${Math.round((UNUSUAL_INCREASE_RATIO - 1) * 100)}%+ triggers this check).`,
      supportingData: {
        amount: item.amount,
        trailingAverage: item.trailingAverage,
        changeAmount: increase,
        changePercent: item.changePercent,
        month
      },
      currentBudget: item.trailingAverage,
      suggestedBudget: item.trailingAverage,
      potentialSavings: increase,
      confidence: 0.75,
      source: 'personal_history'
    })
  }

  // 8. Upcoming and overdue bills.
  for (const bill of bills || []) {
    if (Number(bill.active ?? 1) !== 1 || !bill.next_due_date) continue
    const dueDate = String(bill.next_due_date).slice(0, 10)
    const daysUntil = diffDays(today, dueDate)
    const isUpcoming = daysUntil >= 0 && daysUntil <= 7
    const isRecentlyOverdue = daysUntil < 0 && daysUntil >= -30
    if (!isUpcoming && !isRecentlyOverdue) continue
    push({
      dedupeKey: `bill:${bill.id}:${dueDate}`,
      type: 'upcoming_bill',
      category: bill.category || 'Bills',
      priority: 'high',
      title: daysUntil < 0 ? `Overdue bill: ${bill.name}` : `Upcoming bill: ${bill.name}`,
      explanation: daysUntil < 0
        ? `${formatPlain(bill.amount)} was due on ${dueDate} (${Math.abs(daysUntil)} day(s) ago). Mark it as paid once settled.`
        : `${formatPlain(bill.amount)} is due on ${dueDate}${daysUntil === 0 ? ' (today)' : ` in ${daysUntil} day(s)`}. ${bill.provider ? `Provider: ${bill.provider}.` : ''}`.trim(),
      supportingData: {
        billId: bill.id,
        amount: roundMoney(bill.amount),
        dueDate,
        frequency: bill.frequency || 'monthly',
        daysUntil,
        provider: bill.provider || '',
        overdue: daysUntil < 0
      },
      currentBudget: null,
      suggestedBudget: null,
      potentialSavings: null,
      confidence: 1,
      source: 'recurring_bills'
    })
  }

  // 9. Subscription review.
  const subscriptions = (bills || [])
    .filter(bill => Number(bill.active ?? 1) === 1)
    .filter(bill => bill.category === 'Fun' || SUBSCRIPTION_PATTERN.test(String(bill.name || '')))
  if (subscriptions.length) {
    const monthlyTotal = roundMoney(subscriptions.reduce(
      (sum, bill) => sum + normalizeMonthlyAmount(bill.amount, bill.frequency), 0
    ))
    if (monthlyTotal > 0) {
      push({
        dedupeKey: `subscriptions:${month}`,
        type: 'subscription_review',
        category: 'Fun',
        priority: subscriptions.length >= 3 || monthlyTotal >= 1000 ? 'medium' : 'low',
        title: 'Review your subscriptions',
        explanation: `You have ${subscriptions.length} active recurring subscription(s) totaling about ${formatPlain(monthlyTotal)} a month. Check each one is still worth keeping — usage is only flagged when you record it.`,
        supportingData: {
          count: subscriptions.length,
          monthlyTotal,
          subscriptions: subscriptions.map(bill => ({
            id: bill.id,
            name: bill.name,
            amount: roundMoney(bill.amount),
            frequency: bill.frequency || 'monthly',
            monthlyAmount: normalizeMonthlyAmount(bill.amount, bill.frequency),
            next_due_date: bill.next_due_date
          }))
        },
        currentBudget: monthlyTotal,
        suggestedBudget: null,
        potentialSavings: null,
        confidence: 0.7,
        source: 'recurring_bills'
      })
    }
  }

  // 10. Savings behind goal (current or completed months only).
  const monthlySavingsGoal = num(profile?.monthly_savings_goal)
  if (monthlySavingsGoal > 0 && income > 0 && analysis && forecast && !(forecast.month > String(forecast.today || '').slice(0, 7))) {
    const saved = forecast.isComplete
      ? roundMoney(analysis.income - analysis.expenses)
      : roundMoney(income - forecast.projectedSpending)
    if (saved < monthlySavingsGoal) {
      const clampedSaved = Math.min(monthlySavingsGoal, Math.max(0, saved))
      const shortfall = roundMoney(monthlySavingsGoal - clampedSaved)
      push({
        dedupeKey: `savings_behind:${month}`,
        type: 'savings_behind',
        category: 'Other',
        priority: 'medium',
        title: 'You are behind your savings goal',
        explanation: forecast.isComplete
          ? `You set aside ${formatPlain(Math.max(0, saved))} this month against a savings goal of ${formatPlain(monthlySavingsGoal)} — ${formatPlain(shortfall)} short.`
          : `At the current pace you may set aside about ${formatPlain(Math.max(0, saved))} this month against a savings goal of ${formatPlain(monthlySavingsGoal)}. The shortfall of ${formatPlain(shortfall)} is based on a projection, not a final figure.`,
        supportingData: {
          goal: monthlySavingsGoal,
          savedOrProjected: saved,
          shortfall,
          income,
          expenses: forecast.isComplete ? analysis.expenses : forecast.projectedSpending,
          isProjection: !forecast.isComplete,
          month
        },
        currentBudget: monthlySavingsGoal,
        suggestedBudget: monthlySavingsGoal,
        potentialSavings: shortfall,
        confidence: forecast.isComplete ? 0.9 : (forecast.confidence?.score ?? 0.5),
        source: 'financial_profile'
      })
    }
  }

  // 11. Emergency cushion.
  const essentialMonthly = plan?.ok && plan.essentialTotal > 0
    ? plan.essentialTotal
    : roundMoney(categories.filter(item => item.essential).reduce((sum, item) => sum + num(item.spent), 0))
  const existingSavings = num(profile?.existing_savings)
  if (income > 0 && essentialMonthly > 0 && existingSavings < essentialMonthly) {
    push({
      dedupeKey: `emergency_fund:${month}`,
      type: 'emergency_fund',
      category: 'Other',
      priority: 'low',
      title: 'Build your emergency cushion',
      explanation: `Your essential costs are estimated at ${formatPlain(essentialMonthly)} a month and your recorded savings are ${formatPlain(existingSavings)}. Setting aside at least one month of essentials helps protect you from unexpected bills.`,
      supportingData: {
        essentialMonthly,
        existingSavings,
        suggestedTarget: essentialMonthly
      },
      currentBudget: existingSavings,
      suggestedBudget: essentialMonthly,
      potentialSavings: null,
      confidence: 0.7,
      source: 'financial_profile'
    })
  }

  // 12. No savings target at all.
  if (income > 0 && (savingsGoals || []).length === 0 && monthlySavingsGoal <= 0 && num(profile?.savings_target) <= 0) {
    push({
      dedupeKey: 'savings:no_goal',
      type: 'no_savings_goal',
      category: 'Other',
      priority: 'low',
      title: 'Set a savings target',
      explanation: 'You have income recorded but no savings goal yet. Add a monthly savings goal or a target in your financial profile so the planner can track your progress.',
      supportingData: { income, monthlySavingsGoal, savingsTarget: num(profile?.savings_target) },
      currentBudget: null,
      suggestedBudget: null,
      potentialSavings: null,
      confidence: 1,
      source: 'financial_profile'
    })
  }

  // 13. Recurring payments detected in history but not tracked as bills.
  for (const candidate of recurringCandidates || []) {
    push({
      dedupeKey: `recurring_suggest:${candidate.key}`,
      type: 'recurring_suggestion',
      category: candidate.category || 'Other',
      priority: 'low',
      title: `Possible recurring payment: ${candidate.name}`,
      explanation: `${candidate.name} looks like a ${frequencyLabel(candidate.frequency)} payment of about ${formatPlain(candidate.amount)} (recorded ${candidate.occurrences} times, usually every ~${candidate.intervalDays} days). Add it as a recurring bill so upcoming payments are tracked and you get reminders.`,
      supportingData: {
        name: candidate.name,
        amount: candidate.amount,
        frequency: candidate.frequency,
        occurrences: candidate.occurrences,
        intervalDays: candidate.intervalDays,
        lastDate: candidate.lastDate,
        nextPredictedDate: candidate.nextPredictedDate,
        consistency: candidate.consistency
      },
      currentBudget: null,
      suggestedBudget: candidate.amount,
      potentialSavings: null,
      confidence: candidate.confidence ?? 0.6,
      source: 'expense_history'
    })
  }

  // 14. Too much spending hidden in Other.
  const otherAnalysis = (analysis?.categories || []).find(item => item.category === 'Other')
  if (otherAnalysis && otherAnalysis.count >= 3 && otherAnalysis.share >= 20) {
    push({
      dedupeKey: `other_spend:${month}`,
      type: 'other_spending',
      category: 'Other',
      priority: 'low',
      title: 'A lot of spending is landing in Other',
      explanation: `${formatPlain(otherAnalysis.amount)} (${Math.round(otherAnalysis.share)}% of this month's spending) is categorised as Other across ${otherAnalysis.count} transactions. Review them — a recurring expense may deserve its own budget line.`,
      supportingData: { amount: otherAnalysis.amount, share: otherAnalysis.share, count: otherAnalysis.count, month },
      currentBudget: null,
      suggestedBudget: null,
      potentialSavings: null,
      confidence: 0.65,
      source: 'personal_history'
    })
  }

  // De-duplicate within the batch, keeping the first (highest-value) entry.
  const seen = new Set()
  const unique = []
  for (const item of candidates) {
    if (!item.dedupeKey || seen.has(item.dedupeKey)) continue
    seen.add(item.dedupeKey)
    unique.push(item)
  }

  return unique.sort((a, b) => {
    const priorityDiff = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
    if (priorityDiff !== 0) return priorityDiff
    const savingsDiff = (b.potentialSavings || 0) - (a.potentialSavings || 0)
    if (savingsDiff !== 0) return savingsDiff
    return b.confidence - a.confidence
  })
}

// Benchmark freshness helper. Benchmarks are reference data and never mixed with actual spending.
export function summarizeBenchmarks(benchmarks = [], { today, maxAgeDays = 90 } = {}) {
  return (benchmarks || []).map(item => {
    const referenceDate = String(item.observed_at || item.period || '').slice(0, 10)
    let ageDays = null
    if (today && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate) && /^\d{4}-\d{2}-\d{2}$/.test(today)) {
      ageDays = diffDays(referenceDate, today)
    }
    const outdated = ageDays === null ? true : ageDays > maxAgeDays
    return {
      ...item,
      ageDays,
      outdated,
      freshness: ageDays === null ? 'unknown' : outdated ? 'outdated' : 'current'
    }
  })
}
