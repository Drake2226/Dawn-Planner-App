import test from 'node:test'
import assert from 'node:assert/strict'
import {
  comparePayoffStrategies,
  monthlyInterestMinor,
  simulateDebtPayoff,
  simulatePayoffStrategy
} from '../../src/utils/amortization.js'

test('monthlyInterestMinor converts annual basis points to a monthly charge', () => {
  assert.equal(monthlyInterestMinor(100000, 1200), 1000)
  assert.equal(monthlyInterestMinor(100000, 0), 0)
  assert.equal(monthlyInterestMinor(0, 2400), 0)
  // 24% annual = 2% monthly, half-up rounding on 333 cents is 7 cents.
  assert.equal(monthlyInterestMinor(333, 2400), 7)
})

test('simulateDebtPayoff handles zero balance and zero payment', () => {
  const paid = simulateDebtPayoff({ balanceMinor: 0, annualRateBps: 1200, monthlyPaymentMinor: 5000 })
  assert.equal(paid.months, 0)
  assert.equal(paid.neverPaysOff, false)
  assert.equal(paid.totalPaidMinor, 0)
  assert.deepEqual(paid.schedule, [])

  const unpaid = simulateDebtPayoff({ balanceMinor: 50000, annualRateBps: 0, monthlyPaymentMinor: 0 })
  assert.equal(unpaid.neverPaysOff, true)
  assert.equal(unpaid.months, 0)
  assert.deepEqual(unpaid.schedule, [])
})

test('simulateDebtPayoff reports neverPaysOff when payment cannot beat interest', () => {
  const result = simulateDebtPayoff({ balanceMinor: 100000, annualRateBps: 1200, monthlyPaymentMinor: 1000 })
  assert.equal(result.neverPaysOff, true)
  assert.equal(result.months, 0)
  assert.equal(result.totalPaidMinor, 0)
  assert.deepEqual(result.schedule, [])
})

test('simulateDebtPayoff produces a complete amortization schedule', () => {
  const result = simulateDebtPayoff({ balanceMinor: 100000, annualRateBps: 1200, monthlyPaymentMinor: 11000 })
  assert.equal(result.neverPaysOff, false)
  assert.equal(result.months, 10)
  assert.equal(result.totalInterestMinor, 5378)
  assert.equal(result.totalPaidMinor, 105378)
  assert.equal(result.schedule.length, 10)
  assert.deepEqual(result.schedule[0], {
    month: 1, paymentMinor: 11000, interestMinor: 1000, principalMinor: 10000, balanceMinor: 90000
  })
  assert.deepEqual(result.schedule[result.schedule.length - 1], {
    month: 10, paymentMinor: 6378, interestMinor: 63, principalMinor: 6315, balanceMinor: 0
  })
  // Every row is internally consistent and the final balance reaches zero.
  let previousBalance = 100000
  for (const row of result.schedule) {
    assert.equal(row.paymentMinor, row.principalMinor + row.interestMinor)
    assert.equal(row.principalMinor, previousBalance - row.balanceMinor)
    previousBalance = row.balanceMinor
  }
  assert.equal(previousBalance, 0)
  assert.equal(
    result.schedule.reduce((sum, row) => sum + row.interestMinor, 0),
    result.totalInterestMinor
  )
})

test('simulateDebtPayoff handles a zero-interest balance', () => {
  const result = simulateDebtPayoff({ balanceMinor: 30000, annualRateBps: 0, monthlyPaymentMinor: 10000 })
  assert.equal(result.months, 3)
  assert.equal(result.totalInterestMinor, 0)
  assert.equal(result.totalPaidMinor, 30000)
  assert.equal(result.schedule[2].paymentMinor, 10000)
  assert.equal(result.schedule[2].balanceMinor, 0)
})

test('simulatePayoffStrategy returns empty results when there are no active balances', () => {
  const none = simulatePayoffStrategy([])
  assert.equal(none.months, 0)
  assert.equal(none.neverPaysOff, false)
  assert.deepEqual(none.order, [])
  assert.deepEqual(none.debtResults, [])
  assert.deepEqual(none.monthly, [])

  const zeroBalances = simulatePayoffStrategy([
    { id: 1, name: 'Paid', balanceMinor: 0, annualRateBps: 1200, minimumPaymentMinor: 1000 }
  ])
  assert.equal(zeroBalances.months, 0)
  assert.equal(zeroBalances.neverPaysOff, false)
})

