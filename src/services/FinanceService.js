import { runExclusive, transaction } from 'src/database/connection'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { advanceByRecurrence, isValidISO, todayISO } from 'src/utils/dates'
import { budgetProgress, calculateFinanceSummary, expenseBreakdown, overallBudgetFrom } from 'src/utils/financeCalc'
import { fromMajor, normalizeCurrency, parseMoney } from 'src/utils/money'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { queueBudgetAutomation } from 'src/services/BudgetAutomation'
import { getEffectiveBudgets } from 'src/services/RolloverService'

const RECURRENCES = ['none', 'daily', 'weekly', 'monthly']
const LOCKED_SOURCE_TYPES = ['transfer', 'bill_payment', 'subscription_charge', 'debt_payment', 'receipt']

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function baseCurrency() {
  try {
    return normalizeCurrency(settingsRef().currency || 'PHP')
  } catch {
    return 'PHP'
  }
}

function moneyInputToMinor(value, currency) {
  if (typeof value === 'number') return fromMajor(value, currency)
  return parseMoney(value, currency)
}

function sourceLabel(sourceType) {
  switch (sourceType) {
    case 'transfer': return 'a transfer'
    case 'bill_payment': return 'a bill payment'
    case 'subscription_charge': return 'a subscription charge'
    case 'debt_payment': return 'a debt payment'
    case 'receipt': return 'a receipt'
    default: return 'another feature'
  }
}

// Creates any recurring transactions that became due since the last launch.
// Deterministic idempotency keys make retries and overlapping launches safe.
export async function processRecurringTransactions() {
  return runExclusive(async () => {
    const today = todayISO()
    const due = await financeRepo.getDueRecurringTransactions(today)
    let created = 0

    for (const source of due) {
      if (!source.next_date || !RECURRENCES.includes(source.recurrence) || source.recurrence === 'none') continue
      let guard = 0
      let nextDate = source.next_date
      while (nextDate && nextDate <= today && guard < 400) {
        const key = `rec:${source.id}:${nextDate}`
        await transaction(async () => {
          const existing = await accountRepo.findTransactionByIdempotencyKey(key)
          if (!existing) {
            await financeRepo.createTransaction({
              type: source.type,
              amount_minor: Number(source.amount_minor ?? fromMajor(source.amount, source.currency || baseCurrency())),
              currency: source.currency || baseCurrency(),
              account_id: source.account_id ?? null,
              category: source.category,
              note: source.note,
              transaction_date: nextDate,
              is_recurring: 0,
              recurrence: 'none',
              next_date: null,
              parent_id: source.id,
              source_type: 'recurring',
              source_id: source.id,
              idempotency_key: key
            })
            created += 1
          }
          await financeRepo.updateRecurringNextDate(source.id, advanceByRecurrence(nextDate, source.recurrence))
        })
        nextDate = advanceByRecurrence(nextDate, source.recurrence)
        guard += 1
      }
    }
    return created
  })
}

