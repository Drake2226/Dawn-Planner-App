import { runExclusive, transaction } from 'src/database/connection'
import * as debtRepo from 'src/database/repositories/debtRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { isValidISO, todayISO } from 'src/utils/dates'
import { normalizeCurrency, parseMoney, parseRateBps, toMajor, monthlyEquivalentMinor } from 'src/utils/money'
import { comparePayoffStrategies, simulateDebtPayoff } from 'src/utils/amortization'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { convertMinor, reportingCurrency } from 'src/services/AccountService'

export const DEBT_CATEGORIES = [
  { value: 'personal_loan', label: 'Personal Loan' },
  { value: 'credit_card', label: 'Credit Card Debt' },
  { value: 'salary_loan', label: 'Salary Loan' },
  { value: 'home_loan', label: 'Home Loan' },
  { value: 'car_loan', label: 'Car Loan' },
  { value: 'student_loan', label: 'Student Loan' },
  { value: 'bnpl', label: 'Buy Now, Pay Later' },
  { value: 'other', label: 'Other Debt' }
]
const DEBT_CATEGORY_VALUES = DEBT_CATEGORIES.map(item => item.value)
export const DEBT_FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'custom']
export const INTEREST_METHODS = ['amortized', 'simple', 'revolving']

function uiRef() { return useUiStore(piniaInstance) }

function parseAmountField(value, currency, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback
  const minor = parseMoney(value, currency)
  if (!Number.isFinite(minor)) throw new Error('Enter a valid amount.')
  return minor
}

export async function listDebts(options = {}) {
  return debtRepo.listDebts(options)
}

export async function getDebt(id) {
  return debtRepo.getDebt(id)
}

export async function saveDebt(form = {}, { id = null } = {}) {
  return runExclusive(async () => {
    const name = String(form.name || '').trim()
    if (!name) throw new Error('Debt name is required.')
    const category = DEBT_CATEGORY_VALUES.includes(form.category) ? form.category : 'other'
    const currency = normalizeCurrency(form.currency)
    const original = parseAmountField(form.original_amount, currency)
    if (original < 0) throw new Error('Original amount cannot be negative.')
    let opening = parseAmountField(form.current_balance ?? form.opening_balance, currency, original)
    if (opening < 0) throw new Error('Outstanding balance cannot be negative.')
    const rate = form.interest_rate === undefined || form.interest_rate === '' ? 0 : parseRateBps(form.interest_rate)
    if (!Number.isFinite(rate) || rate < 0) throw new Error('Enter a valid interest rate.')
    const minimum = parseAmountField(form.minimum_payment, currency)
    if (minimum < 0) throw new Error('Minimum payment cannot be negative.')
    const frequency = DEBT_FREQUENCIES.includes(form.payment_frequency) ? form.payment_frequency : 'monthly'
    const intervalCount = Math.max(1, Number(form.interval_count) || 1)
    const intervalUnit = ['day', 'week', 'month', 'year'].includes(form.interval_unit) ? form.interval_unit : 'month'
    const startDate = form.start_date || todayISO()
    if (!isValidISO(startDate)) throw new Error('Choose a valid start date.')
    if (form.due_date && !isValidISO(form.due_date)) throw new Error('Choose a valid due date.')
    const method = INTEREST_METHODS.includes(form.interest_method) ? form.interest_method : 'amortized'
    const linkedAccountId = form.linked_account_id ? Number(form.linked_account_id) : null
    if (linkedAccountId) {
      const account = await accountRepo.getAccount(linkedAccountId)
      if (!account) throw new Error('Linked account not found.')
      if (account.currency !== currency) throw new Error('Linked account must use the same currency as the debt.')
    }

    const payload = {
      name,
      lender: String(form.lender || '').trim(),
      category,
      original_amount_minor: original,
      opening_balance_minor: opening,
      currency,
      interest_rate_bps: rate,
      interest_method: method,
      minimum_payment_minor: minimum,
      payment_frequency: frequency,
      interval_count: intervalCount,
      interval_unit: intervalUnit,
      start_date: startDate,
      due_date: form.due_date || null,
      expected_payoff_date: form.expected_payoff_date || null,
      linked_account_id: linkedAccountId,
      status: form.status === 'archived' ? 'archived' : (opening === 0 && id ? 'paid' : 'active'),
      notes: String(form.notes || '').trim()
    }

    let debtId = id
    if (id) {
      const existing = await debtRepo.getDebt(id)
      if (!existing) throw new Error('Debt not found.')
      const activity = await debtRepo.debtPaymentCount(id) + await debtRepo.debtAdjustmentCount(id)
      if (activity > 0) {
        // Preserve the original opening balance; record an explicit adjustment instead.
        const delta = opening - Number(existing.opening_balance_minor || 0)
        delete payload.opening_balance_minor
        await debtRepo.updateDebt(id, payload)
        if (delta !== 0) {
          const current = Number(existing.current_balance_minor || 0)
          if (current + delta < 0) throw new Error('Adjustment would make the outstanding balance negative.')
          await debtRepo.createAdjustment({
            debt_id: id, adjustment_date: todayISO(), amount_minor: delta,
            reason: 'Opening balance edit', note: ''
          })
        }
      } else {
        await debtRepo.updateDebt(id, payload)
      }
      await accountRepo.writeAudit('debt', id, 'updated', name, { currency })
    } else {
      debtId = await debtRepo.createDebt(payload)
      await accountRepo.writeAudit('debt', debtId, 'created', name, { currency, opening_balance_minor: opening })
    }
    uiRef().notify(id ? 'Debt updated' : 'Debt added')
    uiRef().bump()
    return debtRepo.getDebt(debtId)
  })
}

