import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SIMULATION_TYPES,
  SIMULATION_TYPE_VALUES,
  runSimulation,
  simulateAffordability,
  simulateDebtPayoffScenario,
  simulateEmergencyFund,
  simulateMonthlyBudget,
  simulateSavings,
  simulateWhatIf
} from '../../src/utils/financeSimulators.js'

test('simulation type metadata matches the six supported simulators', () => {
  assert.deepEqual(SIMULATION_TYPE_VALUES, [
    'savings', 'debt_payoff', 'monthly_budget', 'affordability', 'emergency_fund', 'what_if'
  ])
  assert.equal(SIMULATION_TYPES.length, 6)
  for (const item of SIMULATION_TYPES) {
    assert.ok(item.label)
    assert.ok(item.description)
  }
})

test('simulateSavings reports an already-reached target without extra months', () => {
  const result = simulateSavings({ currentMinor: 100000, targetMinor: 80000 })
  assert.equal(result.reached, true)
  assert.equal(result.months, 0)
  assert.equal(result.finalMinor, 100000)
  assert.equal(result.neverReaches, false)
  assert.equal(result.totalContributionsMinor, 0)
  assert.deepEqual(result.schedule, [])
})

test('simulateSavings projects contributions without interest', () => {
  const result = simulateSavings({ currentMinor: 0, targetMinor: 100000, monthlyContributionMinor: 10000 })
  assert.equal(result.reached, true)
  assert.equal(result.months, 10)
  assert.equal(result.finalMinor, 100000)
  assert.equal(result.totalContributionsMinor, 100000)
  assert.equal(result.totalInterestMinor, 0)
  assert.equal(result.neverReaches, false)
  assert.equal(result.shortfallMinor, 0)
  assert.equal(result.schedule.length, 10)
  assert.deepEqual(result.schedule[9], {
    month: 10, balanceMinor: 100000, contributedMinor: 100000, interestMinor: 0
  })
})

test('simulateSavings compounds interest before each monthly contribution', () => {
  const result = simulateSavings({
    currentMinor: 0, targetMinor: 100000, monthlyContributionMinor: 10000, annualReturnBps: 1200
  })
  assert.equal(result.reached, true)
  assert.ok(result.months <= 10)
  assert.ok(result.totalContributionsMinor < 100000)
  assert.ok(result.totalInterestMinor > 0)
  assert.equal(result.finalMinor, 100000)
  // The first month earns no interest because the balance starts at zero.
  assert.deepEqual(result.schedule[0], {
    month: 1, balanceMinor: 10000, contributedMinor: 10000, interestMinor: 0
  })
  // Month 2 earns 1% of 10,000 = 100.
  assert.equal(result.schedule[1].interestMinor, 100)
  assert.equal(result.schedule[1].balanceMinor, 20100)
  assert.equal(result.totalContributionsMinor + result.totalInterestMinor, result.finalMinor)
})

test('simulateSavings caps the last contribution at the remaining target', () => {
  const result = simulateSavings({ currentMinor: 0, targetMinor: 25000, monthlyContributionMinor: 10000 })
  assert.equal(result.months, 3)
  assert.equal(result.finalMinor, 25000)
  assert.equal(result.totalContributionsMinor, 25000)
})

test('simulateSavings flags plans that never reach the target', () => {
  const stalled = simulateSavings({ currentMinor: 10000, targetMinor: 50000 })
  assert.equal(stalled.reached, false)
  assert.equal(stalled.neverReaches, true)
  assert.equal(stalled.months, 0)
  assert.equal(stalled.shortfallMinor, 40000)
  assert.deepEqual(stalled.schedule, [])

  // A target too large for the contribution within the month cap never completes.
  const tooSlow = simulateSavings({ currentMinor: 0, targetMinor: 2000000, monthlyContributionMinor: 1000 })
  assert.equal(tooSlow.reached, false)
  assert.equal(tooSlow.neverReaches, true)
  assert.equal(tooSlow.months, 1200)
  assert.equal(tooSlow.shortfallMinor, 800000)
})