export async function saveTransaction(form, { id = null, idempotencyKey = null } = {}) {
  return runExclusive(async () => {
    const existing = id ? await financeRepo.getTransaction(id) : null
    if (id && !existing) throw new Error('Transaction not found.')
    if (existing && LOCKED_SOURCE_TYPES.includes(existing.source_type)) {
      throw new Error(`This entry comes from ${sourceLabel(existing.source_type)}. Manage it from that feature instead.`)
    }
    if (!existing && idempotencyKey) {
      const duplicate = await accountRepo.findTransactionByIdempotencyKey(idempotencyKey)
      if (duplicate) return duplicate.id
    }

    const type = form.type === 'income' ? 'income' : 'expense'
    let account = null
    if (form.account_id) {
      account = await accountRepo.getAccount(Number(form.account_id))
      if (!account) throw new Error('Account not found.')
      if (Number(account.is_active) !== 1) throw new Error('Choose an active account.')
    }
    const currency = normalizeCurrency(account?.currency || form.currency || existing?.currency || baseCurrency())
    const rawAmount = typeof form.amount === 'number'
      ? fromMajor(form.amount, currency)
      : parseMoney(form.amount, currency)
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) throw new Error('Enter an amount greater than zero.')
    const date = form.transaction_date || existing?.transaction_date || todayISO()
    if (!isValidISO(date)) throw new Error('Choose a valid transaction date.')
    const category = String(form.category || '').trim()
    if (!category) throw new Error('Choose a category.')

    const recurrence = RECURRENCES.includes(form.recurrence) ? form.recurrence : 'none'
    const isRecurring = Boolean(form.is_recurring) && recurrence !== 'none'
    const nextDate = isRecurring ? advanceByRecurrence(date, recurrence) : null

    const payload = {
      type,
      amount: rawAmount / 10 ** (currency === 'JPY' ? 0 : 2),
      amount_minor: rawAmount,
      currency,
      account_id: account ? account.id : null,
      category,
      note: String(form.note ?? '').trim(),
      transaction_date: date,
      is_recurring: isRecurring ? 1 : 0,
      recurrence: isRecurring ? recurrence : 'none',
      next_date: nextDate
    }

    if (account && !Number(account.overdraft_allowed) && type === 'expense') {
      let available = await accountRepo.getAccountBalance(account.id, date)
      if (existing && existing.account_id === account.id && existing.type === 'expense' && existing.transaction_date <= date) {
        available += Number(existing.amount_minor || 0)
      }
      if (available < rawAmount) {
        throw new Error(`This expense would overdraw ${account.name}.`)
      }
    }

    let txId
    if (existing) {
      await financeRepo.updateTransaction(id, payload)
      txId = id
    } else {
      txId = await financeRepo.createTransaction({
        ...payload,
        source_type: 'manual',
        idempotency_key: idempotencyKey
      })
    }

    if (account) {
      await accountRepo.writeAudit('transaction', txId, existing ? 'updated' : 'created', payload.note || category, {
        amount_minor: rawAmount, currency, account_id: account.id
      })
    }

    if (!existing && !form.parent_id) {
      await trackActivity({
        activityType: 'finance_transaction_created',
        sourceType: 'transaction',
        sourceId: txId,
        title: `Transaction: ${payload.category || type}`
      })
      if (settingsRef().gamification) await evaluateAchievements()
    }

    uiRef().notify(existing ? 'Transaction updated' : type === 'income' ? 'Income recorded' : 'Expense recorded')
    uiRef().bump()
    queueBudgetAutomation()
    return txId
  })
}

export async function deleteTransactionById(id) {
  return runExclusive(async () => {
    const existing = await financeRepo.getTransaction(id)
    if (!existing) return
    if (LOCKED_SOURCE_TYPES.includes(existing.source_type)) {
      throw new Error(`This entry comes from ${sourceLabel(existing.source_type)}. Reverse it from that feature instead.`)
    }
    await financeRepo.deleteTransaction(id)
    await revokeActivity({
      activityType: 'finance_transaction_created',
      sourceType: 'transaction',
      sourceId: id
    })
    await accountRepo.writeAudit('transaction', id, 'deleted', existing.note || existing.category, {
      amount_minor: existing.amount_minor ?? null, type: existing.type
    })
    uiRef().notify('Transaction deleted', 'info')
    uiRef().bump()
    queueBudgetAutomation()
  })
}

export async function saveBudget(category, month, amount, options = {}) {
  const cleanCategory = String(category || '').trim()
  if (!cleanCategory) throw new Error('Choose a budget category.')
  if (!/^\d{4}-\d{2}$/.test(String(month || '')) && !/^custom:/.test(String(month || ''))) {
    throw new Error('Choose a valid budget month.')
  }
  const currency = normalizeCurrency(options.currency || baseCurrency())
  const minor = typeof amount === 'number' ? fromMajor(amount, currency) : parseMoney(amount, currency)
  if (!Number.isFinite(minor) || minor <= 0) throw new Error('Enter a budget greater than zero.')
  await runExclusive(async () => {
    await financeRepo.upsertBudget(cleanCategory, month, 0, { amount_minor: minor, currency })
  })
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
  const target = Math.round((Number(form.target_amount) || 0) * 100) / 100
  if (!Number.isFinite(target) || target <= 0) throw new Error('Target amount must be greater than zero.')
  const current = Math.round((Number(form.current_amount) || 0) * 100) / 100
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
  const amount = Math.round((Number(delta) || 0) * 100) / 100
  if (!Number.isFinite(amount) || amount === 0) return goal
  const next = Math.max(0, Math.round((Number(goal.current_amount) + amount) * 100) / 100)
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
  const currency = baseCurrency()
  const start = `${month}-01`
  const end = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0, 12)
  const endISO = `${month}-${String(end.getDate()).padStart(2, '0')}`
  const [transactions, budgets, savingsGoals] = await Promise.all([
    financeRepo.getTransactionsInRange(start, endISO),
    getEffectiveBudgets(month),
    financeRepo.listSavingsGoals()
  ])
  const overallBudget = overallBudgetFrom(budgets)
  const summary = calculateFinanceSummary(transactions, overallBudget, currency)
  return {
    transactions,
    budgets,
    budgetRows: budgetProgress(budgets, transactions, currency),
    summary,
    breakdown: expenseBreakdown(transactions, currency),
    savingsGoals,
    currency
  }
}
