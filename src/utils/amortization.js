// Integer-only debt amortization and payoff planning. All amounts are minor units,
// rates are annual basis points. Results are estimates and never mutate data.
import { mulDivRound } from './money.js'

const MAX_MONTHS = 1200

export function monthlyInterestMinor(balanceMinor, annualRateBps) {
  return mulDivRound(balanceMinor, annualRateBps, 120000)
}

export function simulateDebtPayoff({ balanceMinor, annualRateBps = 0, monthlyPaymentMinor = 0 }) {
  let balance = Math.max(0, Number(balanceMinor) || 0)
  const bps = Math.max(0, Number(annualRateBps) || 0)
  const payment = Math.max(0, Number(monthlyPaymentMinor) || 0)
  if (balance === 0) return { months: 0, totalInterestMinor: 0, totalPaidMinor: 0, neverPaysOff: false, schedule: [] }
  if (payment === 0) return { months: 0, totalInterestMinor: 0, totalPaidMinor: 0, neverPaysOff: true, schedule: [] }

  let totalInterest = 0
  let totalPaid = 0
  let months = 0
  const schedule = []
  while (balance > 0 && months < MAX_MONTHS) {
    const interest = monthlyInterestMinor(balance, bps)
    if (payment <= interest) {
      return { months: 0, totalInterestMinor: 0, totalPaidMinor: 0, neverPaysOff: true, schedule: [] }
    }
    const principal = Math.min(balance, payment - interest)
    const paid = principal + interest
    balance -= principal
    totalInterest += interest
    totalPaid += paid
    months += 1
    schedule.push({ month: months, paymentMinor: paid, interestMinor: interest, principalMinor: principal, balanceMinor: balance })
  }
  return { months, totalInterestMinor: totalInterest, totalPaidMinor: totalPaid, neverPaysOff: balance > 0, schedule }
}

// Simulates a combined payoff plan across debts. Total monthly budget is held
// constant; minimums are paid first and the remainder targets one debt by strategy.
export function simulatePayoffStrategy(debts = [], { strategy = 'avalanche', extraMonthlyMinor = 0 } = {}) {
  const items = debts
    .filter(debt => Number(debt.balanceMinor) > 0)
    .map(debt => ({
      id: debt.id ?? null,
      name: debt.name || 'Debt',
      balanceMinor: Math.max(0, Number(debt.balanceMinor) || 0),
      annualRateBps: Math.max(0, Number(debt.annualRateBps) || 0),
      minimumPaymentMinor: Math.max(0, Number(debt.minimumPaymentMinor) || 0),
      months: 0,
      interestMinor: 0,
      paidMinor: 0
    }))
  if (!items.length) {
    return { months: 0, totalInterestMinor: 0, totalPaidMinor: 0, neverPaysOff: false, order: [], debtResults: [], monthly: [] }
  }
  const minimumTotal = items.reduce((sum, item) => sum + item.minimumPaymentMinor, 0)
  const budget = minimumTotal + Math.max(0, Number(extraMonthlyMinor) || 0)
  if (budget <= 0) {
    return { months: 0, totalInterestMinor: 0, totalPaidMinor: 0, neverPaysOff: true, order: [], debtResults: [], monthly: [] }
  }

  const priority = [...items].sort((a, b) => {
    if (strategy === 'snowball') {
      return a.balanceMinor - b.balanceMinor || b.annualRateBps - a.annualRateBps
    }
    return b.annualRateBps - a.annualRateBps || a.balanceMinor - b.balanceMinor
  })
  const order = priority.map(item => item.id ?? item.name)

  let months = 0
  let previousTotal = items.reduce((sum, item) => sum + item.balanceMinor, 0)
  const monthly = []
  while (items.some(item => item.balanceMinor > 0) && months < MAX_MONTHS) {
    months += 1
    let available = budget
    let paidThisMonth = 0
    let interestThisMonth = 0
    // Interest accrues first.
    for (const item of items) {
      if (item.balanceMinor <= 0) continue
      const interest = monthlyInterestMinor(item.balanceMinor, item.annualRateBps)
      item.balanceMinor += interest
      item.interestMinor += interest
      interestThisMonth += interest
    }
    // Minimum payments.
    for (const item of items) {
      if (item.balanceMinor <= 0) continue
      const due = Math.min(item.minimumPaymentMinor, available)
      if (due <= 0) continue
      const paid = Math.min(item.balanceMinor, due)
      item.balanceMinor -= paid
      item.paidMinor += paid
      paidThisMonth += paid
      available -= paid
      if (item.balanceMinor === 0 && item.months === 0) item.months = months
    }
    // Snowball / avalanche target with remaining budget.
    for (const target of priority) {
      if (available <= 0) break
      if (target.balanceMinor <= 0) continue
      const paid = Math.min(target.balanceMinor, available)
      target.balanceMinor -= paid
      target.paidMinor += paid
      paidThisMonth += paid
      available -= paid
      if (target.balanceMinor === 0 && target.months === 0) target.months = months
    }
    const totalBalance = items.reduce((sum, item) => sum + item.balanceMinor, 0)
    monthly.push({
      month: months,
      paymentMinor: paidThisMonth,
      interestMinor: interestThisMonth,
      totalBalanceMinor: totalBalance
    })
    // Guard against a month where interest grows faster than the total budget.
    if (totalBalance >= previousTotal && months > 1) {
      return {
        months: 0,
        totalInterestMinor: items.reduce((sum, item) => sum + item.interestMinor, 0),
        totalPaidMinor: items.reduce((sum, item) => sum + item.paidMinor, 0),
        neverPaysOff: true,
        order,
        debtResults: items.map(item => ({
          id: item.id, name: item.name, months: item.months, interestMinor: item.interestMinor,
          paidMinor: item.paidMinor, remainingMinor: item.balanceMinor
        })),
        monthly
      }
    }
    previousTotal = totalBalance
  }
  const neverPaysOff = items.some(item => item.balanceMinor > 0)
  const totalInterestMinor = items.reduce((sum, item) => sum + item.interestMinor, 0)
  const totalPaidMinor = items.reduce((sum, item) => sum + item.paidMinor, 0)
  return {
    months: neverPaysOff ? 0 : months,
    totalInterestMinor,
    totalPaidMinor,
    neverPaysOff,
    order,
    debtResults: items.map(item => ({
      id: item.id,
      name: item.name,
      months: item.months,
      interestMinor: item.interestMinor,
      paidMinor: item.paidMinor,
      remainingMinor: item.balanceMinor
    })),
    monthly
  }
}

export function comparePayoffStrategies(debts = [], { extraMonthlyMinor = 0 } = {}) {
  const snowball = simulatePayoffStrategy(debts, { strategy: 'snowball', extraMonthlyMinor })
  const avalanche = simulatePayoffStrategy(debts, { strategy: 'avalanche', extraMonthlyMinor })
  const minimumTotal = debts.reduce((sum, debt) => sum + (Number(debt.minimumPaymentMinor) || 0), 0)
  const baseline = simulatePayoffStrategy(
    debts.map(debt => ({ ...debt, minimumPaymentMinor: debt.minimumPaymentMinor })),
    { strategy: 'avalanche', extraMonthlyMinor: 0 }
  )
  return {
    snowball,
    avalanche,
    baseline,
    extraMonthlyMinor: Number(extraMonthlyMinor) || 0,
    minimumTotalMinor: minimumTotal
  }
}