test('simulateMonthlyBudget measures surplus, ratios and warnings', () => {
  const balanced = simulateMonthlyBudget({
    incomeMinor: 5000000,
    essentialMinor: 2000000,
    discretionaryMinor: 1000000,
    savingsGoalMinor: 500000,
    extraDebtMinor: 500000
  })
  assert.equal(balanced.totalOutflowMinor, 4000000)
  assert.equal(balanced.surplusMinor, 1000000)
  assert.equal(balanced.feasible, true)
  assert.equal(balanced.savingsRatePercent, 10)
  assert.equal(balanced.essentialsPercent, 40)
  assert.deepEqual(balanced.warnings, [])

  const short = simulateMonthlyBudget({
    incomeMinor: 100, essentialMinor: 200, discretionaryMinor: 50, savingsGoalMinor: 0, extraDebtMinor: 0
  })
  assert.equal(short.feasible, false)
  assert.equal(short.surplusMinor, -150)
  assert.ok(short.warnings.some(message => message.includes('Essential expenses alone exceed income')))
  assert.ok(short.warnings.some(message => message.includes('larger than income')))
  assert.ok(short.warnings.some(message => message.includes('No savings allocation')))
  assert.equal(short.savingsRatePercent, 0)

  const zeroIncome = simulateMonthlyBudget({ incomeMinor: 0, essentialMinor: 0 })
  assert.equal(zeroIncome.feasible, true)
  assert.equal(zeroIncome.savingsRatePercent, 0)
  assert.equal(zeroIncome.essentialsPercent, 0)
  assert.ok(zeroIncome.warnings.some(message => message.includes('Add income')))
  // The savings-allocation warning only makes sense once income is known.
  assert.ok(!zeroIncome.warnings.some(message => message.includes('No savings allocation')))
})

test('simulateAffordability accepts a purchase funded from cash while keeping the buffer', () => {
  const result = simulateAffordability({
    monthlyIncomeMinor: 5000000,
    essentialExpensesMinor: 2000000,
    otherObligationsMinor: 500000,
    purchasePriceMinor: 1200000,
    downPaymentMinor: 0,
    monthlyPaymentMinor: 0,
    availableCashMinor: 3000000,
    emergencyBufferMinor: 1000000
  })
  assert.equal(result.affordable, true)
  assert.equal(result.disposableBeforeMinor, 2500000)
  assert.equal(result.monthlySurplusAfterMinor, 2500000)
  assert.equal(result.dtiPercent, 10)
  assert.equal(result.upfrontNeededMinor, 1200000)
  assert.equal(result.monthsToSave, 0)
  assert.equal(result.emergencyBufferAfterMinor, 1800000)
  assert.equal(result.emergencyBufferShortfallMinor, 0)
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(result.gaps, [])
})

test('simulateAffordability flags purchases that dip into the emergency buffer', () => {
  const result = simulateAffordability({
    monthlyIncomeMinor: 5000000,
    essentialExpensesMinor: 2000000,
    otherObligationsMinor: 500000,
    purchasePriceMinor: 1200000,
    availableCashMinor: 500000,
    emergencyBufferMinor: 1000000
  })
  assert.equal(result.affordable, false)
  assert.equal(result.monthsToSave, 1)
  assert.equal(result.emergencyBufferAfterMinor, -700000)
  assert.equal(result.emergencyBufferShortfallMinor, 1700000)
  assert.ok(result.gaps.some(message => message.includes('emergency buffer')))
})

test('simulateAffordability evaluates financed purchases and affordability warnings', () => {
  const financed = simulateAffordability({
    monthlyIncomeMinor: 1000000,
    essentialExpensesMinor: 800000,
    otherObligationsMinor: 100000,
    purchasePriceMinor: 500000,
    downPaymentMinor: 100000,
    monthlyPaymentMinor: 100000,
    availableCashMinor: 200000,
    emergencyBufferMinor: 100000
  })
  assert.equal(financed.affordable, true)
  assert.equal(financed.upfrontNeededMinor, 100000)
  assert.equal(financed.monthlySurplusAfterMinor, 0)
  assert.equal(financed.dtiPercent, 20)
  assert.deepEqual(financed.warnings, [])
  assert.deepEqual(financed.gaps, [])

  const strained = simulateAffordability({
    monthlyIncomeMinor: 100000,
    essentialExpensesMinor: 0,
    otherObligationsMinor: 30000,
    purchasePriceMinor: 10000000,
    monthlyPaymentMinor: 20000,
    availableCashMinor: 0,
    emergencyBufferMinor: 0
  })
  assert.ok(Math.abs(strained.dtiPercent - 50) < 1e-9)
  assert.ok(strained.warnings.some(message => message.includes('40%')))
  assert.ok(strained.warnings.some(message => message.includes('very low relative to the price')))
  assert.equal(strained.affordable, false)
  assert.deepEqual(strained.gaps, [])

  const paymentTooHigh = simulateAffordability({
    monthlyIncomeMinor: 100000,
    essentialExpensesMinor: 50000,
    otherObligationsMinor: 20000,
    purchasePriceMinor: 500000,
    downPaymentMinor: 50000,
    monthlyPaymentMinor: 40000,
    availableCashMinor: 100000,
    emergencyBufferMinor: 0
  })
  assert.equal(paymentTooHigh.affordable, false)
  assert.ok(paymentTooHigh.gaps.some(message => message.includes('exceeds what is left')))

  const cannotSave = simulateAffordability({
    monthlyIncomeMinor: 0,
    essentialExpensesMinor: 1500,
    purchasePriceMinor: 5000,
    availableCashMinor: 0
  })
  assert.equal(cannotSave.monthsToSave, null)
  assert.ok(cannotSave.gaps.some(message => message.includes('cannot save')))
  assert.ok(cannotSave.warnings.some(message => message.includes('Add monthly income')))
  assert.equal(cannotSave.affordable, false)
})