export async function setDebtStatus(id, status) {
  return runExclusive(async () => {
    const debt = await debtRepo.getDebt(id)
    if (!debt) throw new Error('Debt not found.')
    const next = status === 'archived' ? 'archived' : (Number(debt.current_balance_minor) === 0 ? 'paid' : 'active')
    await debtRepo.updateDebt(id, { status: next })
    await accountRepo.writeAudit('debt', id, 'status', `${debt.name}: ${next}`)
    uiRef().bump()
    return debtRepo.getDebt(id)
  })
}

export async function deleteDebtById(id) {
  return runExclusive(async () => {
    const debt = await debtRepo.getDebt(id)
    if (!debt) return
    const payments = await debtRepo.debtPaymentCount(id)
    const adjustments = await debtRepo.debtAdjustmentCount(id)
    if (payments > 0 || adjustments > 0) {
      throw new Error('This debt has payment history. Archive it instead of deleting.')
    }
    await debtRepo.deleteDebtRow(id)
    await accountRepo.writeAudit('debt', id, 'deleted', debt.name)
    uiRef().notify('Debt deleted', 'info')
    uiRef().bump()
  })
}

export async function recordDebtPayment(debtId, form = {}, { idempotencyKey = null } = {}) {
  return runExclusive(async () => {
    if (idempotencyKey) {
      const duplicate = await debtRepo.findPaymentByKey(idempotencyKey)
      if (duplicate) return duplicate
    }
    const debt = await debtRepo.getDebt(debtId)
    if (!debt) throw new Error('Debt not found.')
    if (debt.status === 'archived') throw new Error('This debt is archived.')
    const date = form.payment_date || todayISO()
    if (!isValidISO(date)) throw new Error('Choose a valid payment date.')
    const total = parseMoney(form.amount, debt.currency)
    if (!Number.isFinite(total) || total <= 0) throw new Error('Enter a payment greater than zero.')
    let principal
    let interest
    let fees
    if (form.principal === undefined && form.interest === undefined) {
      principal = total
      interest = 0
      fees = 0
    } else {
      principal = parseAmountField(form.principal, debt.currency)
      interest = parseAmountField(form.interest, debt.currency)
      fees = parseAmountField(form.fees, debt.currency)
    }
    if (principal < 0 || interest < 0 || fees < 0) throw new Error('Payment parts cannot be negative.')
    if (principal + interest + fees !== total) {
      throw new Error('Principal, interest and fees must add up to the payment total.')
    }
    const outstanding = Number(debt.current_balance_minor || 0)
    if (principal > outstanding) throw new Error('Principal cannot exceed the outstanding balance.')
    if (principal === 0 && outstanding > 0 && interest + fees === total) {
      throw new Error('None of this payment reduces the principal.')
    }

    let account = null
    if (form.account_id) {
      account = await accountRepo.getAccount(Number(form.account_id), date)
      if (!account) throw new Error('Account not found.')
      if (Number(account.is_active) !== 1) throw new Error('Choose an active account.')
      if (account.currency !== debt.currency) throw new Error('Choose an account in the same currency as the debt.')
      if (!Number(account.overdraft_allowed)) {
        const available = await accountRepo.getAccountBalance(account.id, date)
        if (available < total) throw new Error(`Insufficient balance in ${account.name}.`)
      }
    }
    const category = EXPENSE_CATEGORIES.includes(form.category) ? form.category : 'Other'

    const paymentId = await transaction(async () => {
      const id = await debtRepo.createPaymentRow({
        debt_id: debtId,
        account_id: account?.id ?? null,
        payment_date: date,
        total_minor: total,
        principal_minor: principal,
        interest_minor: interest,
        fees_minor: fees,
        currency: debt.currency,
        idempotency_key: idempotencyKey,
        note: String(form.note || '').trim()
      })
      if (account) {
        const txId = await financeRepo.createTransaction({
          type: 'expense',
          amount_minor: total,
          currency: debt.currency,
          account_id: account.id,
          source_type: 'debt_payment',
          source_id: id,
          category,
          note: `Debt payment: ${debt.name}${form.note ? ` · ${String(form.note).trim()}` : ''}`.slice(0, 160),
          transaction_date: date,
          idempotency_key: `debtpay:${id}`
        })
        await debtRepo.updatePayment(id, { transaction_id: txId })
      }
      const remaining = outstanding - principal
      if (remaining <= 0) await debtRepo.updateDebt(debtId, { status: 'paid' })
      await accountRepo.writeAudit('debt_payment', id, 'created', `${debt.name}: ${toMajor(total, debt.currency)}`, {
        principal_minor: principal, interest_minor: interest, account_id: account?.id ?? null
      })
      return id
    })

    uiRef().notify('Debt payment recorded')
    uiRef().bump()
    return debtRepo.getPayment(paymentId)
  })
}

