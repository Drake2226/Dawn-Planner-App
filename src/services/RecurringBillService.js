import { runExclusive, transaction } from 'src/database/connection'
import * as billRepo from 'src/database/repositories/billRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { addDays, addMonths, isValidISO, todayISO } from 'src/utils/dates'
import { detectRecurringCandidates } from 'src/utils/recurringDetection'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { formatMoney, monthlyEquivalentMinor, normalizeCurrency, parseMoney, toMajor } from 'src/utils/money'
import {
  FINANCE_FREQUENCIES,
  FINANCE_FREQUENCY_VALUES,
  generateOccurrences,
  nextOccurrence
} from 'src/utils/financeRecurrence'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'

export const BILL_FREQUENCY_OPTIONS = FINANCE_FREQUENCIES
const REMINDER_HORIZON_MONTHS = 12

function uiRef() { return useUiStore(piniaInstance) }

export function advanceBillDate(isoDate, frequency, options = {}) {
  const base = isValidISO(isoDate) ? isoDate : todayISO()
  return nextOccurrence(base, frequency || 'monthly', base, {
    intervalCount: options.intervalCount || 1,
    intervalUnit: options.intervalUnit || 'month'
  }) || base
}

export async function listBills(options = {}) {
  return billRepo.listBills(options)
}

export async function getBill(id) {
  return billRepo.getBill(id)
}

function billAnchor(bill) {
  return isValidISO(bill.due_date) ? bill.due_date : bill.next_due_date
}

async function materializeBillOccurrences(bill, { horizonMonths = REMINDER_HORIZON_MONTHS } = {}) {
  if (!bill || Number(bill.active) !== 1 || Number(bill.archived) === 1) return 0
  const start = bill.next_due_date
  const to = addMonths(todayISO(), horizonMonths)
  const dates = generateOccurrences(billAnchor(bill), bill.frequency, start, to, {
    intervalCount: bill.interval_count || 1,
    intervalUnit: bill.interval_unit || 'month',
    endDate: bill.end_date || null,
    limit: 400
  })
  for (const date of dates) {
    await billRepo.upsertOccurrence(bill.id, date, Number(bill.amount_minor || 0), 'upcoming')
  }
  return dates.length
}

export async function generateBillOccurrences(billId = null, options = {}) {
  return runExclusive(async () => {
    let total = 0
    if (billId) {
      const bill = await billRepo.getBill(billId)
      if (bill) total += await materializeBillOccurrences(bill, options)
      return total
    }
    const bills = await billRepo.listBills({ activeOnly: true })
    for (const bill of bills) total += await materializeBillOccurrences(bill, options)
    return total
  })
}

export async function saveBill(form = {}, { id = null } = {}) {
  return runExclusive(async () => {
    const name = String(form.name || '').trim()
    if (!name) throw new Error('Bill name is required.')
    let account = null
    if (form.account_id) {
      account = await accountRepo.getAccount(Number(form.account_id))
      if (!account) throw new Error('Linked account not found.')
    }
    const currency = normalizeCurrency(form.currency || account?.currency || 'PHP')
    if (account && account.currency !== currency) throw new Error('Linked account must use the bill currency.')
    const amountMinor = parseMoney(form.amount, currency)
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) throw new Error('Enter a bill amount greater than zero.')
    const frequency = FINANCE_FREQUENCY_VALUES.includes(form.frequency) ? form.frequency : 'monthly'
    const intervalCount = Math.max(1, Number(form.interval_count) || 1)
    const intervalUnit = ['day', 'week', 'month', 'year'].includes(form.interval_unit) ? form.interval_unit : 'month'
    const category = EXPENSE_CATEGORIES.includes(form.category) ? form.category : 'Bills'
    const nextDue = form.next_due_date || form.due_date
    if (!isValidISO(nextDue)) throw new Error('Choose a valid due date.')
    const dueDate = form.due_date && isValidISO(form.due_date) ? form.due_date : nextDue
    if (form.end_date && (!isValidISO(form.end_date) || form.end_date < nextDue)) {
      throw new Error('End date must be on or after the next due date.')
    }
    const amountType = form.amount_type === 'variable' ? 'variable' : 'fixed'
    const payload = {
      name,
      category,
      amount: toMajor(amountMinor, currency),
      amount_minor: amountMinor,
      amount_type: amountType,
      currency,
      provider: String(form.provider || '').trim(),
      frequency,
      interval_count: intervalCount,
      interval_unit: intervalUnit,
      due_date: dueDate,
      next_due_date: nextDue,
      end_date: form.end_date || null,
      account_id: account?.id ?? null,
      autopay: form.autopay ? 1 : 0,
      reminder_days: Math.max(0, Math.min(30, Number(form.reminder_days) || 0)),
      reminder_enabled: form.reminder_enabled === false || Number(form.reminder_enabled) === 0 ? 0 : 1,
      active: form.active === false || Number(form.active) === 0 ? 0 : 1,
      notes: String(form.notes || '').trim()
    }

    let billId = id
    if (id) {
      const existing = await billRepo.getBill(id)
      if (!existing) throw new Error('Recurring bill not found.')
      await billRepo.updateBill(id, payload)
      const scheduleChanged = existing.frequency !== frequency || existing.interval_count !== intervalCount ||
        existing.interval_unit !== intervalUnit || existing.due_date !== dueDate || existing.next_due_date !== nextDue ||
        existing.end_date !== payload.end_date || Number(existing.active) !== payload.active
      if (scheduleChanged) await billRepo.deleteUpcomingOccurrences(id)
    } else {
      billId = await billRepo.createBill(payload)
    }
    const bill = await billRepo.getBill(billId)
    await materializeBillOccurrences(bill)
    await accountRepo.writeAudit('bill', billId, id ? 'updated' : 'created', name, { amount_minor: amountMinor, currency })
    try {
      await syncBillReminder(bill)
    } catch (error) {
      console.warn('[Dawn Planner] Bill reminder could not be scheduled:', error?.message || error)
    }
    uiRef().notify(id ? 'Bill updated' : 'Recurring bill added')
    uiRef().bump()
    return billRepo.getBill(billId)
  })
}

