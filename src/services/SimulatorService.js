import { runExclusive } from 'src/database/connection'
import * as simRepo from 'src/database/repositories/simulatorRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import * as debtRepo from 'src/database/repositories/debtRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { addMonths, todayISO } from 'src/utils/dates'
import { currencyFactor, parseMoney, parseRateBps, toMajor } from 'src/utils/money'
import { reportingCurrency, convertMinor } from 'src/services/AccountService'
import { ESSENTIAL_CATEGORIES } from 'src/utils/budgetCategories'
import {
  SIMULATION_TYPES,
  SIMULATION_TYPE_VALUES,
  runSimulation as runPureSimulation
} from 'src/utils/financeSimulators'

function uiRef() { return useUiStore(piniaInstance) }

function factor(currency) {
  return currencyFactor(currency)
}

function moneyMinor(value, currency, { required = false, label = 'amount', fallback = 0 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new Error(`Enter a valid ${label}.`)
    return fallback
  }
  const minor = typeof value === 'number' ? Math.round(value * factor(currency)) : parseMoney(value, currency)
  if (!Number.isFinite(minor)) throw new Error(`Enter a valid ${label}.`)
  return minor
}

function nonNegative(minor, label) {
  if (minor < 0) throw new Error(`${label} cannot be negative.`)
  return minor
}

function rateBps(value, label = 'annual return') {
  if (value === undefined || value === null || value === '') return 0
  const bps = typeof value === 'number' ? Math.round(value * 100) : parseRateBps(value)
  if (!Number.isFinite(bps) || bps < 0) throw new Error(`Enter a valid ${label}.`)
  return bps
}

function wholeNumber(value, { fallback = 0, min = 0, max = 100000, label = 'value' } = {}) {
  if (value === undefined || value === null || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`Enter a valid ${label}.`)
  return n
}