export async function voidDebtPayment(paymentId) {
  return runExclusive(async () => {
    const payment = await debtRepo.getPayment(paymentId)
    if (!payment) throw new Error('Payment not found.')
    if (payment.voided_at) return payment
    await transaction(async () => {
      const now = new Date().toISOString()
      await debtRepo.updatePayment(paymentId, { voided_at: now })
      if (payment.transaction_id) {
        await financeRepo.updateTransaction(payment.transaction_id, { voided_at: now })
      }
      const debt = await debtRepo.getDebt(payment.debt_id)
      if (debt && debt.status === 'paid') await debtRepo.updateDebt(debt.id, { status: 'active' })
      await accountRepo.writeAudit('debt_payment', paymentId, 'voided', `Payment reversed for debt #${payment.debt_id}`, {
        principal_minor: payment.principal_minor
      })
    })
    uiRef().notify('Payment reversed', 'info')
    uiRef().bump()
    return debtRepo.getPayment(paymentId)
  })
}

export async function addDebtAdjustment(debtId, form = {}) {
  return runExclusive(async () => {
    const debt = await debtRepo.getDebt(debtId)
    if (!debt) throw new Error('Debt not found.')
    const date = form.adjustment_date || todayISO()
    if (!isValidISO(date)) throw new Error('Choose a valid adjustment date.')
    const raw = String(form.amount ?? '').trim()
    const amount = parseMoney(raw, debt.currency)
    if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter a non-zero adjustment.')
    if (Number(debt.current_balance_minor) + amount < 0) throw new Error('Adjustment would make the balance negative.')
    const id = await debtRepo.createAdjustment({
      debt_id: debtId, adjustment_date: date, amount_minor: amount,
      reason: String(form.reason || '').trim(), note: String(form.note || '').trim()
    })
    const remaining = Number(debt.current_balance_minor) + amount
    if (remaining === 0) await debtRepo.updateDebt(debtId, { status: 'paid' })
    else if (debt.status === 'paid') await debtRepo.updateDebt(debtId, { status: 'active' })
    await accountRepo.writeAudit('debt_adjustment', id, 'created', debt.name, { amount_minor: amount, reason: form.reason || '' })
    uiRef().notify('Debt balance adjusted')
    uiRef().bump()
    return debtRepo.getDebt(debtId)
  })
}

export async function listDebtPayments(debtId) {
  return debtRepo.listPayments(debtId)
}

export async function listDebtAdjustments(debtId) {
  return debtRepo.listAdjustments(debtId)
}

