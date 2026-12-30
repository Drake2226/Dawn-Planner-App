import * as budgetRepo from 'src/database/repositories/budgetRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { addDays, addMonths, addYears, isValidISO, todayISO } from 'src/utils/dates'
import { detectRecurringCandidates } from 'src/utils/recurringDetection'
import { BILL_FREQUENCIES } from 'src/utils/budgetEngine'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { roundMoney } from 'src/utils/format'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'

const FREQUENCY_VALUES = BILL_FREQUENCIES.map(item => item.value)

function uiRef() {
  return useUiStore(piniaInstance)
}

export function advanceBillDate(isoDate, frequency) {
  const base = isValidISO(isoDate) ? isoDate : todayISO()
  switch (frequency) {
    case 'daily': return addDays(base, 1)
    case 'weekly': return addDays(base, 7)
    case 'quarterly': return addMonths(base, 3)
    case 'yearly': return addYears(base, 1)
    case 'monthly':
    default: return addMonths(base, 1)
  }
}

export async function listBills() {
  return budgetRepo.listRecurringBills()
}

export async function getBill(id) {
  return budgetRepo.getRecurringBill(id)
}

export async function saveBill(form = {}, { id = null } = {}) {
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Bill name is required.')
  const amount = roundMoney(Number(form.amount))
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a bill amount greater than zero.')
  const frequency = FREQUENCY_VALUES.includes(form.frequency) ? form.frequency : 'monthly'
  const category = EXPENSE_CATEGORIES.includes(form.category) ? form.category : 'Bills'
  const nextDue = form.next_due_date || form.due_date
  if (!isValidISO(nextDue)) throw new Error('Choose a valid due date.')
  const provider = String(form.provider || '').trim()
  const notes = String(form.notes || '').trim()

  let billId = id
  if (id) {
    const existing = await budgetRepo.getRecurringBill(id)
    if (!existing) throw new Error('Recurring bill not found.')
    await budgetRepo.updateRecurringBill(id, {
      name,
      category,
      amount,
      provider,
      frequency,
      due_date: form.due_date || nextDue,
      next_due_date: nextDue,
      active: form.active === false || Number(form.active) === 0 ? 0 : 1,
      notes
    })
  } else {
    billId = await budgetRepo.createRecurringBill({
      name,
      category,
      amount,
      provider,
      frequency,
      due_date: form.due_date || nextDue,
      next_due_date: nextDue,
      active: form.active === false ? false : true,
      notes
    })
  }

  const bill = await budgetRepo.getRecurringBill(billId)
  try {
    await syncBillReminder(bill)
  } catch (error) {
    console.warn('[Dawn Planner] Bill reminder could not be scheduled:', error)
  }
  uiRef().notify(id ? 'Bill updated' : 'Recurring bill added')
  uiRef().bump()
  return bill
}

export async function toggleBillActive(id) {
  const bill = await budgetRepo.getRecurringBill(id)
  if (!bill) throw new Error('Recurring bill not found.')
  const nextActive = Number(bill.active) ? 0 : 1
  await budgetRepo.updateRecurringBill(id, { active: nextActive })
  const updated = await budgetRepo.getRecurringBill(id)
  try {
    await syncBillReminder(updated)
  } catch (error) {
    console.warn('[Dawn Planner] Bill reminder could not be updated:', error)
  }
  uiRef().notify(nextActive ? 'Bill resumed' : 'Bill paused', 'info')
  uiRef().bump()
  return updated
}

export async function deleteBill(id) {
  const bill = await budgetRepo.getRecurringBill(id)
  if (!bill) throw new Error('Recurring bill not found.')
  try {
    await cancelRecord('bill', id)
  } catch (error) {
    console.warn('[Dawn Planner] Bill reminder could not be cancelled:', error)
  }
  await budgetRepo.deleteRecurringBill(id)
  uiRef().notify('Recurring bill removed', 'info')
  uiRef().bump()
}

// Records a real expense transaction and advances the next due date.
export async function markBillPaid(id, { date = todayISO() } = {}) {
  const bill = await budgetRepo.getRecurringBill(id)
  if (!bill) throw new Error('Recurring bill not found.')
  if (!isValidISO(date)) throw new Error('Choose a valid payment date.')
  if (bill.last_paid_date === date) {
    throw new Error('This bill is already marked as paid for that date.')
  }

  const note = `Bill: ${bill.name}${bill.provider ? ` · ${bill.provider}` : ''}`
  await financeRepo.createTransaction({
    type: 'expense',
    amount: Number(bill.amount),
    category: bill.category || 'Bills',
    note: note.slice(0, 160),
    transaction_date: date,
    is_recurring: 0,
    recurrence: 'none',
    next_date: null
  })

  let next = advanceBillDate(bill.next_due_date || date, bill.frequency)
  let guard = 0
  while (next <= date && guard < 400) {
    next = advanceBillDate(next, bill.frequency)
    guard += 1
  }
  await budgetRepo.updateRecurringBill(id, { last_paid_date: date, next_due_date: next })
  const updated = await budgetRepo.getRecurringBill(id)
  try {
    await syncBillReminder(updated)
  } catch (error) {
    console.warn('[Dawn Planner] Bill reminder could not be rescheduled:', error)
  }
  uiRef().notify(`${bill.name} marked as paid`)
  uiRef().bump()
  return updated
}

export async function syncBillReminder(bill) {
  if (!bill) return
  if (Number(bill.active) !== 1 || !bill.next_due_date || bill.next_due_date < todayISO()) {
    await cancelRecord('bill', bill.id)
    return null
  }
  // Bill reminders are saved without interrupting saves or startup with a
  // permission prompt; they activate once notification permission is granted.
  return scheduleNotification({
    module: 'bill',
    recordId: bill.id,
    title: `Bill due: ${bill.name}`,
    body: `PHP ${Number(bill.amount).toFixed(2)} is due today${bill.provider ? ` · ${bill.provider}` : ''}.`,
    at: `${bill.next_due_date}T09:00`,
    repeatRule: 'none',
    requestPermission: false
  })
}

// Re-schedules reminders for every active bill; safe to call at startup.
export async function syncBillReminders() {
  const bills = await budgetRepo.listRecurringBills()
  let scheduled = 0
  for (const bill of bills) {
    try {
      const result = await syncBillReminder(bill)
      if (result) scheduled += 1
    } catch (error) {
      console.warn('[Dawn Planner] Bill reminder sync failed:', error)
    }
  }
  return scheduled
}

// Looks for recurring payment patterns in the last 12 months of expenses.
export async function getBillSuggestions(today = todayISO()) {
  const start = addMonths(today, -12)
  const [transactions, bills] = await Promise.all([
    financeRepo.getTransactionsInRange(start, today, 'expense'),
    budgetRepo.listRecurringBills()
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
