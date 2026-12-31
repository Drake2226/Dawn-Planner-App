import { runExclusive } from 'src/database/connection'
import * as forecastRepo from 'src/database/repositories/forecastRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import * as billRepo from 'src/database/repositories/billRepository'
import * as subRepo from 'src/database/repositories/subscriptionRepository'
import * as debtRepo from 'src/database/repositories/debtRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { addDays, todayISO } from 'src/utils/dates'
import { normalizeCurrency, parseMoney } from 'src/utils/money'
import { convertMinor, reportingCurrency } from 'src/services/AccountService'
import { buildForecastEvents, eventsByLabel, forecastCashFlow } from 'src/utils/cashflow'

function uiRef() { return useUiStore(piniaInstance) }

export const HORIZON_OPTIONS = [
  { value: 30, label: '30 days' },
  { value: 60, label: '60 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '6 months' },
  { value: 365, label: '1 year' }
]

export async function getForecastAssumptions() {
  let row = await forecastRepo.getForecastAssumptions()
  if (!row) {
    row = await forecastRepo.saveForecastAssumptions({ currency: reportingCurrency() })
  }
  return {
    ...row,
    include_confirmed: Number(row.include_confirmed) === 1,
    include_recurring: Number(row.include_recurring) === 1,
    include_bills: Number(row.include_bills) === 1,
    include_subscriptions: Number(row.include_subscriptions) === 1,
    include_debt_minimums: Number(row.include_debt_minimums) === 1,
    include_budget_warnings: Number(row.include_budget_warnings) === 1
  }
}

export async function saveForecastAssumptions(form = {}) {
  return runExclusive(async () => {
    const base = reportingCurrency()
    const parseOptional = (value, label) => {
      if (value === undefined || value === null || value === '') return null
      const minor = typeof value === 'number' ? Math.round(value * 100) : parseMoney(value, base)
      if (!Number.isFinite(minor) || minor < 0) throw new Error(`Enter a valid ${label}.`)
      return minor
    }
    const discretionary = parseOptional(form.discretionary_monthly ?? '0', 'monthly spending estimate')
    const buffer = parseOptional(form.buffer ?? '0', 'cash buffer')
    const incomeOverride = form.income_override === '' || form.income_override === null || form.income_override === undefined
      ? null
      : parseMoney(form.income_override, base)
    if (incomeOverride !== null && (!Number.isFinite(incomeOverride) || incomeOverride < 0)) {
      throw new Error('Enter a valid monthly income override.')
    }
    const row = await forecastRepo.saveForecastAssumptions({
      currency: base,
      include_confirmed: form.include_confirmed === false ? 0 : 1,
      include_recurring: form.include_recurring === false ? 0 : 1,
      include_bills: form.include_bills === false ? 0 : 1,
      include_subscriptions: form.include_subscriptions === false ? 0 : 1,
      include_debt_minimums: form.include_debt_minimums === false ? 0 : 1,
      include_budget_warnings: form.include_budget_warnings === false ? 0 : 1,
      discretionary_monthly_minor: discretionary ?? 0,
      income_override_minor: incomeOverride,
      buffer_minor: buffer ?? 0
    })
    await accountRepo.writeAudit('forecast_assumptions', 1, 'updated', 'Forecast assumptions updated', {
      discretionary_monthly_minor: discretionary ?? 0,
      buffer_minor: buffer ?? 0,
      income_override_minor: incomeOverride
    })
    uiRef().notify('Forecast assumptions saved')
    uiRef().bump()
    return getForecastAssumptions()
  })
}

async function toBase(amountMinor, currency, base, date, warnings, label) {
  const code = normalizeCurrency(currency || base)
  if (code === base) return { amount: Number(amountMinor) || 0, missing: false }
  const converted = await convertMinor(Number(amountMinor) || 0, code, base, date)
  if (converted.missingRate) {
    const message = `No exchange rate for ${code} → ${base}${label ? ` (${label})` : ''}.`
    if (!warnings.includes(message)) warnings.push(message)
    return { amount: 0, missing: true }
  }
  return { amount: converted.amount_minor, missing: false }
}

export async function getCashFlowForecast({ horizonDays = 30, today = todayISO() } = {}) {
  const days = Math.max(1, Math.min(730, Number(horizonDays) || 30))
  const end = addDays(today, days - 1)
  const base = reportingCurrency()
  const assumptions = await getForecastAssumptions()
  const warnings = []

  // Opening cash: active account balances as of today plus unassigned cash transactions.
  const accounts = await accountRepo.listAccounts({ includeArchived: false })
  let opening = 0
  for (const account of accounts) {
    const converted = await toBase(account.current_balance_minor, account.currency, base, today, warnings, account.name)
    if (!converted.missing) opening += converted.amount
  }
  const allTransactions = await financeRepo.listTransactions({ limit: 100000 })
  let hasUnassigned = false
  for (const tx of allTransactions) {
    if (tx.account_id || tx.type === 'transfer') continue
    if (tx.transaction_date > today) continue
    hasUnassigned = true
    const converted = await toBase(tx.amount_minor, tx.currency || base, base, today, warnings, tx.note || tx.category)
    if (converted.missing) continue
    opening += tx.type === 'income' ? converted.amount : -converted.amount
  }
  if (!accounts.length && !hasUnassigned) {
    warnings.push('No account balances yet. Add a wallet or cash account for a meaningful starting balance.')
  }

  // Convert transactions for events; income history from the last 3 complete months.
  const historyStart = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 4, 1, 12)
  const historyStartIso = `${historyStart.getFullYear()}-${String(historyStart.getMonth() + 1).padStart(2, '0')}-01`
  const monthStart = `${today.slice(0, 7)}-01`
  let historyIncome = 0
  const eventTransactions = []
  for (const tx of allTransactions) {
    if (tx.type !== 'income' && tx.type !== 'expense') continue
    const converted = await toBase(tx.amount_minor, tx.currency || base, base, tx.transaction_date, warnings, tx.note || tx.category)
    if (converted.missing) continue
    if (tx.type === 'income' && !tx.parent_id && tx.transaction_date >= historyStartIso && tx.transaction_date < monthStart) {
      historyIncome += converted.amount
    }
    eventTransactions.push({ ...tx, amount_minor: converted.amount, currency: base })
  }
  const historicalMonthlyIncomeMinor = Math.round(historyIncome / 3)

  // Confirmed occurrences in the horizon, converted to base currency.
  const [rawBillOccurrences, rawSubOccurrences, bills, subscriptions, debts] = await Promise.all([
    billRepo.listOccurrences({ from: today, to: end, status: 'upcoming', limit: 2000 }),
    subRepo.listOccurrences({ from: today, to: end, status: 'upcoming', limit: 2000 }),
    billRepo.listBills({ includeArchived: false }),
    subRepo.listSubscriptions({ includeCancelled: false }),
    debtRepo.listDebts()
  ])
  const billOccurrences = []
  for (const occ of rawBillOccurrences) {
    const converted = await toBase(occ.expected_amount_minor, occ.bill_currency || base, base, occ.occurrence_date, warnings, occ.bill_name)
    if (converted.missing) continue
    billOccurrences.push({ ...occ, expected_amount_minor: converted.amount })
  }
  const subscriptionOccurrences = []
  for (const occ of rawSubOccurrences) {
    const converted = await toBase(occ.expected_amount_minor, occ.currency || base, base, occ.occurrence_date, warnings, occ.subscription_name)
    if (converted.missing) continue
    subscriptionOccurrences.push({ ...occ, expected_amount_minor: converted.amount })
  }
  const billEvents = []
  for (const bill of bills) {
    const converted = await toBase(bill.amount_minor, bill.currency || base, base, today, warnings, bill.name)
    if (converted.missing) continue
    billEvents.push({ ...bill, amount_minor: converted.amount })
  }
  const subEvents = []
  for (const sub of subscriptions) {
    const converted = await toBase(sub.amount_minor, sub.currency || base, base, today, warnings, sub.name)
    if (converted.missing) continue
    subEvents.push({ ...sub, amount_minor: converted.amount })
  }
  const debtEvents = []
  for (const debt of debts) {
    const balance = await toBase(debt.current_balance_minor, debt.currency || base, base, today, warnings, debt.name)
    const minimum = await toBase(debt.minimum_payment_minor, debt.currency || base, base, today, warnings, debt.name)
    if (balance.missing || minimum.missing) continue
    debtEvents.push({ ...debt, current_balance_minor: balance.amount, minimum_payment_minor: minimum.amount })
  }

  // Budget overage warnings for the current month.
  if (assumptions.include_budget_warnings) {
    try {
      const [budgets, monthTransactions] = await Promise.all([
        financeRepo.getBudgetsForMonth(today.slice(0, 7)),
        financeRepo.getTransactionsInRange(monthStart, `${today.slice(0, 7)}-31`)
      ])
      for (const budget of budgets) {
        if (budget.category === 'Overall') continue
        const budgetMinor = Number(budget.base_amount_minor ?? budget.amount * 100)
        if (budgetMinor <= 0) continue
        let spent = 0
        for (const tx of monthTransactions) {
          if (tx.type !== 'expense' || tx.category !== budget.category) continue
          const converted = await toBase(tx.amount_minor, tx.currency || base, base, tx.transaction_date, warnings)
          if (!converted.missing) spent += converted.amount
        }
        if (spent > budgetMinor) {
          warnings.push(`${budget.category} is over budget this month. Future spending may be higher than planned.`)
        }
      }
    } catch (error) {
      console.warn('[Dawn Planner] Forecast budget warning check failed:', error?.message || error)
    }
  }

  const incomeOverride = assumptions.income_override_minor === null || assumptions.income_override_minor === undefined
    ? null
    : Number(assumptions.income_override_minor)
  const events = buildForecastEvents({
    today,
    horizonDays: days,
    transactions: eventTransactions,
    billOccurrences,
    subscriptionOccurrences,
    bills: billEvents,
    subscriptions: subEvents,
    debts: debtEvents,
    incomeOverrideMinor: incomeOverride,
    historicalMonthlyIncomeMinor,
    assumptions: {
      includeConfirmed: assumptions.include_confirmed,
      includeRecurring: assumptions.include_recurring,
      includeBills: assumptions.include_bills,
      includeSubscriptions: assumptions.include_subscriptions,
      includeDebtMinimums: assumptions.include_debt_minimums,
      discretionaryMonthlyMinor: Number(assumptions.discretionary_monthly_minor) || 0
    }
  })

  const forecast = forecastCashFlow({
    today,
    horizonDays: days,
    openingBalanceMinor: opening,
    events,
    bufferMinor: Number(assumptions.buffer_minor) || 0
  })
  const labelSummary = eventsByLabel(events)
  return {
    ...forecast,
    labelSummary,
    assumptions,
    currency: base,
    warnings: [
      ...forecast.warnings.map(item => ({ code: item.code, severity: item.severity, message: item.message, date: item.date })),
      ...warnings.map(message => ({ code: 'data', severity: 'info', message }))
    ],
    openingBalanceBreakdown: { accounts: accounts.length, hasUnassigned },
    historicalMonthlyIncomeMinor
  }
}