export function estimatePaymentSplit(debt, totalMinor) {
  const interest = Math.min(totalMinor, Math.round((Number(debt.current_balance_minor) * Number(debt.interest_rate_bps)) / 120000))
  return { interest_minor: interest, principal_minor: Math.max(0, totalMinor - interest) }
}

export function projectDebt(debt, extraMonthlyMinor = 0) {
  const payment = monthlyEquivalentMinor(
    debt.minimum_payment_minor, debt.payment_frequency, debt.interval_count, debt.interval_unit
  ) + Math.max(0, Number(extraMonthlyMinor) || 0)
  return {
    ...simulateDebtPayoff({
      balanceMinor: Number(debt.current_balance_minor || 0),
      annualRateBps: Number(debt.interest_rate_bps || 0),
      monthlyPaymentMinor: payment
    }),
    monthlyPaymentMinor: payment
  }
}

export async function getPayoffComparison({ extraMonthly = 0, extraMonthlyMinor = null } = {}) {
  const debts = await debtRepo.listDebts()
  const extra = extraMonthlyMinor !== null
    ? Number(extraMonthlyMinor)
    : Math.round((Number(extraMonthly) || 0) * 100)
  const items = debts
    .filter(debt => debt.status !== 'archived' && Number(debt.current_balance_minor) > 0)
    .map(debt => ({
      id: debt.id,
      name: debt.name,
      currency: debt.currency,
      balanceMinor: Number(debt.current_balance_minor),
      annualRateBps: Number(debt.interest_rate_bps || 0),
      minimumPaymentMinor: monthlyEquivalentMinor(
        debt.minimum_payment_minor, debt.payment_frequency, debt.interval_count, debt.interval_unit
      ),
      rawMinimumMinor: debt.minimum_payment_minor,
      paymentFrequency: debt.payment_frequency
    }))
  return { ...comparePayoffStrategies(items, { extraMonthlyMinor: extra }), debts: items, extraMonthlyMinor: extra }
}

export async function getDebtSummary() {
  const debts = await debtRepo.listDebts()
  const active = debts.filter(debt => debt.status === 'active')
  const today = todayISO()
  const monthEnd = `${today.slice(0, 7)}-31`
  const baseCurrency = reportingCurrency()
  const totalsByCurrency = {}
  const otherCurrencies = []
  let totalOutstanding = 0
  let totalOriginal = 0
  let totalPaid = 0
  let monthlyObligation = 0
  let overdue = 0
  let upcoming = 0
  for (const debt of active) {
    const currency = normalizeCurrency(debt.currency || baseCurrency)
    const balance = Number(debt.current_balance_minor || 0)
    totalsByCurrency[currency] = (totalsByCurrency[currency] || 0) + balance
    if (debt.due_date && debt.due_date < today) overdue += 1
    else if (debt.due_date && debt.due_date <= monthEnd) upcoming += 1
    const monthlyRaw = monthlyEquivalentMinor(
      debt.minimum_payment_minor, debt.payment_frequency, debt.interval_count, debt.interval_unit
    )
    if (currency !== baseCurrency) {
      otherCurrencies.push({ currency, amountMinor: totalsByCurrency[currency], debtCount: debts.filter(item => item.status === 'active' && normalizeCurrency(item.currency || baseCurrency) === currency).length })
    }
    const balanceConverted = await convertMinor(balance, currency, baseCurrency, today)
    const originalConverted = await convertMinor(Number(debt.original_amount_minor || 0), currency, baseCurrency, today)
    const paidConverted = await convertMinor(Number(debt.total_paid_minor || 0), currency, baseCurrency, today)
    const monthlyConverted = await convertMinor(monthlyRaw, currency, baseCurrency, today)
    if (balanceConverted.missingRate || originalConverted.missingRate || paidConverted.missingRate || monthlyConverted.missingRate) continue
    totalOutstanding += balanceConverted.amount_minor
    totalOriginal += originalConverted.amount_minor
    totalPaid += paidConverted.amount_minor
    monthlyObligation += monthlyConverted.amount_minor
  }
  return {
    debts,
    currency: baseCurrency,
    activeCount: active.length,
    totalsByCurrency,
    otherCurrencies,
    totalOutstandingMinor: totalOutstanding,
    totalOriginalMinor: totalOriginal,
    totalPaidMinor: totalPaid,
    monthlyObligationMinor: monthlyObligation,
    overdueCount: overdue,
    upcomingCount: upcoming
  }
}