export async function toggleBillActive(id) {
  return runExclusive(async () => {
    const bill = await billRepo.getBill(id)
    if (!bill) throw new Error('Recurring bill not found.')
    const nextActive = Number(bill.active) ? 0 : 1
    await billRepo.updateBill(id, { active: nextActive })
    const updated = await billRepo.getBill(id)
    await accountRepo.writeAudit('bill', id, nextActive ? 'resumed' : 'paused', updated.name)
    try {
      await syncBillReminder(updated)
    } catch (error) {
      console.warn('[Dawn Planner] Bill reminder could not be updated:', error?.message || error)
    }
    uiRef().notify(nextActive ? 'Bill resumed' : 'Bill paused', 'info')
    uiRef().bump()
    return updated
  })
}

export async function deleteBill(id) {
  return runExclusive(async () => {
    const bill = await billRepo.getBill(id)
    if (!bill) throw new Error('Recurring bill not found.')
    const payments = await billRepo.paymentCount(id)
    if (payments > 0) throw new Error('This bill has payment history. Archive it instead of deleting.')
    try {
      await cancelRecord('bill', id)
    } catch (error) {
      console.warn('[Dawn Planner] Bill reminder could not be cancelled:', error?.message || error)
    }
    await billRepo.deleteBillRow(id)
    await accountRepo.writeAudit('bill', id, 'deleted', bill.name)
    uiRef().notify('Recurring bill removed', 'info')
    uiRef().bump()
  })
}

export async function archiveBill(id, archived = true) {
  return runExclusive(async () => {
    const bill = await billRepo.getBill(id)
    if (!bill) throw new Error('Recurring bill not found.')
    await billRepo.updateBill(id, { archived: archived ? 1 : 0, active: archived ? 0 : 1 })
    const updated = await billRepo.getBill(id)
    if (!archived) await materializeBillOccurrences(updated)
    try { await syncBillReminder(updated) } catch { /* reminder sync is best effort */ }
    await accountRepo.writeAudit('bill', id, archived ? 'archived' : 'restored', bill.name)
    uiRef().notify(archived ? 'Bill archived' : 'Bill restored', 'info')
    uiRef().bump()
    return updated
  })
}