test('simulatePayoffStrategy flags a plan that cannot cover interest', () => {
  const result = simulatePayoffStrategy([
    { id: 1, name: 'Loan', balanceMinor: 100000, annualRateBps: 1200, minimumPaymentMinor: 500 }
  ])
  assert.equal(result.neverPaysOff, true)
  assert.equal(result.months, 0)
  // The balance-grows guard trips on the second month after the first row is recorded.
  assert.equal(result.monthly.length, 2)
})

test('simulatePayoffStrategy needs a non-zero total budget', () => {
  const result = simulatePayoffStrategy([
    { id: 1, name: 'Loan', balanceMinor: 100000, annualRateBps: 0, minimumPaymentMinor: 0 }
  ])
  assert.equal(result.neverPaysOff, true)
  assert.equal(result.months, 0)
  assert.deepEqual(result.order, [])
})

test('avalanche and snowball order debts by rate and balance respectively', () => {
  const debts = [
    { id: 1, name: 'Credit card', balanceMinor: 100000, annualRateBps: 2400, minimumPaymentMinor: 3000 },
    { id: 2, name: 'Store card', balanceMinor: 50000, annualRateBps: 0, minimumPaymentMinor: 2000 }
  ]
  const avalanche = simulatePayoffStrategy(debts, { strategy: 'avalanche', extraMonthlyMinor: 1000 })
  const snowball = simulatePayoffStrategy(debts, { strategy: 'snowball', extraMonthlyMinor: 1000 })

  assert.deepEqual(avalanche.order, [1, 2])
  assert.deepEqual(snowball.order, [2, 1])
  assert.equal(avalanche.neverPaysOff, false)
  assert.equal(snowball.neverPaysOff, false)
  assert.equal(avalanche.months, 32)
  assert.equal(avalanche.totalInterestMinor, 38679)
  assert.equal(avalanche.totalPaidMinor, 188679)
  assert.equal(snowball.months, 33)
  assert.equal(snowball.totalInterestMinor, 44599)
  assert.equal(snowball.totalPaidMinor, 194599)
  // Avalanche saves interest over snowball for this debt mix.
  assert.ok(avalanche.totalInterestMinor < snowball.totalInterestMinor)
  // Debt result rows are all paid off.
  for (const row of [...avalanche.debtResults, ...snowball.debtResults]) {
    assert.equal(row.remainingMinor, 0)
    assert.ok(row.months > 0)
    assert.equal(row.paidMinor, (row.id === 1 ? 100000 : 50000) + row.interestMinor)
  }
  const lastMonth = avalanche.monthly[avalanche.monthly.length - 1]
  assert.equal(lastMonth.totalBalanceMinor, 0)
  assert.equal(lastMonth.paymentMinor, lastMonth.interestMinor + (lastMonth.paymentMinor - lastMonth.interestMinor))
})

test('simulatePayoffStrategy keeps paying minimums even with no extra payment', () => {
  const result = simulatePayoffStrategy([
    { id: 1, name: 'Card', balanceMinor: 20000, annualRateBps: 0, minimumPaymentMinor: 5000 }
  ])
  assert.equal(result.months, 4)
  assert.equal(result.totalInterestMinor, 0)
  assert.equal(result.totalPaidMinor, 20000)
  assert.equal(result.monthly[0].paymentMinor, 5000)
})

test('comparePayoffStrategies compares both strategies against the minimum-only baseline', () => {
  const debts = [
    { id: 1, name: 'Credit card', balanceMinor: 100000, annualRateBps: 2400, minimumPaymentMinor: 3000 },
    { id: 2, name: 'Store card', balanceMinor: 50000, annualRateBps: 0, minimumPaymentMinor: 2000 }
  ]
  const comparison = comparePayoffStrategies(debts, { extraMonthlyMinor: 1000 })
  assert.equal(comparison.extraMonthlyMinor, 1000)
  assert.equal(comparison.minimumTotalMinor, 5000)
  assert.equal(comparison.baseline.months, 42)
  assert.equal(comparison.baseline.totalInterestMinor, 55114)
  assert.equal(comparison.avalanche.neverPaysOff, false)
  assert.equal(comparison.snowball.neverPaysOff, false)
  // Extra payments shorten payoff and reduce interest.
  assert.ok(comparison.avalanche.months < comparison.baseline.months)
  assert.ok(comparison.avalanche.totalInterestMinor < comparison.baseline.totalInterestMinor)
})
