// Deterministic cash-flow forecast in integer minor units. The function is pure:
// callers pass already-converted reporting-currency amounts and record lists.
import { addDays, addMonths, isValidISO } from './dates.js'
import { monthlyEquivalentMinor, mulDivRound } from './money.js'
import { generateOccurrences, nextOccurrence } from './financeRecurrence.js'
import { simulateDebtPayoff } from './amortization.js'

export const FORECAST_LABELS = ['actual', 'confirmed', 'estimated']

function clampDay(year, monthIndex, day) {
  const last = new Date(year, monthIndex + 1, 0).getDate()
  return Math.min(Math.max(1, Number(day) || 1), last)
}

function iso(year, monthIndex, day) {
  const d = new Date(year, monthIndex, day, 12)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Monthly dates anchored to a day-of-month, starting on/after `fromIso`.
export function monthlyDates(dayOfMonth, fromIso, toIso, { limit = 240 } = {}) {
  const out = []
  if (!isValidISO(fromIso) || !isValidISO(toIso)) return out
  const [fy, fm] = fromIso.split('-').map(Number)
  let year = fy
  let month = fm - 1
  for (let i = 0; i < limit; i += 1) {
    const date = iso(year, month, clampDay(year, month, dayOfMonth))
    if (date > toIso) break
    if (date >= fromIso) out.push(date)
    month += 1
    if (month > 11) { month = 0; year += 1 }
  }
  return out
}

function firstOfMonthDates(todayIso, endIso) {
  const out = []
  if (!isValidISO(todayIso) || !isValidISO(endIso)) return out
  const [y, m] = todayIso.split('-').map(Number)
  let year = y
  let month = m - 1
  for (let i = 0; i < 240; i += 1) {
    const date = iso(year, month, 1)
    if (date > endIso) break
    // Include a partial current-month occurrence when today is mid-month.
    if (date >= todayIso || (year === y && month === m - 1)) {
      if (date >= todayIso) out.push({ date, full: true })
      else {
        const daysInMonth = new Date(year, month + 1, 0).getDate()
        const todayDay = Number(todayIso.slice(8, 10))
        const remaining = daysInMonth - todayDay + 1
        out.push({ date: todayIso, full: false, fractionDays: remaining, monthDays: daysInMonth })
      }
    }
    month += 1
    if (month > 11) { month = 0; year += 1 }
  }
  return out
}

// Builds the event list from raw records. Every amount is in the reporting
// currency's minor units. Labels: actual = already recorded future-dated
// transaction; confirmed = scheduled occurrence / recurring schedule;
// estimated = derived from history, averages, or projected debt minimums.
export function buildForecastEvents({
  today,
  horizonDays = 30,
  transactions = [],
  billOccurrences = [],
  subscriptionOccurrences = [],
  bills = [],
  subscriptions = [],
  debts = [],
  incomeOverrideMinor = null,
  historicalMonthlyIncomeMinor = 0,
  incomeDayOfMonth = 1,
  assumptions = {}
}) {
  const withConfirmed = assumptions.includeConfirmed !== false
  const withRecurring = assumptions.includeRecurring !== false
  const withBills = assumptions.includeBills !== false
  const withSubscriptions = assumptions.includeSubscriptions !== false
  const withDebtMinimums = assumptions.includeDebtMinimums !== false
  const discretionary = Math.max(0, Number(assumptions.discretionaryMonthlyMinor) || 0)
  const end = addDays(today, horizonDays)
  const events = []

  const pushEvent = event => {
    if (!event.date || event.date < today || event.date > end) return
    if (!event.amountMinor) return
    events.push(event)
  }

  // 1) Recorded future-dated manual transactions (actual)
  if (withConfirmed) {
    for (const tx of transactions) {
      if (!tx || tx.voided_at) continue
      if (tx.type !== 'income' && tx.type !== 'expense') continue
      if (tx.is_recurring && tx.recurrence && tx.recurrence !== 'none' && !tx.parent_id) continue
      if (tx.transaction_date <= today || tx.transaction_date > end) continue
      const amount = Math.abs(Number(tx.amount_minor) || 0)
      if (!amount) continue
      pushEvent({
        id: `tx:${tx.id}`,
        date: tx.transaction_date,
        amountMinor: tx.type === 'income' ? amount : -amount,
        kind: tx.type === 'income' ? 'income' : 'expense',
        label: 'actual',
        source: 'transaction',
        name: tx.note || tx.category || 'Transaction',
        category: tx.category || 'Other'
      })
    }
  }

  // 2) Scheduled recurring transactions (confirmed)
  let confirmedRecurringIncome = 0
  if (withRecurring && incomeOverrideMinor === null) {
    for (const tx of transactions) {
      if (!tx || tx.voided_at) continue
      if (tx.parent_id) continue
      if (Number(tx.is_recurring) !== 1 || !tx.recurrence || tx.recurrence === 'none') continue
      if (!isValidISO(tx.next_date)) continue
      let cursor = tx.next_date
      let guard = 0
      while (cursor && cursor <= end && guard < 400) {
        if (cursor >= today) {
          const amount = Math.abs(Number(tx.amount_minor) || 0)
          if (amount > 0) {
            const sign = tx.type === 'income' ? 1 : -1
            if (sign > 0) confirmedRecurringIncome += amount
            pushEvent({
              id: `rec:${tx.id}:${cursor}`,
              date: cursor,
              amountMinor: sign * amount,
              kind: sign > 0 ? 'income' : 'expense',
              label: 'confirmed',
              source: 'recurring_transaction',
              name: tx.note || tx.category || 'Recurring transaction',
              category: tx.category || 'Other'
            })
          }
        }
        cursor = advanceSimple(cursor, tx.recurrence)
        guard += 1
      }
    }
  }

  // 3) Income estimate from override or history (only when not already scheduled)
  if (withConfirmed) {
    if (incomeOverrideMinor !== null && incomeOverrideMinor !== undefined && Number(incomeOverrideMinor) > 0) {
      const monthly = Number(incomeOverrideMinor)
      for (const slot of firstOfMonthDates(today, end)) {
        const amount = slot.full ? monthly : mulDivRound(monthly, slot.fractionDays, slot.monthDays)
        pushEvent({
          id: `income-override:${slot.date}`,
          date: slot.date,
          amountMinor: amount,
          kind: 'income',
          label: 'estimated',
          source: 'income_override',
          name: 'Planned income',
          category: 'Income'
        })
      }
    } else if (confirmedRecurringIncome === 0 && Number(historicalMonthlyIncomeMinor) > 0) {
      const monthly = Number(historicalMonthlyIncomeMinor)
      for (const date of monthlyDates(incomeDayOfMonth, today, end)) {
        pushEvent({
          id: `income-history:${date}`,
          date,
          amountMinor: monthly,
          kind: 'income',
          label: 'estimated',
          source: 'income_history',
          name: 'Average income',
          category: 'Income'
        })
      }
    }
  }

  // 4) Bill occurrences (confirmed) plus estimated gaps
  if (withBills) {
    const seen = new Set()
    if (withConfirmed) {
      for (const occ of billOccurrences) {
        if (!occ || occ.status !== 'upcoming') continue
        if (!isValidISO(occ.occurrence_date)) continue
        const key = `${occ.bill_id}|${occ.occurrence_date}`
        if (seen.has(key)) continue
        seen.add(key)
        pushEvent({
          id: `bill-occ:${occ.id}`,
          date: occ.occurrence_date,
          amountMinor: -Math.abs(Number(occ.expected_amount_minor) || 0),
          kind: 'expense',
          label: 'confirmed',
          source: 'bill',
          name: occ.bill_name || 'Recurring bill',
          category: occ.bill_category || 'Bills'
        })
      }
    }
    for (const bill of bills) {
      if (!bill || Number(bill.active) !== 1 || Number(bill.archived) === 1) continue
      const anchor = isValidISO(bill.due_date) ? bill.due_date : bill.next_due_date
      if (!isValidISO(anchor)) continue
      const dates = generateOccurrences(anchor, bill.frequency || 'monthly', today, end, {
        intervalCount: bill.interval_count || 1,
        intervalUnit: bill.interval_unit || 'month',
        endDate: bill.end_date || null
      })
      for (const date of dates) {
        const key = `${bill.id}|${date}`
        if (seen.has(key)) continue
        seen.add(key)
        pushEvent({
          id: `bill-est:${bill.id}:${date}`,
          date,
          amountMinor: -Math.abs(Number(bill.amount_minor) || 0),
          kind: 'expense',
          label: 'estimated',
          source: 'bill',
          name: bill.name || 'Recurring bill',
          category: bill.category || 'Bills'
        })
      }
    }
  }

  // 5) Subscription occurrences (confirmed) plus estimated gaps
  if (withSubscriptions) {
    const seen = new Set()
    if (withConfirmed) {
      for (const occ of subscriptionOccurrences) {
        if (!occ || occ.status !== 'upcoming') continue
        if (!isValidISO(occ.occurrence_date)) continue
        const key = `${occ.subscription_id}|${occ.occurrence_date}`
        if (seen.has(key)) continue
        seen.add(key)
        pushEvent({
          id: `sub-occ:${occ.id}`,
          date: occ.occurrence_date,
          amountMinor: -Math.abs(Number(occ.expected_amount_minor) || 0),
          kind: 'expense',
          label: 'confirmed',
          source: 'subscription',
          name: occ.subscription_name || 'Subscription',
          category: occ.category || 'Bills'
        })
      }
    }
    for (const sub of subscriptions) {
      if (!sub || sub.status !== 'active') continue
      const anchor = sub.next_billing_date
      if (!isValidISO(anchor)) continue
      const dates = generateOccurrences(anchor, sub.billing_frequency || 'monthly', today, end, {
        intervalCount: sub.interval_count || 1,
        intervalUnit: sub.interval_unit || 'month'
      })
      for (const date of dates) {
        const key = `${sub.id}|${date}`
        if (seen.has(key)) continue
        seen.add(key)
        pushEvent({
          id: `sub-est:${sub.id}:${date}`,
          date,
          amountMinor: -Math.abs(Number(sub.amount_minor) || 0),
          kind: 'expense',
          label: 'estimated',
          source: 'subscription',
          name: sub.name || 'Subscription',
          category: sub.category || 'Bills'
        })
      }
    }
  }

  // 6) Debt minimum payments
  if (withDebtMinimums) {
    for (const debt of debts) {
      if (!debt || debt.status === 'archived' || debt.status === 'paid') continue
      if (Number(debt.current_balance_minor) <= 0) continue
      const minimumRaw = Number(debt.minimum_payment_minor) || 0
      if (minimumRaw <= 0) continue
      const monthly = monthlyEquivalentMinor(
        minimumRaw, debt.payment_frequency || 'monthly', debt.interval_count || 1, debt.interval_unit || 'month'
      )
      if (monthly <= 0) continue
      const payoff = simulateDebtPayoff({
        balanceMinor: Number(debt.current_balance_minor),
        annualRateBps: Number(debt.interest_rate_bps) || 0,
        monthlyPaymentMinor: monthly
      })
      const maxMonths = payoff.neverPaysOff ? 240 : Math.max(1, payoff.months)
      const dayAnchor = isValidISO(debt.due_date) ? debt.due_date : debt.start_date
      const dayOfMonth = Number(String(dayAnchor || today).slice(8, 10)) || 1
      const dates = monthlyDates(dayOfMonth, today, end).slice(0, maxMonths)
      for (const date of dates) {
        const confirmed = isValidISO(debt.due_date) && date === debt.due_date
        pushEvent({
          id: `debt:${debt.id}:${date}`,
          date,
          amountMinor: -monthly,
          kind: 'debt',
          label: confirmed && withConfirmed ? 'confirmed' : 'estimated',
          source: 'debt',
          name: debt.name || 'Debt payment',
          category: 'Debt'
        })
      }
    }
  }

  // 7) Discretionary monthly spending estimate
  if (discretionary > 0) {
    for (const slot of firstOfMonthDates(today, end)) {
      const amount = slot.full ? discretionary : mulDivRound(discretionary, slot.fractionDays, slot.monthDays)
      pushEvent({
        id: `discretionary:${slot.date}`,
        date: slot.date,
        amountMinor: -amount,
        kind: 'expense',
        label: 'estimated',
        source: 'discretionary',
        name: 'Everyday spending',
        category: 'Discretionary'
      })
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

function advanceSimple(dateIso, recurrence) {
  if (recurrence === 'daily') return addDays(dateIso, 1)
  if (recurrence === 'weekly') return addDays(dateIso, 7)
  if (recurrence === 'monthly') return addMonths(dateIso, 1)
  return null
}

// Projects balances day by day. `openingBalanceMinor` is the balance at the
// start of `today` (before today's scheduled events).
export function forecastCashFlow({
  today,
  horizonDays = 30,
  openingBalanceMinor = 0,
  events = [],
  bufferMinor = 0
}) {
  const days = Math.max(1, Math.min(3660, Number(horizonDays) || 30))
  const byDate = new Map()
  for (const event of events) {
    if (!isValidISO(event.date)) continue
    if (!byDate.has(event.date)) byDate.set(event.date, [])
    byDate.get(event.date).push(event)
  }
  let balance = Number(openingBalanceMinor) || 0
  let totalInflows = 0
  let totalOutflows = 0
  let lowestBalance = balance
  let lowestDate = today
  const daily = []
  const monthlyMap = new Map()

  for (let i = 0; i < days; i += 1) {
    const date = addDays(today, i)
    const dayEvents = (byDate.get(date) || []).slice()
    let inflow = 0
    let outflow = 0
    for (const event of dayEvents) {
      const amount = Number(event.amountMinor) || 0
      if (amount >= 0) { inflow += amount; totalInflows += amount } else { outflow += -amount; totalOutflows += -amount }
    }
    const net = inflow - outflow
    balance += net
    if (balance < lowestBalance) { lowestBalance = balance; lowestDate = date }
    daily.push({ date, inflowMinor: inflow, outflowMinor: outflow, netMinor: net, balanceMinor: balance, events: dayEvents })
    const monthKey = date.slice(0, 7)
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, { month: monthKey, inflowMinor: 0, outflowMinor: 0, netMinor: 0, closingBalanceMinor: balance })
    }
    const bucket = monthlyMap.get(monthKey)
    bucket.inflowMinor += inflow
    bucket.outflowMinor += outflow
    bucket.netMinor += net
    bucket.closingBalanceMinor = balance
  }

  const buffer = Math.max(0, Number(bufferMinor) || 0)
  const warnings = []
  const shortfallMinor = Math.max(0, buffer - lowestBalance)
  const isNegative = lowestBalance < 0
  const belowBuffer = buffer > 0 && lowestBalance < buffer
  if (isNegative) {
    warnings.push({ code: 'negative_balance', severity: 'high', date: lowestDate, amountMinor: -lowestBalance, message: `Projected balance falls to ${(lowestBalance / 100).toFixed(2)} on ${lowestDate}.` })
  } else if (belowBuffer) {
    warnings.push({ code: 'below_buffer', severity: 'medium', date: lowestDate, amountMinor: buffer - lowestBalance, message: `Projected balance dips below your buffer on ${lowestDate}.` })
  }

  return {
    today,
    horizonDays: days,
    endDate: addDays(today, days - 1),
    openingBalanceMinor: Number(openingBalanceMinor) || 0,
    projectedEndMinor: balance,
    totalInflowsMinor: totalInflows,
    totalOutflowsMinor: totalOutflows,
    netChangeMinor: totalInflows - totalOutflows,
    lowestBalanceMinor: lowestBalance,
    lowestDate,
    bufferMinor: buffer,
    shortfallMinor,
    isNegative,
    belowBuffer,
    warnings,
    daily,
    monthly: [...monthlyMap.values()],
    events
  }
}

export function eventsByLabel(events = []) {
  const summary = { actual: { count: 0, amountMinor: 0 }, confirmed: { count: 0, amountMinor: 0 }, estimated: { count: 0, amountMinor: 0 } }
  for (const event of events) {
    const bucket = summary[event.label] || summary.estimated
    bucket.count += 1
    bucket.amountMinor += Number(event.amountMinor) || 0
  }
  return summary
}

export { nextOccurrence }