// Records a real expense transaction and advances the schedule exactly once.
export async function markBillPaid(id, options = {}) {
  return runExclusive(async () => {
    const idempotencyKey = options.idempotencyKey || null
    if (idempotencyKey) {
      const duplicate = await billRepo.findPaymentByKey(idempotencyKey)
      if (duplicate) return billRepo.getBill(id)
    }
    const bill = await billRepo.getBill(id)
    if (!bill) throw new Error('Recurring bill not found.')
    if (Number(bill.archived) === 1) throw new Error('This bill is archived.')
    const paymentDate = options.date || todayISO()
    if (!isValidISO(paymentDate)) throw new Error('Choose a valid payment date.')
    const occurrenceDate = options.occurrence_date || (bill.next_due_date <= paymentDate ? bill.next_due_date : paymentDate)
    if (!isValidISO(occurrenceDate)) throw new Error('Choose a valid bill occurrence.')
    const currency = normalizeCurrency(bill.currency || 'PHP')
    const rawAmount = options.amount === undefined || options.amount === null || options.amount === ''
      ? Number(bill.amount_minor || 0)
      : parseMoney(options.amount, currency)
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) throw new Error('Enter the amount paid greater than zero.')
    let account = null
    if (options.account_id !== undefined && options.account_id !== null && options.account_id !== '') {
      account = await accountRepo.getAccount(Number(options.account_id), paymentDate)
      if (!account) throw new Error('Account not found.')
      if (Number(account.is_active) !== 1) throw new Error('Choose an active account.')
      if (account.currency !== currency) throw new Error('Choose an account in the bill currency.')
      if (!Number(account.overdraft_allowed)) {
        const available = await accountRepo.getAccountBalance(account.id, paymentDate)
        if (available < rawAmount) throw new Error(`Insufficient balance in ${account.name}.`)
      }
    }

    let paymentId = null
    await transaction(async () => {
      const occurrence = await billRepo.upsertOccurrence(
        id, occurrenceDate, rawAmount, 'upcoming'
      )
      const existingPayment = await billRepo.getPaymentByOccurrence(occurrence.id)
      if (existingPayment || occurrence.status === 'paid') {
        throw new Error('This bill occurrence is already marked as paid.')
      }
      const pId = await billRepo.createPaymentRow({
        bill_id: id,
        occurrence_id: occurrence.id,
        account_id: account?.id ?? null,
        payment_date: paymentDate,
        amount_minor: rawAmount,
        currency,
        idempotency_key: idempotencyKey,
        note: String(options.note || '').trim()
      })
      paymentId = pId
      let txId = null
      if (account) {
        txId = await financeRepo.createTransaction({
          type: 'expense',
          amount_minor: rawAmount,
          currency,
          account_id: account.id,
          source_type: 'bill_payment',
          source_id: pId,
          category: bill.category || 'Bills',
          note: `Bill: ${bill.name}${bill.provider ? ` · ${bill.provider}` : ''}`.slice(0, 160),
          transaction_date: paymentDate,
          idempotency_key: `billpay:${pId}`
        })
        await billRepo.updatePayment(pId, { transaction_id: txId })
      }
      await billRepo.updateOccurrence(occurrence.id, { status: 'paid', paid_at: new Date().toISOString() })

      const anchor = billAnchor(bill)
      let nextDue = nextOccurrence(anchor, bill.frequency, occurrenceDate, {
        intervalCount: bill.interval_count || 1,
        intervalUnit: bill.interval_unit || 'month'
      })
      // Skip dates that are already marked paid (out-of-order payments).
      let guard = 0
      while (nextDue && guard < 400) {
        const paidRow = await billRepo.getOccurrenceByDate(id, nextDue)
        if (!paidRow || paidRow.status !== 'paid') break
        nextDue = nextOccurrence(anchor, bill.frequency, nextDue, {
          intervalCount: bill.interval_count || 1,
          intervalUnit: bill.interval_unit || 'month'
        })
        guard += 1
      }
      const lastPaid = !bill.last_paid_date || paymentDate > bill.last_paid_date ? paymentDate : bill.last_paid_date
      const keepNext = bill.next_due_date && bill.next_due_date !== occurrenceDate && bill.next_due_date > nextDue
        ? bill.next_due_date
        : nextDue
      await billRepo.updateBill(id, { last_paid_date: lastPaid, next_due_date: keepNext || nextDue })
      await accountRepo.writeAudit('bill_payment', pId, 'created', `${bill.name} · ${occurrenceDate}`, {
        amount_minor: rawAmount, currency, account_id: account?.id ?? null
      })
    })

    const updated = await billRepo.getBill(id)
    const payment = paymentId ? await billRepo.getPayment(paymentId) : null
    if (payment?.transaction_id) {
      await accountRepo.writeAudit('transaction', payment.transaction_id, 'linked', `Bill payment #${paymentId}`, {
        amount_minor: payment.amount_minor, currency
      })
    }
    await materializeBillOccurrences(updated)
    try {
      await syncBillReminder(updated)
    } catch (error) {
      console.warn('[Dawn Planner] Bill reminder could not be rescheduled:', error?.message || error)
    }
    uiRef().notify(`${bill.name} marked as paid`)
    uiRef().bump()
    return updated
  })
}