test('simulateAffordability defaults missing values to zero and rejects zero income', () => {
  const result = simulateAffordability({})
  assert.equal(result.affordable, false)
  assert.equal(result.monthsToSave, 0)
  assert.equal(result.dtiPercent, 0)
  assert.ok(result.warnings.some(message => message.includes('Add monthly income')))
})

test('simulateEmergencyFund targets months of essential expenses and reports coverage', () => {
  const result = simulateEmergencyFund({
    essentialMonthlyMinor: 100000,
    targetMonths: 6,
    currentSavingsMinor: 300000,
    monthlyContributionMinor: 50000
  })
  assert.equal(result.targetMinor, 600000)
  assert.equal(result.targetMonths, 6)
  assert.equal(result.currentCoverageMonths, 3)
  assert.equal(result.coveragePercent, 50)
  assert.equal(result.reached, true)
  assert.equal(result.months, 6)
  assert.equal(result.finalMinor, 600000)
  assert.equal(result.totalContributionsMinor, 300000)
  assert.equal(result.neverReaches, false)
})

test('simulateEmergencyFund caps coverage at 100% and clamps target months', () => {
  const funded = simulateEmergencyFund({
    essentialMonthlyMinor: 100000, targetMonths: 3, currentSavingsMinor: 900000
  })
  assert.equal(funded.reached, true)
  assert.equal(funded.months, 0)
  assert.equal(funded.coveragePercent, 100)
  assert.equal(funded.currentCoverageMonths, 9)

  const clampedHigh = simulateEmergencyFund({ essentialMonthlyMinor: 1000, targetMonths: 100 })
  assert.equal(clampedHigh.targetMonths, 60)
  assert.equal(clampedHigh.targetMinor, 60000)

  const clampedLow = simulateEmergencyFund({ essentialMonthlyMinor: 1000, targetMonths: 0 })
  assert.equal(clampedLow.targetMonths, 6)

  const noEssentials = simulateEmergencyFund({ essentialMonthlyMinor: 0, currentSavingsMinor: 5000 })
  assert.equal(noEssentials.targetMinor, 0)
  assert.equal(noEssentials.coveragePercent, 0)
  assert.equal(noEssentials.currentCoverageMonths, 0)
  assert.equal(noEssentials.reached, true)
})

test('simulateWhatIf projects income and expense shocks with a one-time hit in month one', () => {
  const result = simulateWhatIf({
    startingBalanceMinor: 100000,
    baseIncomeMinor: 50000,
    baseExpensesMinor: 30000,
    incomeChangeMinor: -10000,
    recurringExpenseChangeMinor: 5000,
    oneTimeExpenseMinor: 20000,
    months: 3
  })
  assert.equal(result.months, 3)
  assert.equal(result.monthlyIncomeMinor, 40000)
  assert.equal(result.monthlyExpensesMinor, 35000)
  assert.equal(result.monthlyNetMinor, 5000)
  assert.equal(result.oneTimeExpenseMinor, 20000)
  assert.equal(result.endingBalanceMinor, 95000)
  assert.equal(result.lowestBalanceMinor, 85000)
  assert.equal(result.lowestMonth, 1)
  assert.equal(result.firstNegativeMonth, null)
  assert.equal(result.totalIncomeMinor, 120000)
  assert.equal(result.totalExpensesMinor, 125000)
  assert.deepEqual(result.schedule[0], {
    month: 1, incomeMinor: 40000, expensesMinor: 55000, netMinor: -15000, balanceMinor: 85000
  })
  assert.deepEqual(result.schedule[1], {
    month: 2, incomeMinor: 40000, expensesMinor: 35000, netMinor: 5000, balanceMinor: 90000
  })
  assert.deepEqual(result.warnings, [])
})

