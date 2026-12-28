import { clamp, percent, roundMoney } from './format'

export function sumByType(transactions = [], type) {
  return roundMoney(
    transactions
      .filter(item => item.type === type)
      .reduce((total, item) => total + (Number(item.amount) || 0), 0)
  )
}

export function calculateFinanceSummary(transactions = [], overallBudget = 0) {
  const income = sumByType(transactions, 'income')
  const expenses = sumByType(transactions, 'expense')
  const balance = roundMoney(income - expenses)
  const savings = roundMoney(income - expenses)
  const budget = roundMoney(Number(overallBudget) || 0)
  const remainingBudget = roundMoney(budget - expenses)
  const budgetUsedPercent = budget > 0 ? (expenses / budget) * 100 : 0
  const savingsRate = income > 0 ? (savings / income) * 100 : 0
  return {
    income,
    expenses,
    balance,
    savings,
    budget,
    remainingBudget,
    budgetUsedPercent,
    savingsRate
  }
}

export function expenseBreakdown(transactions = []) {
  const expenses = transactions.filter(item => item.type === 'expense')
  const total = sumByType(expenses, 'expense')
  const grouped = new Map()
  for (const item of expenses) {
    const key = item.category || 'Other'
    grouped.set(key, roundMoney((grouped.get(key) || 0) + (Number(item.amount) || 0)))
  }
  return [...grouped.entries()]
    .map(([category, amount]) => ({
      category,
      amount,
      percent: total > 0 ? (amount / total) * 100 : 0
    }))
    .sort((a, b) => b.amount - a.amount)
}

export function incomeBreakdown(transactions = []) {
  const incomes = transactions.filter(item => item.type === 'income')
  const total = sumByType(incomes, 'income')
  const grouped = new Map()
  for (const item of incomes) {
    const key = item.category || 'Other'
    grouped.set(key, roundMoney((grouped.get(key) || 0) + (Number(item.amount) || 0)))
  }
  return [...grouped.entries()]
    .map(([category, amount]) => ({
      category,
      amount,
      percent: total > 0 ? (amount / total) * 100 : 0
    }))
    .sort((a, b) => b.amount - a.amount)
}

export function budgetProgress(budgets = [], transactions = []) {
  const expenseByCategory = new Map()
  for (const item of transactions) {
    if (item.type !== 'expense') continue
    const key = item.category || 'Other'
    expenseByCategory.set(key, roundMoney((expenseByCategory.get(key) || 0) + (Number(item.amount) || 0)))
  }
  const totalExpenses = sumByType(transactions, 'expense')

  return budgets
    .map(budget => {
      const isOverall = budget.category === 'Overall'
      const spent = isOverall ? totalExpenses : (expenseByCategory.get(budget.category) || 0)
      const amount = roundMoney(Number(budget.amount) || 0)
      return {
        ...budget,
        amount,
        spent,
        remaining: roundMoney(amount - spent),
        usedPercent: amount > 0 ? (spent / amount) * 100 : 0,
        isOverall
      }
    })
    .sort((a, b) => (a.isOverall === b.isOverall ? a.category.localeCompare(b.category) : a.isOverall ? -1 : 1))
}

export function overallBudgetFrom(budgets = []) {
  const overall = budgets.find(budget => budget.category === 'Overall')
  if (overall) return Number(overall.amount) || 0
  return roundMoney(budgets.reduce((total, budget) => total + (Number(budget.amount) || 0), 0))
}

export function savingsProgress(goal) {
  const target = Number(goal?.target_amount) || 0
  const current = Number(goal?.current_amount) || 0
  return {
    percent: target > 0 ? clamp((current / target) * 100, 0, 100) : 0,
    remaining: roundMoney(Math.max(0, target - current)),
    complete: target > 0 && current >= target
  }
}

export function expensePercentage(amount, totalExpenses) {
  return percent(amount, totalExpenses, 1)
}
