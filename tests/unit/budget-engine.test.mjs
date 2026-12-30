import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeSpending,
  budgetLimitForMonth,
  categorySummaries,
  forecastMonth,
  generateBudgetPlan,
  normalizeMonthlyAmount,
  normalizeMonthlyIncome,
  savingsProgressFor,
  upcomingBills
} from '../../src/utils/budgetEngine.js'

const profile = (overrides = {}) => ({
  monthly_income: 50000,
  income_frequency: 'monthly',
  existing_savings: 0,
  savings_target: 0,
  savings_target_date: null,
  monthly_savings_goal: 0,
  fixed_monthly_expenses: 0,
  variable_expenses: 0,
  ...overrides
})

const exp = (amount, category, date, extra = {}) => ({
  type: 'expense', amount, category, transaction_date: date, note: '', ...extra
})

test('normalizeMonthlyIncome converts each income frequency to a monthly figure', () => {
  assert.equal(normalizeMonthlyIncome({ monthly_income: 30000, income_frequency: 'monthly' }), 30000)
  assert.equal(normalizeMonthlyIncome({ monthly_income: 15000, income_frequency: 'semi_monthly' }), 30000)
  assert.equal(normalizeMonthlyIncome({ monthly_income: 12000, income_frequency: 'yearly' }), 1000)
  assert.equal(normalizeMonthlyIncome({ monthly_income: 1000, income_frequency: 'weekly' }), 4333.33)
  assert.equal(normalizeMonthlyIncome({ monthly_income: 13000, income_frequency: 'biweekly' }), 28166.67)
  assert.equal(normalizeMonthlyIncome(null), 0)
})

test('normalizeMonthlyAmount converts bill frequencies', () => {
  assert.equal(normalizeMonthlyAmount(1200, 'monthly'), 1200)
  assert.equal(normalizeMonthlyAmount(3600, 'quarterly'), 1200)
  assert.equal(normalizeMonthlyAmount(12000, 'yearly'), 1000)
  assert.equal(normalizeMonthlyAmount(300, 'weekly'), 1300)
  assert.equal(normalizeMonthlyAmount(50, 'daily'), 1520.83)
})

test('budget plan refuses to invent numbers when income is zero', () => {
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 0 }),
    month: '2026-12',
    today: '2026-12-10'
  })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'income_required')
  assert.equal(result.allocations.length, 8)
  assert.ok(result.allocations.every(item => item.amount === 0))
  assert.match(result.warnings[0], /income/i)
})

test('new user without expense history only gets fixed obligations and savings allocated', () => {
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 30000, monthly_savings_goal: 5000 }),
    bills: [{ id: 1, name: 'Rent', category: 'Bills', amount: 9000, frequency: 'monthly', active: 1 }],
    month: '2026-12',
    today: '2026-12-10'
  })
  const bills = result.allocations.find(item => item.category === 'Bills')
  const food = result.allocations.find(item => item.category === 'Food')
  assert.equal(result.ok, true)
  assert.equal(result.hasHistory, false)
  assert.equal(bills.amount, 9000)
  assert.equal(bills.basis, 'recurring')
  assert.equal(food.amount, 0)
  assert.equal(result.savingsAllocation, 5000)
  assert.equal(result.totalAllocated, 14000)
  assert.equal(result.unallocated, 16000)
  assert.equal(result.deficit, false)
  assert.ok(result.warnings.some(text => /no spending history/i.test(text)))
  // Discretionary categories must never be labelled essential in the proposal.
  const essentialFlags = Object.fromEntries(result.allocations.map(item => [item.category, item.essential]))
  assert.deepEqual(essentialFlags, {
    Food: true, Transport: true, Bills: true, Shopping: false,
    Health: true, Fun: false, Education: true, Other: false
  })
})