// Converts user-entered major-unit inputs into canonical minor-unit inputs.
export function normalizeSimulationInputs(type, raw = {}, currency = reportingCurrency()) {
  switch (type) {
    case 'savings':
      return {
        currentMinor: nonNegative(moneyMinor(raw.current, currency, { label: 'current savings' }), 'Current savings'),
        targetMinor: nonNegative(moneyMinor(raw.target, currency, { required: true, label: 'savings target' }), 'Target amount'),
        monthlyContributionMinor: nonNegative(moneyMinor(raw.monthly_contribution, currency, { label: 'monthly contribution' }), 'Monthly contribution'),
        annualReturnBps: rateBps(raw.annual_return)
      }
    case 'debt_payoff': {
      const debts = (Array.isArray(raw.debts) ? raw.debts : []).map((debt, index) => {
        const balanceMinor = debt.balanceMinor !== undefined
          ? Math.max(0, Number(debt.balanceMinor) || 0)
          : nonNegative(moneyMinor(debt.balance, currency, { required: true, label: `debt ${index + 1} balance` }), 'Debt balance')
        const minimumPaymentMinor = debt.minimumPaymentMinor !== undefined
          ? Math.max(0, Number(debt.minimumPaymentMinor) || 0)
          : nonNegative(moneyMinor(debt.minimum, currency, { label: `debt ${index + 1} minimum` }), 'Minimum payment')
        const annualRateBps = debt.annualRateBps !== undefined
          ? Math.max(0, Number(debt.annualRateBps) || 0)
          : rateBps(debt.rate, `debt ${index + 1} interest rate`)
        return {
          id: debt.id ?? null,
          name: String(debt.name || `Debt ${index + 1}`).trim().slice(0, 80) || `Debt ${index + 1}`,
          balanceMinor,
          annualRateBps,
          minimumPaymentMinor
        }
      }).filter(debt => debt.balanceMinor > 0)
      if (!debts.length) throw new Error('Add at least one debt with an outstanding balance.')
      return {
        debts,
        extraMonthlyMinor: nonNegative(moneyMinor(raw.extra_monthly, currency, { label: 'extra monthly payment' }), 'Extra payment'),
        strategy: raw.strategy === 'snowball' ? 'snowball' : 'avalanche'
      }
    }
    case 'monthly_budget':
      return {
        incomeMinor: nonNegative(moneyMinor(raw.income, currency, { required: true, label: 'monthly income' }), 'Income'),
        essentialMinor: nonNegative(moneyMinor(raw.essential, currency, { label: 'essential expenses' }), 'Essential expenses'),
        discretionaryMinor: nonNegative(moneyMinor(raw.discretionary, currency, { label: 'discretionary spending' }), 'Discretionary spending'),
        savingsGoalMinor: nonNegative(moneyMinor(raw.savings_goal, currency, { label: 'savings goal' }), 'Savings goal'),
        extraDebtMinor: nonNegative(moneyMinor(raw.extra_debt, currency, { label: 'extra debt payment' }), 'Extra debt payment')
      }
    case 'emergency_fund':
      return {
        essentialMonthlyMinor: nonNegative(moneyMinor(raw.essential_monthly, currency, { required: true, label: 'monthly essential expenses' }), 'Essential expenses'),
        targetMonths: Math.max(1, Math.min(60, Math.round(wholeNumber(raw.target_months, { fallback: 6, min: 1, max: 60, label: 'target months' })))),
        currentSavingsMinor: nonNegative(moneyMinor(raw.current_savings, currency, { label: 'current savings' }), 'Current savings'),
        monthlyContributionMinor: nonNegative(moneyMinor(raw.monthly_contribution, currency, { label: 'monthly contribution' }), 'Monthly contribution'),
        annualReturnBps: rateBps(raw.annual_return)
      }
    case 'affordability':
      return {
        monthlyIncomeMinor: nonNegative(moneyMinor(raw.income, currency, { required: true, label: 'monthly income' }), 'Income'),
        essentialExpensesMinor: nonNegative(moneyMinor(raw.essential, currency, { label: 'essential expenses' }), 'Essential expenses'),
        otherObligationsMinor: nonNegative(moneyMinor(raw.other_obligations, currency, { label: 'other obligations' }), 'Other obligations'),
        purchasePriceMinor: nonNegative(moneyMinor(raw.purchase_price, currency, { required: true, label: 'purchase price' }), 'Purchase price'),
        downPaymentMinor: nonNegative(moneyMinor(raw.down_payment, currency, { label: 'down payment' }), 'Down payment'),
        monthlyPaymentMinor: nonNegative(moneyMinor(raw.monthly_payment, currency, { label: 'monthly payment' }), 'Monthly payment'),
        availableCashMinor: nonNegative(moneyMinor(raw.available_cash, currency, { label: 'available cash' }), 'Available cash'),
        emergencyBufferMinor: nonNegative(moneyMinor(raw.emergency_buffer, currency, { label: 'emergency buffer' }), 'Emergency buffer')
      }
    case 'what_if':
      return {
        startingBalanceMinor: moneyMinor(raw.starting_balance, currency, { label: 'starting balance', fallback: 0 }),
        baseIncomeMinor: nonNegative(moneyMinor(raw.base_income, currency, { label: 'base income' }), 'Base income'),
        baseExpensesMinor: nonNegative(moneyMinor(raw.base_expenses, currency, { label: 'base expenses' }), 'Base expenses'),
        incomeChangeMinor: moneyMinor(raw.income_change, currency, { label: 'income change', fallback: 0 }),
        recurringExpenseChangeMinor: moneyMinor(raw.recurring_expense_change, currency, { label: 'expense change', fallback: 0 }),
        oneTimeExpenseMinor: nonNegative(moneyMinor(raw.one_time_expense, currency, { label: 'one-time expense' }), 'One-time expense'),
        months: Math.max(1, Math.min(120, Math.round(wholeNumber(raw.months, { fallback: 12, min: 1, max: 120, label: 'months' })))),
        annualReturnBps: rateBps(raw.annual_return)
      }
    default:
      throw new Error('Choose a simulation type.')
  }
}

export function previewSimulation(type, rawInputs = {}, { currency = reportingCurrency() } = {}) {
  if (!SIMULATION_TYPE_VALUES.includes(type)) throw new Error('Choose a simulation type.')
  const inputs = normalizeSimulationInputs(type, rawInputs, currency)
  const results = runPureSimulation(type, inputs)
  return { type, currency, inputs, results }
}

function decodeScenario(row) {
  if (!row) return null
  const parse = text => { try { return JSON.parse(text || '{}') } catch { return {} } }
  return {
    ...row,
    is_favorite: Number(row.is_favorite) === 1,
    inputs: parse(row.inputs),
    results: parse(row.results)
  }
}

export async function listScenarios(options = {}) {
  const rows = await simRepo.listScenarios(options)
  return rows.map(decodeScenario)
}

export async function getScenario(id) {
  return decodeScenario(await simRepo.getScenario(id))
}

