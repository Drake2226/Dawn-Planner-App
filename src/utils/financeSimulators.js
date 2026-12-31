// Pure, side-effect-free financial simulators. All amounts are integer minor
// units and rates are annual basis points. Simulations never touch real records.
import { mulDivRound } from './money.js'
import { comparePayoffStrategies, simulateDebtPayoff } from './amortization.js'

const MAX_MONTHS = 1200

export const SIMULATION_TYPES = [
  { value: 'savings', label: 'Savings goal', description: 'Project when a savings target will be reached.' },
  { value: 'debt_payoff', label: 'Debt payoff', description: 'Compare snowball and avalanche payoff plans.' },
  { value: 'monthly_budget', label: 'Monthly budget', description: 'Check whether a monthly plan balances.' },
  { value: 'affordability', label: 'Affordability', description: 'Test a purchase against income and obligations.' },
  { value: 'emergency_fund', label: 'Emergency fund', description: 'Plan months of essential expenses.' },
  { value: 'what_if', label: 'What-if', description: 'Shock income or expenses and project the balance.' }
]
export const SIMULATION_TYPE_VALUES = SIMULATION_TYPES.map(item => item.value)

export function simulateSavings({
  currentMinor = 0,
  targetMinor = 0,
  monthlyContributionMinor = 0,
  annualReturnBps = 0
} = {}) {
  const target = Math.max(0, Number(targetMinor) || 0)
  let balance = Math.max(0, Number(currentMinor) || 0)
  const contribution = Math.max(0, Number(monthlyContributionMinor) || 0)
  const bps = Math.max(0, Number(annualReturnBps) || 0)
  if (target <= balance) {
    return {
      reached: true, months: 0, finalMinor: balance, totalContributionsMinor: 0,
      totalInterestMinor: 0, neverReaches: false, targetMinor: target, schedule: []
    }
  }
  if (contribution === 0 && bps === 0) {
    return {
      reached: false, months: 0, finalMinor: balance, totalContributionsMinor: 0,
      totalInterestMinor: 0, neverReaches: true, targetMinor: target, shortfallMinor: target - balance, schedule: []
    }
  }
  let months = 0
  let contributions = 0
  let interest = 0
  const schedule = []
  while (balance < target && months < MAX_MONTHS) {
    const earned = mulDivRound(balance, bps, 120000)
    interest += earned
    balance += earned
    const add = Math.min(contribution, target - balance)
    balance += add
    contributions += add
    months += 1
    if (months <= 24 || months % 12 === 0 || balance >= target) {
      schedule.push({ month: months, balanceMinor: balance, contributedMinor: contributions, interestMinor: interest })
    }
  }
  return {
    reached: balance >= target,
    months,
    finalMinor: balance,
    totalContributionsMinor: contributions,
    totalInterestMinor: interest,
    neverReaches: balance < target,
    shortfallMinor: Math.max(0, target - balance),
    targetMinor: target,
    schedule
  }
}

export function simulateMonthlyBudget({
  incomeMinor = 0,
  essentialMinor = 0,
  discretionaryMinor = 0,
  savingsGoalMinor = 0,
  extraDebtMinor = 0
} = {}) {
  const income = Math.max(0, Number(incomeMinor) || 0)
  const essential = Math.max(0, Number(essentialMinor) || 0)
  const discretionary = Math.max(0, Number(discretionaryMinor) || 0)
  const savings = Math.max(0, Number(savingsGoalMinor) || 0)
  const debt = Math.max(0, Number(extraDebtMinor) || 0)
  const totalOutflow = essential + discretionary + savings + debt
  const surplus = income - totalOutflow
  const warnings = []
  if (income === 0) warnings.push('Add income to see a meaningful plan.')
  if (essential > income && income > 0) warnings.push('Essential expenses alone exceed income.')
  if (surplus < 0) warnings.push('Planned spending is larger than income by ' + (-surplus) + ' minor units.')
  if (savings === 0 && income > 0) warnings.push('No savings allocation is planned.')
  return {
    incomeMinor: income,
    essentialMinor: essential,
    discretionaryMinor: discretionary,
    savingsGoalMinor: savings,
    extraDebtMinor: debt,
    totalOutflowMinor: totalOutflow,
    surplusMinor: surplus,
    feasible: surplus >= 0,
    savingsRatePercent: income > 0 ? (savings / income) * 100 : 0,
    essentialsPercent: income > 0 ? (essential / income) * 100 : 0,
    warnings
  }
}