test('essential expenses exceeding income are reported as an explicit deficit', () => {
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 10000, monthly_savings_goal: 2000 }),
    transactions: [
      exp(8000, 'Food', '2026-11-05'),
      exp(6000, 'Bills', '2026-11-10')
    ],
    month: '2026-12',
    today: '2026-12-10'
  })
  assert.equal(result.deficit, true)
  assert.equal(result.feasible, false)
  assert.equal(result.essentialTotal, 14000)
  assert.equal(result.deficitAmount, 4000)
  assert.equal(result.savingsAllocation, 0)
  assert.equal(result.discretionaryTotal, 0)
  assert.equal(result.totalAllocated, 14000)
  assert.ok(result.warnings.some(text => /exceed your income/i.test(text)))
})

test('plan uses real history and never allocates more than income', () => {
  const transactions = [
    exp(10000, 'Food', '2026-11-04'),
    exp(3000, 'Transport', '2026-11-06'),
    exp(8000, 'Bills', '2026-11-08'),
    exp(4000, 'Shopping', '2026-11-10'),
    exp(2000, 'Fun', '2026-11-12'),
    exp(1000, 'Health', '2026-11-14'),
    exp(2000, 'Education', '2026-11-16'),
    exp(500, 'Other', '2026-11-18')
  ]
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 50000, monthly_savings_goal: 5000 }),
    transactions,
    month: '2026-12',
    today: '2026-12-10'
  })
  const by = Object.fromEntries(result.allocations.map(item => [item.category, item]))
  assert.equal(result.hasHistory, true)
  assert.equal(result.monthsWithHistory, 1)
  assert.equal(by.Food.amount, 10000)
  assert.equal(by.Bills.amount, 8000)
  assert.equal(by.Shopping.amount, 4000)
  assert.equal(by.Fun.amount, 2000)
  assert.equal(result.essentialTotal, 24000)
  assert.equal(result.savingsAllocation, 5000)
  assert.equal(result.discretionaryTotal, 6500)
  assert.equal(result.totalAllocated, 35500)
  assert.equal(result.unallocated, 14500)
  assert.ok(result.totalAllocated <= result.income)
})

test('discretionary budgets scale down proportionally when income is tight', () => {
  const transactions = [
    exp(10000, 'Food', '2026-11-04'),
    exp(5000, 'Bills', '2026-11-08'),
    exp(8000, 'Shopping', '2026-11-10'),
    exp(4000, 'Fun', '2026-11-12')
  ]
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 22000, monthly_savings_goal: 2000 }),
    transactions,
    month: '2026-12',
    today: '2026-12-10'
  })
  const by = Object.fromEntries(result.allocations.map(item => [item.category, item]))
  assert.equal(result.essentialTotal, 15000)
  assert.equal(result.discretionaryTotal, 5000)
  assert.equal(by.Shopping.amount, 3333.33)
  assert.equal(by.Fun.amount, 1666.67)
  assert.equal(by.Shopping.basis, 'history_scaled')
  assert.equal(result.totalAllocated, 22000)
  assert.equal(result.unallocated, 0)
  assert.ok(result.warnings.some(text => /scaled down/i.test(text)))
})

test('profile variable expense estimate is used when no discretionary history exists', () => {
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 30000, monthly_savings_goal: 3000, variable_expenses: 4000 }),
    month: '2026-12',
    today: '2026-12-10'
  })
  const other = result.allocations.find(item => item.category === 'Other')
  assert.equal(other.amount, 4000)
  assert.equal(other.basis, 'estimate')
})

test('fixed monthly expenses floor flows into Bills when no history exists', () => {
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 40000, fixed_monthly_expenses: 12000 }),
    month: '2026-12',
    today: '2026-12-10'
  })
  const bills = result.allocations.find(item => item.category === 'Bills')
  assert.equal(bills.amount, 12000)
  assert.equal(bills.basis, 'fixed_expenses')
})

test('goal contributions feed the savings allocation', () => {
  const result = generateBudgetPlan({
    profile: profile({ monthly_income: 30000 }),
    goals: [{ title: 'Tuition fund', monthly_contribution: 2500, active: 1 }],
    month: '2026-12',
    today: '2026-12-10'
  })
  assert.equal(result.savingsAllocation, 2500)
})

