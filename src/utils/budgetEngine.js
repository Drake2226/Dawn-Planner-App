// Pure budget intelligence calculations. No database or Vue imports so every
// function can be unit-tested with `node --test`.

import { clamp, roundMoney } from './format.js'
import { addDays, endOfMonth, monthKey, parseISO, shiftMonth, todayISO } from './dates.js'
import {
  DISCRETIONARY_CATEGORIES,
  ESSENTIAL_CATEGORIES,
  EXPENSE_CATEGORIES,
  categoryMeta
} from './budgetCategories.js'

export const INCOME_FREQUENCIES = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'semi_monthly', label: 'Twice a month' },
  { value: 'biweekly', label: 'Every two weeks' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'irregular', label: 'Irregular (monthly average)' }
]

export const BILL_FREQUENCIES = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'daily', label: 'Daily' }
]

export const UNUSUAL_INCREASE_RATIO = 1.3
export const MIN_UNUSUAL_DELTA = 50
export const NEAR_BUDGET_RATIO = 0.85

function num(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function sumTransactions(transactions, type) {
  return roundMoney(
    (transactions || [])
      .filter(item => item.type === type)
      .reduce((total, item) => total + num(item.amount), 0)
  )
}

export function normalizeMonthlyIncome(profile) {
  const value = Math.max(0, num(profile?.monthly_income))
  switch (profile?.income_frequency) {
    case 'semi_monthly':
      return roundMoney(value * 2)
    case 'biweekly':
      return roundMoney((value * 26) / 12)
    case 'weekly':
      return roundMoney((value * 52) / 12)
    case 'yearly':
      return roundMoney(value / 12)
    case 'monthly':
    case 'irregular':
    default:
      return roundMoney(value)
  }
}

export function normalizeMonthlyAmount(amount, frequency) {
  const value = Math.max(0, num(amount))
  switch (frequency) {
    case 'daily':
      return roundMoney((value * 365) / 12)
    case 'weekly':
      return roundMoney((value * 52) / 12)
    case 'quarterly':
      return roundMoney(value / 3)
    case 'yearly':
      return roundMoney(value / 12)
    case 'monthly':
    default:
      return roundMoney(value)
  }
}

export function daysInMonth(month) {
  return parseISO(endOfMonth(`${month}-01`)).getDate()
}

export function monthDiff(fromMonth, toMonth) {
  const [fy, fm] = String(fromMonth).split('-').map(Number)
  const [ty, tm] = String(toMonth).split('-').map(Number)
  if (!fy || !fm || !ty || !tm) return 0
  return (ty - fy) * 12 + (tm - fm)
}

// Average monthly spend per category over completed months before `month`.
// Falls back to the target month itself when it is the only data available.
export function averageMonthlyByCategory(transactions = [], { month, lookbackMonths = 6 } = {}) {
  const windowMonths = Array.from({ length: lookbackMonths }, (_, index) => shiftMonth(month, -(index + 1)))
  const totalsByMonth = new Map()
  for (const tx of transactions) {
    if (tx.type !== 'expense') continue
    const key = monthKey(tx.transaction_date)
    if (!key) continue
    if (!totalsByMonth.has(key)) totalsByMonth.set(key, { total: 0, byCategory: new Map() })
    const entry = totalsByMonth.get(key)
    const amount = num(tx.amount)
    const category = tx.category || 'Other'
    entry.total += amount
    entry.byCategory.set(category, (entry.byCategory.get(category) || 0) + amount)
  }

  let months = windowMonths.filter(key => (totalsByMonth.get(key)?.total || 0) > 0)
  let usedTargetMonthFallback = false
  if (!months.length && (totalsByMonth.get(month)?.total || 0) > 0) {
    months = [month]
    usedTargetMonthFallback = true
  }

  const byCategory = {}
  let totalAverage = 0
  if (months.length) {
    for (const category of allKnownCategories(month ? transactions : [])) {
      let sum = 0
      for (const key of months) sum += totalsByMonth.get(key)?.byCategory.get(category) || 0
      byCategory[category] = roundMoney(sum / months.length)
    }
    totalAverage = roundMoney(months.reduce((sum, key) => sum + (totalsByMonth.get(key)?.total || 0), 0) / months.length)
  } else {
    for (const category of EXPENSE_CATEGORIES) byCategory[category] = 0
  }

  return {
    byCategory,
    totalAverage,
    monthsWithData: months.length,
    monthsUsed: months,
    usedTargetMonthFallback
  }
}

function allKnownCategories(transactions = []) {
  const set = new Set(EXPENSE_CATEGORIES)
  for (const tx of transactions) {
    if (tx.type === 'expense' && tx.category) set.add(tx.category)
  }
  return [...set]
}

export function budgetStatus(spent, budget) {
  const s = num(spent)
  const b = num(budget)
  if (b <= 0) return s > 0 ? 'unbudgeted' : 'unset'
  if (s > b) return 'over'
  if (s >= b * NEAR_BUDGET_RATIO) return 'near'
  return 'on_track'
}

// Analyses a month of spending using only recorded transactions.
export function analyzeSpending({ transactions = [], month, today = todayISO() } = {}) {
  const monthTx = transactions.filter(tx => monthKey(tx.transaction_date) === month)
  const expenseTx = monthTx.filter(tx => tx.type === 'expense')
  const income = sumTransactions(monthTx, 'income')
  const expenses = sumTransactions(monthTx, 'expense')
  const totalDays = daysInMonth(month)
  const todayMonth = monthKey(today)
  const daysElapsed = month === todayMonth
    ? clamp(Number(today.slice(8, 10)), 1, totalDays)
    : month < todayMonth ? totalDays : 0
  const dailyAverage = daysElapsed > 0 ? roundMoney(expenses / daysElapsed) : 0
  const weeklyAverage = roundMoney(dailyAverage * 7)

  const prevMonths = [shiftMonth(month, -1), shiftMonth(month, -2), shiftMonth(month, -3)]
  const prevTotals = prevMonths.map(key => ({
    month: key,
    total: sumTransactions(transactions.filter(tx => monthKey(tx.transaction_date) === key), 'expense'),
    byCategory: groupExpensesByCategory(transactions.filter(tx => monthKey(tx.transaction_date) === key))
  }))
  const priorMonthsWithData = prevTotals.filter(item => item.total > 0).length
  const trailingAverage = priorMonthsWithData
    ? roundMoney(prevTotals.reduce((sum, item) => sum + item.total, 0) / priorMonthsWithData)
    : null
  const previousMonthTotal = prevTotals[0].total

  const currentByCategory = groupExpensesByCategory(expenseTx)
  const categories = allKnownCategories(transactions)
    .map(category => {
      const amount = roundMoney(currentByCategory.get(category) || 0)
      const count = expenseTx.filter(tx => (tx.category || 'Other') === category).length
      const prevAmount = roundMoney(prevTotals[0].byCategory.get(category) || 0)
      const trailingCategoryAverage = priorMonthsWithData
        ? roundMoney(prevTotals.reduce((sum, item) => sum + (item.byCategory.get(category) || 0), 0) / priorMonthsWithData)
        : null
      const changeAmount = roundMoney(amount - prevAmount)
      const changePercent = prevAmount > 0 ? roundMoney((changeAmount / prevAmount) * 100) : null
      const isUnusual = Boolean(
        trailingCategoryAverage !== null &&
        trailingCategoryAverage > 0 &&
        amount > trailingCategoryAverage * UNUSUAL_INCREASE_RATIO &&
        amount - trailingCategoryAverage >= MIN_UNUSUAL_DELTA
      )
      const isNewSpend = Boolean(priorMonthsWithData > 0 && amount > 0 && (trailingCategoryAverage || 0) === 0)
      return {
        category,
        meta: categoryMeta(category),
        amount,
        count,
        share: expenses > 0 ? roundMoney((amount / expenses) * 100) : 0,
        previousAmount: prevAmount,
        changeAmount,
        changePercent,
        trailingAverage: trailingCategoryAverage,
        isUnusual,
        isNewSpend
      }
    })

  const topCategories = [...categories].filter(item => item.amount > 0).sort((a, b) => b.amount - a.amount)
  const unusual = categories.filter(item => item.isUnusual).sort((a, b) => b.changeAmount - a.changeAmount)

  return {
    month,
    today,
    hasTransactions: monthTx.length > 0,
    hasExpenseHistory: transactions.some(tx => tx.type === 'expense' && num(tx.amount) > 0),
    transactionCount: monthTx.length,
    income,
    expenses,
    balance: roundMoney(income - expenses),
    savingsRate: income > 0 ? roundMoney(((income - expenses) / income) * 100) : 0,
    daysInMonth: totalDays,
    daysElapsed,
    remainingDays: Math.max(0, totalDays - daysElapsed),
    dailyAverage,
    weeklyAverage,
    previousMonth: {
      month: prevMonths[0],
      total: previousMonthTotal,
      changeAmount: roundMoney(expenses - previousMonthTotal),
      changePercent: previousMonthTotal > 0 ? roundMoney(((expenses - previousMonthTotal) / previousMonthTotal) * 100) : null
    },
    trailingAverage,
    monthsWithHistory: priorMonthsWithData,
    categories,
    topCategories,
    unusual,
    recurring: monthTx.filter(tx => Number(tx.is_recurring) === 1 && tx.next_date)
  }
}

function groupExpensesByCategory(transactions = []) {
  const map = new Map()
  for (const tx of transactions) {
    if (tx.type !== 'expense') continue
    const key = tx.category || 'Other'
    map.set(key, (map.get(key) || 0) + num(tx.amount))
  }
  return map
}

export function budgetLimitForMonth(budgets = [], month) {
  const monthBudgets = (budgets || []).filter(item => !month || !item.month || item.month === month)
  const overall = monthBudgets.find(item => item.category === 'Overall')
  if (overall) return roundMoney(num(overall.amount))
  return roundMoney(monthBudgets.reduce((sum, item) => sum + num(item.amount), 0))
}

// Forecasts month-end spending from recorded transactions and known bills.
// Every returned number is an estimate except `actualSpending`.
export function forecastMonth({
  transactions = [],
  month,
  today = todayISO(),
  budgets = [],
  bills = [],
  profile = null
} = {}) {
  const totalDays = daysInMonth(month)
  const todayMonth = monthKey(today)
  const monthStart = `${month}-01`
  const monthEnd = endOfMonth(monthStart)
  const monthTx = transactions.filter(tx => monthKey(tx.transaction_date) === month)
  const actualSpending = sumTransactions(monthTx, 'expense')
  const actualIncome = sumTransactions(monthTx, 'income')
  const budgetLimit = budgetLimitForMonth(budgets, month)
  const hasBudget = budgetLimit > 0
  const activeBills = (bills || []).filter(bill => bill.active === undefined || Number(bill.active) === 1)

  if (month < todayMonth) {
    const expectedOverspend = hasBudget ? roundMoney(Math.max(0, actualSpending - budgetLimit)) : 0
    return finalizeForecast({
      month, today, totalDays, daysElapsed: totalDays, remainingDays: 0,
      isCurrentMonth: false, isComplete: true, isProjection: false,
      actualSpending, actualIncome, projectedSpending: actualSpending, budgetLimit, hasBudget,
      expectedOverspend,
      expectedRemaining: hasBudget ? roundMoney(Math.max(0, budgetLimit - actualSpending)) : 0,
      dailyRate: totalDays > 0 ? roundMoney(actualSpending / totalDays) : 0,
      breakdown: { variableActual: actualSpending, runRateRemaining: 0, upcomingRecurring: 0, upcomingBills: [] },
      confidence: { level: 'high', score: 1, label: 'Actual', reasons: ['Month is complete — this is recorded spending.'] }
    })
  }

  if (month > todayMonth) {
    const average = averageMonthlyByCategory(transactions, { month, lookbackMonths: 6 })
    const recurringMonthly = roundMoney(activeBills.reduce(
      (sum, bill) => sum + normalizeMonthlyAmount(bill.amount, bill.frequency), 0
    ))
    const base = Math.max(average.totalAverage, recurringMonthly)
    const projectedSpending = roundMoney(base)
    const hasData = average.totalAverage > 0 || recurringMonthly > 0
    const confidence = hasData
      ? average.monthsWithData >= 3
        ? { level: 'medium', score: 0.5, label: 'Medium confidence', reasons: [`Based on ${average.monthsWithData} month(s) of history and active recurring bills.`] }
        : { level: 'low', score: 0.3, label: 'Low confidence', reasons: ['Limited history — treat this as a rough planning figure.'] }
      : { level: 'low', score: 0.1, label: 'No data yet', reasons: ['No spending history or recurring bills to base a forecast on.'] }
    const expectedOverspend = hasBudget ? roundMoney(Math.max(0, projectedSpending - budgetLimit)) : 0
    return finalizeForecast({
      month, today, totalDays, daysElapsed: 0, remainingDays: totalDays,
      isCurrentMonth: false, isComplete: false, isProjection: true,
      actualSpending: 0, actualIncome: 0, projectedSpending, budgetLimit, hasBudget,
      expectedOverspend,
      expectedRemaining: hasBudget ? roundMoney(Math.max(0, budgetLimit - projectedSpending)) : 0,
      dailyRate: 0,
      breakdown: { variableActual: 0, runRateRemaining: projectedSpending, upcomingRecurring: recurringMonthly, upcomingBills: [] },
      confidence
    })
  }

  const daysElapsed = clamp(Number(today.slice(8, 10)), 1, totalDays)
  const remainingDays = Math.max(0, totalDays - daysElapsed)

  // Separate flagged recurring transactions from day-to-day variable spending.
  const recurringSpent = roundMoney(monthTx
    .filter(tx => tx.type === 'expense' && (Number(tx.is_recurring) === 1 || tx.parent_id))
    .reduce((sum, tx) => sum + num(tx.amount), 0))
  const variableActual = roundMoney(Math.max(0, actualSpending - recurringSpent))
  const dailyRate = daysElapsed > 0 ? variableActual / daysElapsed : 0
  const runRateRemaining = roundMoney(dailyRate * remainingDays)

  // Upcoming bills due after today but still inside this month. Bills already paid
  // have had their next_due_date advanced, so they naturally drop out.
  const upcomingBills = activeBills
    .filter(bill => bill.next_due_date && bill.next_due_date > today && bill.next_due_date <= monthEnd)
  const upcomingBillTotal = roundMoney(upcomingBills.reduce((sum, bill) => sum + num(bill.amount), 0))

  // Existing recurring transactions whose next occurrence falls later this month.
  const billKeys = new Set(upcomingBills.map(billKey))
  const upcomingRecurringTx = transactions.filter(tx =>
    Number(tx.is_recurring) === 1 &&
    tx.type === 'expense' &&
    tx.next_date &&
    tx.next_date > today &&
    tx.next_date <= monthEnd &&
    !billKeys.has(`${tx.category}|${num(tx.amount).toFixed(2)}`)
  )
  const upcomingRecurringTxTotal = roundMoney(upcomingRecurringTx.reduce((sum, tx) => sum + num(tx.amount), 0))

  const projectedSpending = roundMoney(actualSpending + runRateRemaining + upcomingBillTotal + upcomingRecurringTxTotal)
  const expectedOverspend = hasBudget ? roundMoney(Math.max(0, projectedSpending - budgetLimit)) : 0
  const expectedRemaining = hasBudget ? roundMoney(Math.max(0, budgetLimit - projectedSpending)) : 0

  const history = averageMonthlyByCategory(transactions, { month, lookbackMonths: 3 })
  const reasons = []
  let score = 0.3
  if (daysElapsed >= 14) { score += 0.3; reasons.push('More than two weeks of this month is recorded.') }
  else if (daysElapsed >= 7) { score += 0.15; reasons.push('About a week of this month is recorded.') }
  else { reasons.push('Very early in the month — the projection can change quickly.') }
  if (history.monthsWithData >= 2) { score += 0.2; reasons.push(`${history.monthsWithData} previous months of history available.`) }
  else if (history.monthsWithData === 1) { score += 0.1; reasons.push('One previous month of history available.') }
  else { reasons.push('No previous months of history yet.') }
  if (upcomingBills.length || upcomingRecurringTx.length) reasons.push('Includes known upcoming recurring payments.')
  score = clamp(score, 0, 0.95)
  const level = score >= 0.7 ? 'high' : score >= 0.5 ? 'medium' : 'low'
  const confidence = {
    level,
    score: roundMoney(score),
    label: level === 'high' ? 'High confidence' : level === 'medium' ? 'Medium confidence' : 'Low confidence',
    reasons
  }

  return finalizeForecast({
    month, today, totalDays, daysElapsed, remainingDays,
    isCurrentMonth: true, isComplete: false, isProjection: true,
    actualSpending, actualIncome, projectedSpending, budgetLimit, hasBudget,
    expectedOverspend, expectedRemaining, dailyRate: roundMoney(dailyRate),
    breakdown: {
      variableActual,
      recurringSpent,
      runRateRemaining,
      upcomingRecurring: roundMoney(upcomingBillTotal + upcomingRecurringTxTotal),
      upcomingBills: upcomingBills.map(bill => ({
        id: bill.id,
        name: bill.name,
        amount: num(bill.amount),
        next_due_date: bill.next_due_date
      }))
    },
    confidence
  })
}

function billKey(bill) {
  return `${bill.category}|${num(bill.amount).toFixed(2)}`
}

function finalizeForecast(data) {
  return {
    ...data,
    isEstimate: data.isProjection,
    disclaimer: data.isProjection
      ? 'Projection only — future spending is not guaranteed.'
      : 'Recorded spending for a completed month.'
  }
}

export function generateBudgetPlan({
  profile = null,
  transactions = [],
  bills = [],
  goals = [],
  month,
  today = todayISO()
} = {}) {
  const income = normalizeMonthlyIncome(profile)
  const average = averageMonthlyByCategory(transactions, { month, lookbackMonths: 6 })
  const hasHistory = average.monthsWithData > 0
  const warnings = []
  const activeBills = (bills || []).filter(bill => bill.active === undefined || Number(bill.active) === 1)

  const recurringByCategory = {}
  for (const category of EXPENSE_CATEGORIES) recurringByCategory[category] = 0
  for (const bill of activeBills) {
    const category = EXPENSE_CATEGORIES.includes(bill.category) ? bill.category : 'Other'
    recurringByCategory[category] = roundMoney(
      (recurringByCategory[category] || 0) + normalizeMonthlyAmount(bill.amount, bill.frequency)
    )
  }
  const recurringTotal = roundMoney(Object.values(recurringByCategory).reduce((sum, value) => sum + value, 0))
  const fixedFromProfile = Math.max(0, num(profile?.fixed_monthly_expenses))
  const billsFloor = Math.max(fixedFromProfile, recurringTotal)

  const emptyAllocations = () => EXPENSE_CATEGORIES.map(category => ({
    category,
    amount: 0,
    essential: categoryMeta(category).essential,
    basis: 'none',
    historicalAvg: roundMoney(average.byCategory[category] || 0),
    recurringMonthly: roundMoney(recurringByCategory[category] || 0),
    explanation: 'Not allocated.'
  }))

  if (income <= 0) {
    return {
      ok: false,
      month,
      income: 0,
      incomeBasis: 'profile',
      essentialTotal: 0,
      discretionaryTotal: 0,
      savingsAllocation: 0,
      totalAllocated: 0,
      unallocated: 0,
      deficit: false,
      deficitAmount: 0,
      feasible: false,
      hasHistory,
      monthsWithHistory: average.monthsWithData,
      averageMonthlyExpenses: average.totalAverage,
      allocations: emptyAllocations(),
      warnings: ['Add your monthly income in your financial profile to generate a budget.'],
      reason: 'income_required'
    }
  }

  const allocationMap = new Map()
  for (const category of EXPENSE_CATEGORIES) {
    const meta = categoryMeta(category)
    const historicalAvg = roundMoney(average.byCategory[category] || 0)
    const recurringMonthly = roundMoney(recurringByCategory[category] || 0)
    let amount = 0
    let basis = 'none'
    let explanation = 'Not allocated.'

    if (meta.essential) {
      let floor = Math.max(historicalAvg, recurringMonthly)
      if (category === 'Bills') floor = Math.max(floor, billsFloor)
      amount = roundMoney(floor)
      if (amount > 0) {
        if (historicalAvg > 0 && recurringMonthly > 0) basis = 'history_recurring'
        else if (historicalAvg > 0) basis = 'history'
        else if (recurringMonthly > 0) basis = 'recurring'
        else if (category === 'Bills' && fixedFromProfile > 0) basis = 'fixed_expenses'
        else basis = 'recurring'
        explanation = buildEssentialExplanation(category, { historicalAvg, recurringMonthly, fixedFromProfile, billsFloor })
      } else {
        explanation = hasHistory
          ? 'No recorded spending or recurring bills yet.'
          : 'No spending history — left unallocated until you add records.'
      }
    }

    allocationMap.set(category, { category, amount, essential: meta.essential, basis, historicalAvg, recurringMonthly, explanation })
  }

  const essentialTotal = roundMoney(ESSENTIAL_CATEGORIES.reduce((sum, category) => sum + allocationMap.get(category).amount, 0))

  if (essentialTotal > income) {
    const deficitAmount = roundMoney(essentialTotal - income)
    warnings.push(`Essential costs (${formatPlain(essentialTotal)}) exceed your income (${formatPlain(income)}) by ${formatPlain(deficitAmount)}.`)
    if (recurringTotal > 0) warnings.push('Consider reviewing recurring bills or adding income before allocating to discretionary spending.')
    return buildPlanResult({
      ok: true, month, income, essentialTotal, discretionaryTotal: 0, savingsAllocation: 0,
      totalAllocated: essentialTotal, unallocated: roundMoney(income - essentialTotal),
      deficit: true, deficitAmount, feasible: false, hasHistory, monthsWithHistory: average.monthsWithData,
      averageMonthlyExpenses: average.totalAverage, allocations: allocationMap, warnings
    })
  }

  const remainingAfterEssentials = roundMoney(income - essentialTotal)

  // Savings: explicit monthly goal, then target-based, then goal contributions.
  const goalContributions = roundMoney((goals || [])
    .filter(goal => goal.active === undefined || Number(goal.active) === 1)
    .reduce((sum, goal) => sum + Math.max(0, num(goal.monthly_contribution)), 0))
  let desiredSavings = Math.max(0, num(profile?.monthly_savings_goal))
  if (desiredSavings <= 0 && num(profile?.savings_target) > 0 && profile?.savings_target_date) {
    const monthsLeft = monthDiff(month, monthKey(profile.savings_target_date))
    if (monthsLeft > 0) {
      const gap = Math.max(0, num(profile.savings_target) - Math.max(0, num(profile.existing_savings)))
      desiredSavings = roundMoney(gap / monthsLeft)
    }
  }
  desiredSavings = roundMoney(Math.max(desiredSavings, goalContributions))
  const savingsAllocation = roundMoney(Math.min(desiredSavings, remainingAfterEssentials))
  if (desiredSavings > savingsAllocation) {
    warnings.push(`Savings goal reduced to ${formatPlain(savingsAllocation)} to stay within income.`)
  }
  const discretionaryBudget = roundMoney(remainingAfterEssentials - savingsAllocation)

  // Discretionary categories: follow actual history; fall back to the user's own estimate.
  const historyDiscretionary = DISCRETIONARY_CATEGORIES.map(category => ({
    category,
    average: roundMoney(average.byCategory[category] || 0)
  }))
  const historyDiscretionaryTotal = roundMoney(historyDiscretionary.reduce((sum, item) => sum + item.average, 0))
  const estimatedVariable = Math.max(0, num(profile?.variable_expenses))

  if (discretionaryBudget > 0) {
    if (historyDiscretionaryTotal > 0) {
      const scale = Math.min(1, discretionaryBudget / historyDiscretionaryTotal)
      if (scale < 1) warnings.push('Discretionary budgets were scaled down to fit within your income.')
      for (const item of historyDiscretionary) {
        const allocation = allocationMap.get(item.category)
        allocation.amount = roundMoney(item.average * scale)
        allocation.basis = scale < 1 ? 'history_scaled' : 'history'
        allocation.explanation = scale < 1
          ? `Your recent average was ${formatPlain(item.average)}; scaled to fit your remaining budget.`
          : `Based on your recent monthly average of ${formatPlain(item.average)}.`
      }
    } else if (estimatedVariable > 0) {
      const other = allocationMap.get('Other')
      other.amount = roundMoney(Math.min(estimatedVariable, discretionaryBudget))
      other.basis = 'estimate'
      other.explanation = `Based on the variable expenses estimate of ${formatPlain(estimatedVariable)} in your profile.`
      if (estimatedVariable > discretionaryBudget) warnings.push('Estimated variable expenses were capped by your remaining budget.')
    } else {
      warnings.push('No spending history in discretionary categories yet — those amounts are left unallocated.')
    }
  }

  const allocations = EXPENSE_CATEGORIES.map(category => allocationMap.get(category))
  const discretionaryTotal = roundMoney(DISCRETIONARY_CATEGORIES.reduce((sum, category) => sum + allocationMap.get(category).amount, 0))
  const totalAllocated = roundMoney(essentialTotal + savingsAllocation + discretionaryTotal)

  if (!hasHistory) {
    warnings.push('No spending history yet — your plan only covers fixed obligations and savings until you record expenses.')
  }

  return buildPlanResult({
    ok: true, month, income, essentialTotal, discretionaryTotal, savingsAllocation,
    totalAllocated, unallocated: roundMoney(income - totalAllocated),
    deficit: false, deficitAmount: 0, feasible: true, hasHistory, monthsWithHistory: average.monthsWithData,
    averageMonthlyExpenses: average.totalAverage, allocations, warnings
  })
}

function buildEssentialExplanation(category, { historicalAvg, recurringMonthly, fixedFromProfile, billsFloor }) {
  if (category === 'Bills' && fixedFromProfile > 0 && fixedFromProfile >= recurringMonthly && fixedFromProfile >= historicalAvg) {
    return `Uses your fixed monthly expenses of ${formatPlain(fixedFromProfile)} for bills and rent.`
  }
  if (historicalAvg > 0 && recurringMonthly > 0) {
    return `Higher of your recent average (${formatPlain(historicalAvg)}) and recurring bills (${formatPlain(recurringMonthly)}).`
  }
  if (recurringMonthly > 0) return `Based on recurring bills totaling ${formatPlain(recurringMonthly)} a month.`
  if (historicalAvg > 0) return `Based on your recent monthly average of ${formatPlain(historicalAvg)}.`
  return `Based on fixed obligations of ${formatPlain(billsFloor)} a month.`
}

function buildPlanResult({
  ok, month, income, essentialTotal, discretionaryTotal, savingsAllocation,
  totalAllocated, unallocated, deficit, deficitAmount, feasible, hasHistory,
  monthsWithHistory, averageMonthlyExpenses, allocations, warnings
}) {
  const list = Array.isArray(allocations)
    ? allocations
    : EXPENSE_CATEGORIES.map(category => allocations.get(category))
  return {
    ok,
    month,
    income: roundMoney(income),
    incomeBasis: 'profile',
    essentialTotal: roundMoney(essentialTotal),
    discretionaryTotal: roundMoney(discretionaryTotal),
    savingsAllocation: roundMoney(savingsAllocation),
    totalAllocated: roundMoney(totalAllocated),
    unallocated: roundMoney(unallocated),
    deficit: Boolean(deficit),
    deficitAmount: roundMoney(deficitAmount),
    feasible: Boolean(feasible),
    hasHistory: Boolean(hasHistory),
    monthsWithHistory,
    averageMonthlyExpenses: roundMoney(averageMonthlyExpenses),
    allocations: list.map(item => ({ ...item, amount: roundMoney(item.amount) })),
    warnings: [...warnings]
  }
}

export function categorySummaries({ month, budgets = [], transactions = [], plan = null } = {}) {
  const monthBudgets = budgets.filter(item => item.month === month)
  const monthExpenses = transactions.filter(tx => tx.type === 'expense' && monthKey(tx.transaction_date) === month)
  const spentByCategory = new Map()
  for (const tx of monthExpenses) {
    const key = tx.category || 'Other'
    spentByCategory.set(key, (spentByCategory.get(key) || 0) + num(tx.amount))
  }
  const budgetByCategory = new Map()
  let overallBudget = 0
  for (const budget of monthBudgets) {
    if (budget.category === 'Overall') overallBudget = num(budget.amount)
    else budgetByCategory.set(budget.category, num(budget.amount))
  }

  const planByCategory = new Map()
  if (plan?.allocations) {
    for (const allocation of plan.allocations) planByCategory.set(allocation.category, allocation)
  }

  const totalBudget = overallBudget > 0
    ? overallBudget
    : roundMoney([...budgetByCategory.values()].reduce((sum, value) => sum + value, 0))

  const categories = EXPENSE_CATEGORIES.map(category => {
    const meta = categoryMeta(category)
    const budget = roundMoney(budgetByCategory.get(category) || 0)
    const spent = roundMoney(spentByCategory.get(category) || 0)
    const planAllocation = planByCategory.get(category) || null
    return {
      category,
      essential: meta.essential,
      color: meta.color,
      icon: meta.icon,
      budget,
      spent,
      remaining: roundMoney(budget - spent),
      utilization: budget > 0 ? roundMoney((spent / budget) * 100) : 0,
      utilizationPercent: budget > 0 ? roundMoney((spent / budget) * 100) : 0,
      status: budgetStatus(spent, budget),
      hasPlanAllocation: Boolean(planAllocation && planAllocation.amount > 0),
      planned: planAllocation ? roundMoney(planAllocation.amount) : 0
    }
  })

  const totalSpent = roundMoney(categories.reduce((sum, item) => sum + item.spent, 0))
  return {
    month,
    categories,
    totalBudget,
    totalSpent,
    remaining: roundMoney(totalBudget - totalSpent),
    utilization: totalBudget > 0 ? roundMoney((totalSpent / totalBudget) * 100) : 0
  }
}

export function savingsProgressFor(profile = null, savingsGoals = []) {
  const existingSavings = Math.max(0, num(profile?.existing_savings))
  const target = Math.max(0, num(profile?.savings_target))
  const goalsTarget = roundMoney((savingsGoals || []).reduce((sum, goal) => sum + num(goal.target_amount), 0))
  const goalsSaved = roundMoney((savingsGoals || []).reduce((sum, goal) => sum + num(goal.current_amount), 0))
  const effectiveTarget = target > 0 ? target : goalsTarget
  const effectiveSaved = target > 0 ? existingSavings : goalsSaved
  const percent = effectiveTarget > 0 ? clamp((effectiveSaved / effectiveTarget) * 100, 0, 100) : 0
  return {
    target: roundMoney(effectiveTarget),
    saved: roundMoney(effectiveSaved),
    percent: roundMoney(percent),
    remaining: roundMoney(Math.max(0, effectiveTarget - effectiveSaved)),
    source: target > 0 ? 'profile' : goalsTarget > 0 ? 'goals' : 'none'
  }
}

export function formatPlain(value) {
  const amount = roundMoney(num(value))
  try {
    return `PHP ${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  } catch {
    return `PHP ${amount.toFixed(2)}`
  }
}

export function upcomingBills({ bills = [], today = todayISO(), days = 14 } = {}) {
  const cutoff = addDays(today, days)
  return (bills || [])
    .filter(bill => Number(bill.active ?? 1) === 1 && bill.next_due_date)
    .filter(bill => {
      const date = String(bill.next_due_date).slice(0, 10)
      return date <= cutoff
    })
    .map(bill => {
      const date = String(bill.next_due_date).slice(0, 10)
      return {
        ...bill,
        dueDate: date,
        overdue: date < today,
        dueToday: date === today,
        daysUntil: Math.max(0, Math.round((parseISO(date).getTime() - parseISO(today).getTime()) / 86400000))
      }
    })
    .sort((a, b) => String(a.next_due_date).localeCompare(String(b.next_due_date)))
}
