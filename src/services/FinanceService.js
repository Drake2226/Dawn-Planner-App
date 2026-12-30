import { transaction } from 'src/database/connection'
import * as financeRepo from 'src/database/repositories/financeRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { XP_REWARDS } from 'src/utils/gamification'
import { roundMoney } from 'src/utils/format'
import { advanceByRecurrence, isValidISO, todayISO } from 'src/utils/dates'
import { budgetProgress, calculateFinanceSummary, expenseBreakdown, overallBudgetFrom } from 'src/utils/financeCalc'
import { awardXp, evaluateAchievements } from 'src/services/GamificationService'
import { queueBudgetAutomation } from 'src/services/BudgetAutomation'

const RECURRENCES = ['none', 'daily', 'weekly', 'monthly']

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

// Creates any recurring transactions that became due since the last launch.
export async function processRecurringTransactions() {
  const today = todayISO()
  const due = await financeRepo.getDueRecurringTransactions(today)
  let created = 0

  for (const source of due) {
    if (!source.next_date || !RECURRENCES.includes(source.recurrence) || source.recurrence === 'none') continue
    let guard = 0
    let nextDate = source.next_date
    while (nextDate && nextDate <= today && guard < 400) {
      await transaction(async () => {
        await financeRepo.createTransaction({
          type: source.type,
          amount: source.amount,
          category: source.category,
          note: source.note,
          transaction_date: nextDate,
          is_recurring: 0,
          recurrence: 'none',
          next_date: null,
          parent_id: source.id
        })
        const following = advanceByRecurrence(nextDate, source.recurrence)
        await financeRepo.updateRecurringNextDate(source.id, following)
      })
      created += 1
      nextDate = advanceByRecurrence(nextDate, source.recurrence)
      guard += 1
    }
  }

  return created
}

export async function saveTransaction(form, { id = null } = {}) {
  const existing = id ? await financeRepo.getTransaction(id) : null
  if (id && !existing) throw new Error('Transaction not found.')

  const type = form.type === 'income' ? 'income' : 'expense'
  const amount = roundMoney(Number(form.amount))
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero.')
  const date = form.transaction_date || existing?.transaction_date || todayISO()
  if (!isValidISO(date)) throw new Error('Choose a valid transaction date.')
  const category = String(form.category || '').trim()
  if (!category) throw new Error('Choose a category.')

  const recurrence = RECURRENCES.includes(form.recurrence) ? form.recurrence : 'none'
  const isRecurring = Boolean(form.is_recurring) && recurrence !== 'none'
  const nextDate = isRecurring ? advanceByRecurrence(date, recurrence) : null

  const payload = {
    type,
    amount,
    category,
    note: String(form.note ?? '').trim(),
    transaction_date: date,
    is_recurring: isRecurring ? 1 : 0,
    recurrence: isRecurring ? recurrence : 'none',
    next_date: nextDate
  }

  let txId
  if (existing) {
    await financeRepo.updateTransaction(id, payload)
    txId = id
  } else {
    txId = await financeRepo.createTransaction(payload)
  }

  if (!existing && !form.parent_id && settingsRef().gamification) {
    await awardXp(XP_REWARDS.TRANSACTION)
    await evaluateAchievements()
  }

  uiRef().notify(existing ? 'Transaction updated' : type === 'income' ? 'Income recorded' : 'Expense recorded')
  uiRef().bump()
  queueBudgetAutomation()
  return txId
}

export async function deleteTransactionById(id) {
  await financeRepo.deleteTransaction(id)
  uiRef().notify('Transaction deleted', 'info')
  uiRef().bump()
  queueBudgetAutomation()
}

export async function saveBudget(category, month, amount) {
  const cleanCategory = String(category || '').trim()
  if (!cleanCategory) throw new Error('Choose a budget category.')
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('Choose a valid budget month.')
  const value = roundMoney(Number(amount))
  if (!Number.isFinite(value) || value <= 0) throw new Error('Enter a budget greater than zero.')
  await financeRepo.upsertBudget(cleanCategory, month, value)
  await evaluateAchievements()
  uiRef().notify(`${cleanCategory} budget saved`)
  uiRef().bump()
}

export async function deleteBudgetById(id) {
  await financeRepo.deleteBudget(id)
  uiRef().notify('Budget removed', 'info')
  uiRef().bump()
}

export async function saveSavingsGoal(form, { id = null } = {}) {
  const title = String(form.title || '').trim()
  if (!title) throw new Error('Savings goal title is required.')
  const target = roundMoney(Number(form.target_amount))
  if (!Number.isFinite(target) || target <= 0) throw new Error('Target amount must be greater than zero.')
  const current = roundMoney(Number(form.current_amount) || 0)
  if (current < 0) throw new Error('Saved amount cannot be negative.')
  const targetDate = form.target_date || null
  if (targetDate && !isValidISO(targetDate)) throw new Error('Choose a valid target date.')

  const payload = {
    title,
    target_amount: target,
    current_amount: current,
    target_date: targetDate,
    color: form.color || '#C9E1FA',
    icon: form.icon || 'piggy-bank',
    note: String(form.note ?? '').trim()
  }

  let goalId
  if (id) {
    const existing = await financeRepo.getSavingsGoal(id)
    if (!existing) throw new Error('Savings goal not found.')
    await financeRepo.updateSavingsGoal(id, payload)
    goalId = id
  } else {
    goalId = await financeRepo.createSavingsGoal(payload)
  }
  uiRef().notify(id ? 'Savings goal updated' : 'Savings goal added')
  uiRef().bump()
  return goalId
}

export async function addToSavings(id, delta) {
  const goal = await financeRepo.getSavingsGoal(id)
  if (!goal) throw new Error('Savings goal not found.')
  const amount = roundMoney(Number(delta))
  if (!Number.isFinite(amount) || amount === 0) return goal
  const next = roundMoney(Math.max(0, Number(goal.current_amount) + amount))
  await financeRepo.updateSavingsGoal(id, { current_amount: next })
  uiRef().notify(amount > 0 ? 'Added to savings' : 'Savings amount reduced', amount > 0 ? 'success' : 'info')
  uiRef().bump()
  return financeRepo.getSavingsGoal(id)
}

export async function deleteSavingsGoalById(id) {
  await financeRepo.deleteSavingsGoal(id)
  uiRef().notify('Savings goal deleted', 'info')
  uiRef().bump()
}

export async function getMonthFinance(month) {
  const start = `${month}-01`
  const end = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0, 12)
  const endISO = `${month}-${String(end.getDate()).padStart(2, '0')}`
  const [transactions, budgets, savingsGoals] = await Promise.all([
    financeRepo.getTransactionsInRange(start, endISO),
    financeRepo.getBudgetsForMonth(month),
    financeRepo.listSavingsGoals()
  ])
  const overallBudget = overallBudgetFrom(budgets)
  const summary = calculateFinanceSummary(transactions, overallBudget)
  return {
    transactions,
    budgets,
    budgetRows: budgetProgress(budgets, transactions),
    summary,
    breakdown: expenseBreakdown(transactions),
    savingsGoals
  }
}