test('savings target with a date is divided across remaining months', () => {
  const result = generateBudgetPlan({
    profile: profile({
      monthly_income: 40000,
      existing_savings: 5000,
      savings_target: 35000,
      savings_target_date: '2027-06-30'
    }),
    month: '2026-12',
    today: '2026-12-10'
  })
  // 30000 gap over 6 months = 5000 / month
  assert.equal(result.savingsAllocation, 5000)
})

test('spending analysis computes averages, trends and unusual increases', () => {
  const transactions = [
    exp(2000, 'Food', '2026-09-05'),
    exp(2000, 'Food', '2026-10-05'),
    exp(2000, 'Food', '2026-11-05'),
    exp(6000, 'Food', '2026-12-04'),
    { type: 'income', amount: 20000, category: 'Salary', transaction_date: '2026-12-01' }
  ]
  const analysis = analyzeSpending({ transactions, month: '2026-12', today: '2026-12-10' })
  const food = analysis.categories.find(item => item.category === 'Food')
  assert.equal(analysis.income, 20000)
  assert.equal(analysis.expenses, 6000)
  assert.equal(analysis.balance, 14000)
  assert.equal(analysis.daysInMonth, 31)
  assert.equal(analysis.daysElapsed, 10)
  assert.equal(analysis.remainingDays, 21)
  assert.equal(analysis.dailyAverage, 600)
  assert.equal(analysis.weeklyAverage, 4200)
  assert.equal(analysis.previousMonth.total, 2000)
  assert.equal(analysis.previousMonth.changeAmount, 4000)
  assert.equal(food.trailingAverage, 2000)
  assert.equal(food.isUnusual, true)
  assert.equal(analysis.unusual.length, 1)
})

test('forecast uses run rate plus known upcoming bills for the current month', () => {
  const forecast = forecastMonth({
    month: '2026-12',
    today: '2026-12-10',
    transactions: [
      exp(3000, 'Food', '2026-12-02'),
      exp(1000, 'Transport', '2026-12-05')
    ],
    budgets: [{ month: '2026-12', category: 'Overall', amount: 10000 }],
    bills: [
      { id: 1, name: 'Internet', category: 'Bills', amount: 1500, frequency: 'monthly', active: 1, next_due_date: '2026-12-20' },
      { id: 2, name: 'Rent', category: 'Bills', amount: 8000, frequency: 'monthly', active: 1, next_due_date: '2027-01-01' }
    ]
  })
  assert.equal(forecast.isCurrentMonth, true)
  assert.equal(forecast.actualSpending, 4000)
  assert.equal(forecast.daysElapsed, 10)
  assert.equal(forecast.remainingDays, 21)
  assert.equal(forecast.dailyRate, 400)
  assert.equal(forecast.breakdown.runRateRemaining, 8400)
  assert.equal(forecast.breakdown.upcomingRecurring, 1500)
  assert.equal(forecast.projectedSpending, 13900)
  assert.equal(forecast.budgetLimit, 10000)
  assert.equal(forecast.expectedOverspend, 3900)
  assert.equal(forecast.isEstimate, true)
  assert.ok(['low', 'medium', 'high'].includes(forecast.confidence.level))
  assert.match(forecast.disclaimer, /not guaranteed/i)
})

test('forecast for a completed month reports actual spending with no projection', () => {
  const forecast = forecastMonth({
    month: '2026-11',
    today: '2026-12-10',
    transactions: [exp(5000, 'Food', '2026-11-03')],
    budgets: [{ month: '2026-11', category: 'Food', amount: 4000 }]
  })
  assert.equal(forecast.isComplete, true)
  assert.equal(forecast.isProjection, false)
  assert.equal(forecast.projectedSpending, 5000)
  assert.equal(forecast.expectedOverspend, 1000)
  assert.equal(forecast.confidence.label, 'Actual')
})