export async function voidBillPayment(paymentId) {
  return runExclusive(async () => {
    const payment = await billRepo.getPayment(paymentId)
    if (!payment) throw new Error('Bill payment not found.')
    if (payment.voided_at) return payment
    await transaction(async () => {
      const now = new Date().toISOString()
      await billRepo.updatePayment(paymentId, { voided_at: now })
      if (payment.transaction_id) {
        await financeRepo.updateTransaction(payment.transaction_id, { voided_at: now })
      }
      const occurrence = await billRepo.getOccurrence(payment.occurrence_id)
      if (occurrence) await billRepo.updateOccurrence(occurrence.id, { status: 'upcoming', paid_at: null })
      const bill = await billRepo.getBill(payment.bill_id)
      if (bill && occurrence && bill.next_due_date > occurrence.occurrence_date) {
        await billRepo.updateBill(bill.id, { next_due_date: occurrence.occurrence_date })
      }
      await accountRepo.writeAudit('bill_payment', paymentId, 'voided', `Bill payment reversed`, {
        amount_minor: payment.amount_minor
      })
    })
    const bill = await billRepo.getBill(payment.bill_id)
    if (bill) {
      await materializeBillOccurrences(bill)
      try { await syncBillReminder(bill) } catch { /* best effort */ }
    }
    uiRef().notify('Bill payment reversed', 'info')
    uiRef().bump()
    return billRepo.getPayment(paymentId)
  })
}

export async function listBillPayments(billId) {
  return billRepo.listPayments(billId)
}

export async function listBillOccurrences(options = {}) {
  return billRepo.listOccurrences(options)
}

export async function syncBillReminder(bill) {
  if (!bill) return null
  if (Number(bill.active) !== 1 || Number(bill.archived) === 1 || Number(bill.reminder_enabled) === 0 || !bill.next_due_date) {
    await cancelRecord('bill', bill.id)
    return null
  }
  const remindDate = addDays(bill.next_due_date, -Math.max(0, Number(bill.reminder_days) || 0))
  const at = `${remindDate}T09:00`
  if (remindDate < todayISO()) {
    await cancelRecord('bill', bill.id)
    return null
  }
  return scheduleNotification({
    module: 'bill',
    recordId: bill.id,
    title: `Bill due: ${bill.name}`,
    body: `${formatMoney(bill.amount_minor, bill.currency || 'PHP')} is due ${bill.next_due_date}${bill.provider ? ` · ${bill.provider}` : ''}.`,
    at,
    repeatRule: 'none',
    requestPermission: false
  })
}

export async function syncBillReminders() {
  const bills = await billRepo.listBills({ activeOnly: true })
  let scheduled = 0
  for (const bill of bills) {
    try {
      const result = await syncBillReminder(bill)
      if (result) scheduled += 1
    } catch (error) {
      console.warn('[Dawn Planner] Bill reminder sync failed:', error?.message || error)
    }
  }
  return scheduled
}

export async function getBillSuggestions(today = todayISO()) {
  const start = addMonths(today, -12)
  const [transactions, bills] = await Promise.all([
    financeRepo.getTransactionsInRange(start, today, 'expense'),
    billRepo.listBills({ includeArchived: true })
  ])
  return detectRecurringCandidates({ transactions, existingBills: bills, today })
}

export async function createBillFromSuggestion(candidate) {
  if (!candidate) throw new Error('No suggestion selected.')
  return saveBill({
    name: candidate.name,
    category: candidate.category,
    amount: candidate.amount,
    frequency: candidate.frequency,
    next_due_date: candidate.nextPredictedDate,
    due_date: candidate.nextPredictedDate,
    notes: `Suggested from ${candidate.occurrences} recorded payments.`
  })
}

export async function getBillDashboard(today = todayISO()) {
  const bills = await billRepo.listBills()
  const occurrences = await billRepo.listOccurrences({ from: addMonths(today, -1), to: addMonths(today, 3), limit: 1000 })
  const dueToday = occurrences.filter(item => item.status === 'upcoming' && item.occurrence_date === today)
  const overdue = occurrences.filter(item => item.status === 'upcoming' && item.occurrence_date < today)
  const upcoming = occurrences.filter(item => item.status === 'upcoming' && item.occurrence_date > today)
  const paid = occurrences.filter(item => item.status === 'paid')
  const monthlyEstimate = bills.reduce((sum, bill) => sum + monthlyEquivalentMinor(
    bill.amount_minor, bill.frequency, bill.interval_count, bill.interval_unit
  ), 0)
  return { bills, occurrences, dueToday, overdue, upcoming, paid, monthlyEstimateMinor: monthlyEstimate }
}