export async function saveScenario(form = {}, { id = null } = {}) {
  return runExclusive(async () => {
    const name = String(form.name || '').trim()
    if (!name) throw new Error('Give this scenario a name.')
    const type = SIMULATION_TYPE_VALUES.includes(form.type) ? form.type : null
    if (!type) throw new Error('Choose a simulation type.')
    const currency = reportingCurrency()
    const preview = previewSimulation(type, form.inputs || {}, { currency })
    const payload = {
      name,
      type,
      currency,
      inputs: JSON.stringify(preview.inputs),
      results: JSON.stringify(preview.results),
      notes: String(form.notes || '').trim().slice(0, 500),
      is_favorite: form.is_favorite ? 1 : 0
    }
    let scenarioId = id
    if (id) {
      const existing = await simRepo.getScenario(id)
      if (!existing) throw new Error('Scenario not found.')
      await simRepo.updateScenario(id, payload)
    } else {
      scenarioId = await simRepo.createScenario(payload)
    }
    await accountRepo.writeAudit('simulation_scenario', scenarioId, id ? 'updated' : 'created', name, { type })
    uiRef().notify(id ? 'Scenario updated' : 'Scenario saved')
    uiRef().bump()
    return getScenario(scenarioId)
  })
}

export async function toggleScenarioFavorite(id) {
  return runExclusive(async () => {
    const row = await simRepo.getScenario(id)
    if (!row) throw new Error('Scenario not found.')
    await simRepo.updateScenario(id, { is_favorite: Number(row.is_favorite) ? 0 : 1 })
    uiRef().bump()
    return getScenario(id)
  })
}

export async function deleteScenario(id) {
  return runExclusive(async () => {
    await simRepo.deleteScenarioRow(id)
    await accountRepo.writeAudit('simulation_scenario', id, 'deleted', 'Simulation scenario deleted')
    uiRef().notify('Scenario deleted', 'info')
    uiRef().bump()
  })
}

// Read-only snapshot of real finances used to prefill simulator forms.
export async function getSimulationDefaults() {
  const currency = reportingCurrency()
  const today = todayISO()
  const monthStart = `${today.slice(0, 7)}-01`
  const historyStart = addMonths(monthStart, -3)
  const [transactions, accounts, debts] = await Promise.all([
    financeRepo.getTransactionsInRange(historyStart, today),
    accountRepo.listAccounts({ includeArchived: false }),
    debtRepo.listDebts()
  ])
  let incomeTotal = 0
  let expenseTotal = 0
  let essentialTotal = 0
  let discretionaryTotal = 0
  for (const tx of transactions) {
    if (tx.type !== 'income' && tx.type !== 'expense') continue
    const converted = await convertMinor(tx.amount_minor || 0, tx.currency || currency, currency, tx.transaction_date || today)
    if (converted.missingRate) continue
    if (tx.type === 'income') incomeTotal += converted.amount_minor
    else {
      expenseTotal += converted.amount_minor
      if (ESSENTIAL_CATEGORIES.includes(tx.category)) essentialTotal += converted.amount_minor
      else discretionaryTotal += converted.amount_minor
    }
  }
  let cashTotal = 0
  for (const account of accounts) {
    const converted = await convertMinor(account.current_balance_minor || 0, account.currency || currency, currency, today)
    if (!converted.missingRate) cashTotal += converted.amount_minor
  }
  const activeDebts = []
  let debtBalance = 0
  let debtMinimum = 0
  let weightedRateBps = 0
  for (const debt of debts) {
    if (debt.status === 'archived' || Number(debt.current_balance_minor) <= 0) continue
    const balance = await convertMinor(debt.current_balance_minor, debt.currency || currency, currency, today)
    const minimum = await convertMinor(debt.minimum_payment_minor, debt.currency || currency, currency, today)
    if (balance.missingRate) continue
    const balanceMinor = balance.amount_minor
    const minimumMinor = minimum.missingRate ? 0 : minimum.amount_minor
    debtBalance += balanceMinor
    debtMinimum += minimumMinor
    weightedRateBps += balanceMinor * Number(debt.interest_rate_bps || 0)
    activeDebts.push({
      id: debt.id,
      name: debt.name,
      balance: toMajor(balanceMinor, currency),
      rate: Number(debt.interest_rate_bps || 0) / 100,
      minimum: toMajor(minimumMinor, currency)
    })
  }
  const avg = value => toMajor(Math.round(value / 3), currency)
  const emergencyMonths = essentialTotal > 0 ? 3 : 6
  return {
    currency,
    monthsAnalyzed: 3,
    income: avg(incomeTotal),
    expenses: avg(expenseTotal),
    essential: avg(essentialTotal),
    discretionary: avg(discretionaryTotal),
    liquidAssets: toMajor(cashTotal, currency),
    debtBalance: toMajor(debtBalance, currency),
    debtMinimum: toMajor(debtMinimum, currency),
    averageDebtRate: debtBalance > 0 ? Number(((weightedRateBps / debtBalance) / 100).toFixed(2)) : 0,
    emergencyTargetMonths: emergencyMonths,
    debts: activeDebts
  }
}

export { SIMULATION_TYPES }