test('forecast for a future month is a labelled low/medium confidence estimate', () => {
  const forecast = forecastMonth({
    month: '2027-01',
    today: '2026-12-10',
    transactions: [exp(5000, 'Food', '2026-11-03'), exp(4000, 'Food', '2026-12-03')],
    budgets: [{ month: '2027-01', category: 'Overall', amount: 6000 }]
  })
  assert.equal(forecast.isProjection, true)
  assert.equal(forecast.projectedSpending, 4500)
  assert.ok(['low', 'medium'].includes(forecast.confidence.level))
  assert.equal(forecast.expectedOverspend, 0)
})

test('forecast handles months with no data safely', () => {
  const forecast = forecastMonth({ month: '2026-12', today: '2026-12-10' })
  assert.equal(forecast.projectedSpending, 0)
  assert.equal(forecast.hasBudget, false)
  assert.equal(forecast.expectedOverspend, 0)
})

test('budgetLimitForMonth prefers Overall and otherwise sums categories', () => {
  assert.equal(budgetLimitForMonth([{ category: 'Overall', amount: 9000 }, { category: 'Food', amount: 3000 }], '2026-12'), 9000)
  assert.equal(budgetLimitForMonth([{ category: 'Food', amount: 3000 }, { category: 'Bills', amount: 4000 }], '2026-12'), 7000)
  assert.equal(budgetLimitForMonth([], '2026-12'), 0)
})

test('category summaries classify over, near, on-track and unbudgeted categories', () => {
  const summary = categorySummaries({
    month: '2026-12',
    budgets: [
      { month: '2026-12', category: 'Food', amount: 5000 },
      { month: '2026-12', category: 'Transport', amount: 2000 },
      { month: '2026-12', category: 'Bills', amount: 3000 }
    ],
    transactions: [
      exp(6000, 'Food', '2026-12-02'),
      exp(1800, 'Transport', '2026-12-03'),
      exp(1000, 'Bills', '2026-12-04'),
      exp(700, 'Shopping', '2026-12-05')
    ]
  })
  const by = Object.fromEntries(summary.categories.map(item => [item.category, item]))
  assert.equal(summary.categories.length, 8)
  assert.equal(by.Food.status, 'over')
  assert.equal(by.Food.remaining, -1000)
  assert.equal(by.Food.utilization, 120)
  assert.equal(by.Transport.status, 'near')
  assert.equal(by.Bills.status, 'on_track')
  assert.equal(by.Shopping.status, 'unbudgeted')
  assert.equal(by.Health.status, 'unset')
  assert.equal(summary.totalBudget, 10000)
  assert.equal(summary.totalSpent, 9500)
})

test('savings progress falls back to savings goals when no profile target exists', () => {
  const fromGoals = savingsProgressFor(null, [{ target_amount: 1000, current_amount: 250 }])
  assert.equal(fromGoals.source, 'goals')
  assert.equal(fromGoals.percent, 25)
  const fromProfile = savingsProgressFor({ savings_target: 2000, existing_savings: 500 }, [])
  assert.equal(fromProfile.source, 'profile')
  assert.equal(fromProfile.remaining, 1500)
  const none = savingsProgressFor(null, [])
  assert.equal(none.source, 'none')
})

test('upcomingBills sorts by date and flags overdue and due-today bills', () => {
  const list = upcomingBills({
    today: '2026-12-10',
    days: 14,
    bills: [
      { id: 1, name: 'Late', amount: 100, active: 1, next_due_date: '2026-12-08' },
      { id: 2, name: 'Today', amount: 200, active: 1, next_due_date: '2026-12-10' },
      { id: 3, name: 'Soon', amount: 300, active: 1, next_due_date: '2026-12-15' },
      { id: 4, name: 'Far', amount: 400, active: 1, next_due_date: '2027-01-20' },
      { id: 5, name: 'Paused', amount: 500, active: 0, next_due_date: '2026-12-11' }
    ]
  })
  assert.deepEqual(list.map(item => item.name), ['Late', 'Today', 'Soon'])
  assert.equal(list[0].overdue, true)
  assert.equal(list[1].dueToday, true)
  assert.equal(list[2].daysUntil, 5)
})
