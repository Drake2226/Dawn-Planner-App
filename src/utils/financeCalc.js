import { clamp, percent } from './format.js'
import { currencyExponent, fromMajor, normalizeCurrency, toMajor } from './money.js'

function txMinor(item, currency) {
  if (item && item.amount_minor !== null && item.amount_minor !== undefined && Number.isFinite(Number(item.amount_minor))) {
    return Number(item.amount_minor)
  }
  return fromMajor(Number(item?.amount) || 0, normalizeCurrency(item?.currency || currency))
}

function budgetMinor(budget, currency) {
  if (budget && budget.available_amount_minor !== undefined && budget.available_amount_minor !== null) {
    return Number(budget.available_amount_minor)
  }
  if (budget && budget.base_amount_minor !== null && budget.base_amount_minor !== undefined) {
    return Number(budget.base_amount_minor)
  }
  return fromMajor(Number(budget?.amount) || 0, normalizeCurrency(budget?.currency || currency))
}

function toDisplay(amountMinor, currency) {
  const exp = currencyExponent(currency)
  return exp === 0 ? Math.round(amountMinor) : Number((amountMinor / 10 ** exp).toFixed(exp))
}

export function sumMinorByType(transactions = [], type) {
  return transactions
    .filter(item => item.type === type)
    .reduce((total, item) => total + txMinor(item), 0)
}

export function sumByType(transactions = [], type, currency = 'PHP') {
  const code = normalizeCurrency(currency)
  return toDisplay(sumMinorByType(transactions, type), code)
}

export function calculateFinanceSummary(transactions = [], overallBudget = 0, currency = 'PHP') {
  const code = normalizeCurrency(currency)
  const incomeMinor = sumMinorByType(transactions, 'income')
  const expenseMinor = sumMinorByType(transactions, 'expense')
  const balanceMinor = incomeMinor - expenseMinor
  const budgetMinor = fromMajor(Number(overallBudget) || 0, code)
  const remainingMinor = budgetMinor - expenseMinor
  const budgetUsedPercent = budgetMinor > 0 ? (expenseMinor / budgetMinor) * 100 : 0
  const savingsRate = incomeMinor > 0 ? (balanceMinor / incomeMinor) * 100 : 0
  return {
    income: toDisplay(incomeMinor, code),
    expenses: toDisplay(expenseMinor, code),
    balance: toDisplay(balanceMinor, code),
    savings: toDisplay(balanceMinor, code),
    budget: toDisplay(budgetMinor, code),
    remainingBudget: toDisplay(remainingMinor, code),
    budgetUsedPercent,
    savingsRate,
    incomeMinor,
    expenseMinor,
    balanceMinor,
    budgetMinor
  }
}

function breakdownByType(transactions, type, currency) {
  const code = normalizeCurrency(currency)
  const rows = transactions.filter(item => item.type === type)
  const total = rows.reduce((sum, item) => sum + txMinor(item, code), 0)
  const grouped = new Map()
  for (const item of rows) {
    const key = item.category || 'Other'
    grouped.set(key, (grouped.get(key) || 0) + txMinor(item, code))
  }
  return [...grouped.entries()]
    .map(([category, minor]) => ({
      category,
      amount: toDisplay(minor, code),
      amountMinor: minor,
      percent: total > 0 ? (minor / total) * 100 : 0
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor)
}

export function expenseBreakdown(transactions = [], currency = 'PHP') {
  return breakdownByType(transactions, 'expense', currency)
}

export function incomeBreakdown(transactions = [], currency = 'PHP') {
  return breakdownByType(transactions, 'income', currency)
}

export function budgetProgress(budgets = [], transactions = [], currency = 'PHP') {
  const code = normalizeCurrency(currency)
  const expenseByCategory = new Map()
  let totalExpensesMinor = 0
  for (const item of transactions) {
    if (item.type !== 'expense') continue
    const minor = txMinor(item, code)
    totalExpensesMinor += minor
    const key = item.category || 'Other'
    expenseByCategory.set(key, (expenseByCategory.get(key) || 0) + minor)
  }

  return budgets
    .map(budget => {
      const isOverall = budget.category === 'Overall'
      const spentMinor = isOverall ? totalExpensesMinor : (expenseByCategory.get(budget.category) || 0)
      const amountMinor = budgetMinor(budget, code)
      return {
        ...budget,
        amount: toDisplay(amountMinor, code),
        amountMinor,
        spent: toDisplay(spentMinor, code),
        spentMinor,
        remaining: toDisplay(amountMinor - spentMinor, code),
        remainingMinor: amountMinor - spentMinor,
        usedPercent: amountMinor > 0 ? (spentMinor / amountMinor) * 100 : 0,
        isOverall
      }
    })
    .sort((a, b) => (a.isOverall === b.isOverall ? a.category.localeCompare(b.category) : a.isOverall ? -1 : 1))
}

export function overallBudgetFrom(budgets = []) {
  const overall = budgets.find(budget => budget.category === 'Overall')
  if (overall) return Number(overall.amount) || 0
  return budgets.reduce((total, budget) => total + (Number(budget.amount) || 0), 0)
}

export function savingsProgress(goal) {
  const target = Number(goal?.target_amount) || 0
  const current = Number(goal?.current_amount) || 0
  return {
    percent: target > 0 ? clamp((current / target) * 100, 0, 100) : 0,
    remaining: Math.max(0, Number((target - current).toFixed(2))),
    complete: target > 0 && current >= target
  }
}

export function expensePercentage(amount, totalExpenses) {
  return percent(amount, totalExpenses, 1)
}