test('simulateWhatIf warns when cash runs out and applies positive returns first', () => {
  const negative = simulateWhatIf({
    startingBalanceMinor: 10000, baseIncomeMinor: 0, baseExpensesMinor: 20000, months: 2
  })
  assert.equal(negative.firstNegativeMonth, 1)
  assert.equal(negative.lowestBalanceMinor, -30000)
  assert.equal(negative.lowestMonth, 2)
  assert.equal(negative.endingBalanceMinor, -30000)
  assert.equal(negative.warnings.length, 3)
  assert.ok(negative.warnings.some(message => message.includes('higher than monthly income')))
  assert.ok(negative.warnings.some(message => message.includes('turns negative in month 1')))
  assert.ok(negative.warnings.some(message => message.includes('runs out of money')))

  const growing = simulateWhatIf({
    startingBalanceMinor: 120000, months: 1, annualReturnBps: 1200
  })
  assert.equal(growing.endingBalanceMinor, 121200)
  assert.equal(growing.monthlyNetMinor, 0)
  assert.equal(growing.schedule[0].netMinor, 0)
  assert.equal(growing.schedule[0].balanceMinor, 121200)

  // Negative balances do not earn returns.
  const indebted = simulateWhatIf({
    startingBalanceMinor: -50000, months: 1, annualReturnBps: 1200
  })
  assert.equal(indebted.endingBalanceMinor, -50000)
})

test('simulateWhatIf clamps the month horizon', () => {
  assert.equal(simulateWhatIf({ months: 0 }).months, 12)
  assert.equal(simulateWhatIf({ months: 500 }).months, 120)
  assert.equal(simulateWhatIf({ months: 500 }).schedule.length, 120)
})

test('simulateDebtPayoffScenario passes debts through both strategies and picks the requested one', () => {
  const debts = [
    { id: 1, name: 'Credit card', balanceMinor: 100000, annualRateBps: 2400, minimumPaymentMinor: 3000 },
    { id: 2, name: 'Store card', balanceMinor: 50000, annualRateBps: 0, minimumPaymentMinor: 2000 }
  ]
  const scenario = simulateDebtPayoffScenario({ debts, extraMonthlyMinor: 1000, strategy: 'snowball' })
  assert.equal(scenario.chosenStrategy, 'snowball')
  assert.equal(scenario.extraMonthlyMinor, 1000)
  assert.equal(scenario.minimumTotalMinor, 5000)
  assert.ok(scenario.snowball && scenario.avalanche && scenario.baseline)
  assert.deepEqual(scenario.snowball.order, [2, 1])
  assert.deepEqual(scenario.avalanche.order, [1, 2])

  assert.equal(simulateDebtPayoffScenario({ debts, strategy: 'nonsense' }).chosenStrategy, 'avalanche')
  assert.equal(simulateDebtPayoffScenario({ debts, extraMonthlyMinor: -500 }).extraMonthlyMinor, 0)
  assert.equal(simulateDebtPayoffScenario({}).avalanche.neverPaysOff, false)
})

test('runSimulation dispatches every type and rejects unknown types', () => {
  assert.equal(runSimulation('savings', { currentMinor: 100, targetMinor: 100 }).reached, true)
  assert.equal(runSimulation('monthly_budget', { incomeMinor: 100 }).feasible, true)
  assert.equal(runSimulation('affordability', {}).affordable, false)
  assert.equal(runSimulation('emergency_fund', { essentialMonthlyMinor: 100, currentSavingsMinor: 600 }).reached, true)
  assert.equal(runSimulation('what_if', { months: 2, startingBalanceMinor: 100 }).endingBalanceMinor, 100)
  const payoff = runSimulation('debt_payoff', {
    debts: [{ balanceMinor: 1000, annualRateBps: 0, minimumPaymentMinor: 500 }]
  })
  assert.equal(payoff.avalanche.months, 2)
  assert.throws(() => runSimulation('retirement', {}), /Unknown simulation type/)
})