export function simulateAffordability({
  monthlyIncomeMinor = 0,
  essentialExpensesMinor = 0,
  otherObligationsMinor = 0,
  purchasePriceMinor = 0,
  downPaymentMinor = 0,
  monthlyPaymentMinor = 0,
  availableCashMinor = 0,
  emergencyBufferMinor = 0
} = {}) {
  const income = Math.max(0, Number(monthlyIncomeMinor) || 0)
  const essentials = Math.max(0, Number(essentialExpensesMinor) || 0)
  const obligations = Math.max(0, Number(otherObligationsMinor) || 0)
  const price = Math.max(0, Number(purchasePriceMinor) || 0)
  const payment = Math.max(0, Number(monthlyPaymentMinor) || 0)
  const down = Math.max(0, Number(downPaymentMinor) || 0)
  const cash = Math.max(0, Number(availableCashMinor) || 0)
  const buffer = Math.max(0, Number(emergencyBufferMinor) || 0)
  // If no installment payment is entered, the purchase is treated as fully paid upfront.
  const upfront = payment > 0 ? down : Math.max(down, price)
  const disposable = income - essentials - obligations
  const surplusAfter = disposable - payment
  const warnings = []
  const gaps = []
  if (income <= 0) warnings.push('Add monthly income for an affordability check.')
  if (payment > 0 && price > 0 && payment * 360 < price) {
    warnings.push('The monthly payment looks very low relative to the price. Double-check the term and interest.')
  }
  const dtiPercent = income > 0 ? ((payment + obligations) / income) * 100 : 0
  if (dtiPercent > 40) warnings.push('Debt payments would use more than 40% of income.')
  let monthsToSave = 0
  if (cash < upfront) {
    const needed = upfront - cash
    if (disposable <= 0) {
      monthsToSave = null
      gaps.push('Monthly cash flow cannot save toward the upfront amount.')
    } else {
      monthsToSave = Math.ceil(needed / disposable)
    }
  }
  if (surplusAfter < 0) gaps.push('The monthly payment exceeds what is left after essentials and obligations.')
  if (cash - upfront < buffer) gaps.push('Paying upfront would leave less than the emergency buffer.')
  const affordable = income > 0 && warnings.length === 0 && surplusAfter >= 0 && monthsToSave !== null && (cash - upfront >= buffer || monthsToSave > 0) && gaps.length === 0
  return {
    affordable,
    incomeMinor: income,
    disposableBeforeMinor: disposable,
    monthlySurplusAfterMinor: surplusAfter,
    dtiPercent,
    upfrontNeededMinor: upfront,
    monthsToSave,
    emergencyBufferAfterMinor: cash - upfront,
    emergencyBufferShortfallMinor: Math.max(0, buffer - (cash - upfront)),
    warnings,
    gaps
  }
}

export function simulateEmergencyFund({
  essentialMonthlyMinor = 0,
  targetMonths = 6,
  currentSavingsMinor = 0,
  monthlyContributionMinor = 0,
  annualReturnBps = 0
} = {}) {
  const essential = Math.max(0, Number(essentialMonthlyMinor) || 0)
  const months = Math.max(1, Math.min(60, Number(targetMonths) || 6))
  const target = essential * months
  const projection = simulateSavings({
    currentMinor: currentSavingsMinor,
    targetMinor: target,
    monthlyContributionMinor,
    annualReturnBps
  })
  const current = Math.max(0, Number(currentSavingsMinor) || 0)
  return {
    essentialMonthlyMinor: essential,
    targetMonths: months,
    targetMinor: target,
    currentCoverageMonths: essential > 0 ? current / essential : 0,
    coveragePercent: target > 0 ? Math.min(100, (current / target) * 100) : 0,
    ...projection
  }
}

export function simulateWhatIf({
  startingBalanceMinor = 0,
  baseIncomeMinor = 0,
  baseExpensesMinor = 0,
  incomeChangeMinor = 0,
  recurringExpenseChangeMinor = 0,
  oneTimeExpenseMinor = 0,
  months = 12,
  annualReturnBps = 0
} = {}) {
  const horizon = Math.max(1, Math.min(120, Number(months) || 12))
  const monthlyIncome = Math.max(0, Number(baseIncomeMinor) || 0) + (Number(incomeChangeMinor) || 0)
  const monthlyExpenses = Math.max(0, Number(baseExpensesMinor) || 0) + (Number(recurringExpenseChangeMinor) || 0)
  const oneTime = Math.max(0, Number(oneTimeExpenseMinor) || 0)
  const bps = Math.max(0, Number(annualReturnBps) || 0)
  let balance = Number(startingBalanceMinor) || 0
  let lowest = balance
  let lowestMonth = 0
  let firstNegativeMonth = null
  const schedule = []
  for (let month = 1; month <= horizon; month += 1) {
    let earned = 0
    if (balance > 0 && bps > 0) {
      earned = mulDivRound(balance, bps, 120000)
    }
    const extra = month === 1 ? oneTime : 0
    const net = monthlyIncome - monthlyExpenses - extra
    balance += earned + net
    if (balance < lowest) { lowest = balance; lowestMonth = month }
    if (balance < 0 && firstNegativeMonth === null) firstNegativeMonth = month
    schedule.push({
      month,
      incomeMinor: monthlyIncome,
      expensesMinor: monthlyExpenses + extra,
      netMinor: net,
      balanceMinor: balance
    })
  }
  const warnings = []
  if (monthlyIncome < monthlyExpenses) warnings.push('Monthly expenses are higher than monthly income.')
  if (firstNegativeMonth !== null) warnings.push(`Projected balance turns negative in month ${firstNegativeMonth}.`)
  if (lowest < 0) warnings.push('The plan runs out of money during this horizon.')
  return {
    months: horizon,
    monthlyIncomeMinor: monthlyIncome,
    monthlyExpensesMinor: monthlyExpenses,
    monthlyNetMinor: monthlyIncome - monthlyExpenses,
    oneTimeExpenseMinor: oneTime,
    startingBalanceMinor: Number(startingBalanceMinor) || 0,
    endingBalanceMinor: balance,
    lowestBalanceMinor: lowest,
    lowestMonth,
    firstNegativeMonth,
    totalIncomeMinor: monthlyIncome * horizon,
    totalExpensesMinor: monthlyExpenses * horizon + oneTime,
    warnings,
    schedule
  }
}

export function simulateDebtPayoffScenario({
  debts = [],
  extraMonthlyMinor = 0,
  strategy = 'avalanche'
} = {}) {
  const items = (debts || []).map(debt => ({
    id: debt.id ?? null,
    name: debt.name || 'Debt',
    balanceMinor: Math.max(0, Number(debt.balanceMinor) || 0),
    annualRateBps: Math.max(0, Number(debt.annualRateBps) || 0),
    minimumPaymentMinor: Math.max(0, Number(debt.minimumPaymentMinor) || 0)
  }))
  const comparison = comparePayoffStrategies(items, { extraMonthlyMinor: Math.max(0, Number(extraMonthlyMinor) || 0) })
  return {
    ...comparison,
    chosenStrategy: strategy === 'snowball' ? 'snowball' : 'avalanche',
    extraMonthlyMinor: Math.max(0, Number(extraMonthlyMinor) || 0)
  }
}

export function runSimulation(type, inputs = {}) {
  switch (type) {
    case 'savings': return simulateSavings(inputs)
    case 'debt_payoff': return simulateDebtPayoffScenario(inputs)
    case 'monthly_budget': return simulateMonthlyBudget(inputs)
    case 'affordability': return simulateAffordability(inputs)
    case 'emergency_fund': return simulateEmergencyFund(inputs)
    case 'what_if': return simulateWhatIf(inputs)
    default: throw new Error('Unknown simulation type.')
  }
}

export { simulateDebtPayoff }
