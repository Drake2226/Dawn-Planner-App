import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FORECAST_LABELS,
  buildForecastEvents,
  eventsByLabel,
  forecastCashFlow,
  monthlyDates,
  nextOccurrence
} from '../../src/utils/cashflow.js'

test('forecast labels and re-exported recurrence helper are available', () => {
  assert.deepEqual(FORECAST_LABELS, ['actual', 'confirmed', 'estimated'])
  assert.equal(nextOccurrence('2025-01-31', 'monthly', '2025-02-28'), '2025-03-31')
})

test('monthlyDates anchors to a day-of-month and clamps short months', () => {
  assert.deepEqual(
    monthlyDates(31, '2025-01-15', '2025-04-30'),
    ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30']
  )
  assert.deepEqual(
    monthlyDates(1, '2025-01-15', '2025-04-01'),
    ['2025-02-01', '2025-03-01', '2025-04-01']
  )
  assert.deepEqual(
    monthlyDates(15, '2025-01-15', '2025-03-14'),
    ['2025-01-15', '2025-02-15']
  )
  assert.deepEqual(monthlyDates(29, '2024-01-01', '2024-04-30'), ['2024-01-29', '2024-02-29', '2024-03-29', '2024-04-29'])
  assert.deepEqual(monthlyDates(31, '2025-01-01', '2025-03-31', { limit: 2 }), ['2025-01-31', '2025-02-28'])
  assert.deepEqual(monthlyDates(1, 'bad', '2025-01-01'), [])
  assert.deepEqual(monthlyDates(1, '2025-01-01', 'bad'), [])
  assert.deepEqual(monthlyDates(1, '2025-04-01', '2025-01-01'), [])
})

test('buildForecastEvents merges actual, confirmed and estimated sources with correct signs', () => {
  const events = buildForecastEvents({
    today: '2025-01-15',
    horizonDays: 30,
    transactions: [
      { id: 1, type: 'expense', amount_minor: 5000, category: 'Food', note: 'Groceries', transaction_date: '2025-01-20' },
      { id: 2, type: 'expense', amount_minor: 9000, category: 'Food', transaction_date: '2025-01-10' },
      { id: 3, type: 'income', amount_minor: 20000, category: 'Income', transaction_date: '2025-01-25' },
      { id: 4, type: 'expense', amount_minor: 7000, category: 'Food', transaction_date: '2025-01-22', voided_at: '2025-01-16' }
    ],
    billOccurrences: [
      { id: 11, bill_id: 5, occurrence_date: '2025-01-18', expected_amount_minor: 7000, status: 'upcoming', bill_name: 'Electric', bill_category: 'Bills' },
      { id: 12, bill_id: 5, occurrence_date: '2025-01-19', expected_amount_minor: 7000, status: 'paid', bill_name: 'Electric' }
    ],
    bills: [
      { id: 5, name: 'Electric', category: 'Bills', amount_minor: 7000, frequency: 'monthly', due_date: '2025-01-18', active: 1, archived: 0 }
    ],
    subscriptionOccurrences: [
      { id: 21, subscription_id: 9, occurrence_date: '2025-01-22', expected_amount_minor: 1500, status: 'upcoming', subscription_name: 'Stream', category: 'Bills' }
    ],
    subscriptions: [
      { id: 9, name: 'Stream', status: 'active', amount_minor: 1600, next_billing_date: '2025-01-22', billing_frequency: 'monthly', category: 'Bills' },
      { id: 10, name: 'Music', status: 'active', amount_minor: 800, next_billing_date: '2025-02-01', billing_frequency: 'monthly', category: 'Bills' }
    ],
    debts: [
      { id: 31, name: 'Loan', status: 'active', current_balance_minor: 100000, minimum_payment_minor: 5000, interest_rate_bps: 0, start_date: '2025-01-10', due_date: '2025-01-28' },
      { id: 32, name: 'Card', status: 'active', current_balance_minor: 50000, minimum_payment_minor: 1000, interest_rate_bps: 0, start_date: '2025-01-10' }
    ],
    incomeOverrideMinor: null,
    historicalMonthlyIncomeMinor: 40000,
    incomeDayOfMonth: 16,
    assumptions: { discretionaryMonthlyMinor: 31000 }
  })

  assert.deepEqual(
    events.map(event => [event.date, event.amountMinor, event.label, event.source]),
    [
      ['2025-01-15', -17000, 'estimated', 'discretionary'],
      ['2025-01-16', 40000, 'estimated', 'income_history'],
      ['2025-01-18', -7000, 'confirmed', 'bill'],
      ['2025-01-20', -5000, 'actual', 'transaction'],
      ['2025-01-22', -1500, 'confirmed', 'subscription'],
      ['2025-01-25', 20000, 'actual', 'transaction'],
      ['2025-01-28', -5000, 'confirmed', 'debt'],
      ['2025-02-01', -31000, 'estimated', 'discretionary'],
      ['2025-02-01', -800, 'estimated', 'subscription'],
      ['2025-02-10', -1000, 'estimated', 'debt']
    ]
  )
  // Events are sorted by date then id.
  const dates = events.map(event => event.date)
  assert.deepEqual(dates, [...dates].sort())
  assert.equal(events.find(event => event.source === 'bill').name, 'Electric')
  assert.equal(events.find(event => event.source === 'subscription').category, 'Bills')
  assert.equal(events.find(event => event.source === 'debt').category, 'Debt')
  assert.equal(events.find(event => event.source === 'transaction' && event.amountMinor > 0).category, 'Income')
  assert.equal(events.find(event => event.source === 'income_history').amountMinor, 40000)

  const summary = eventsByLabel(events)
  assert.deepEqual(summary, {
    actual: { count: 2, amountMinor: 15000 },
    confirmed: { count: 3, amountMinor: -13500 },
    estimated: { count: 5, amountMinor: -9800 }
  })
})

test('buildForecastEvents adds partial current-month estimates for mid-month starts', () => {
  const events = buildForecastEvents({
    today: '2025-01-15',
    horizonDays: 30,
    incomeOverrideMinor: 60000
  })
  assert.deepEqual(
    events.map(event => [event.date, event.amountMinor, event.label, event.source]),
    [
      ['2025-01-15', 32903, 'estimated', 'income_override'],
      ['2025-02-01', 60000, 'estimated', 'income_override']
    ]
  )
  const onMonthStart = buildForecastEvents({ today: '2025-02-01', horizonDays: 30, incomeOverrideMinor: 60000 })
  assert.deepEqual(
    onMonthStart.map(event => [event.date, event.amountMinor]),
    [['2025-02-01', 60000], ['2025-03-01', 60000]]
  )
})

test('buildForecastEvents expands recurring transactions and suppresses duplicate income estimates', () => {
  const events = buildForecastEvents({
    today: '2025-01-15',
    horizonDays: 30,
    transactions: [
      {
        id: 1, type: 'income', amount_minor: 10000, category: 'Salary', note: 'Weekly pay',
        is_recurring: 1, recurrence: 'weekly', next_date: '2025-01-16'
      },
      {
        id: 2, type: 'expense', amount_minor: 1000, category: 'Food',
        is_recurring: 1, recurrence: 'weekly', next_date: '2025-01-20'
      },
      // A materialized child occurrence is treated as an actual future-dated entry.
      {
        id: 3, type: 'expense', amount_minor: 1000, category: 'Food',
        is_recurring: 1, recurrence: 'weekly', next_date: '2025-01-20', parent_id: 2,
        transaction_date: '2025-01-18'
      }
    ],
    historicalMonthlyIncomeMinor: 40000,
    incomeDayOfMonth: 16
  })
  assert.deepEqual(
    events.map(event => [event.date, event.amountMinor, event.label, event.source]),
    [
      ['2025-01-16', 10000, 'confirmed', 'recurring_transaction'],
      ['2025-01-18', -1000, 'actual', 'transaction'],
      ['2025-01-20', -1000, 'confirmed', 'recurring_transaction'],
      ['2025-01-23', 10000, 'confirmed', 'recurring_transaction'],
      ['2025-01-27', -1000, 'confirmed', 'recurring_transaction'],
      ['2025-01-30', 10000, 'confirmed', 'recurring_transaction'],
      ['2025-02-03', -1000, 'confirmed', 'recurring_transaction'],
      ['2025-02-06', 10000, 'confirmed', 'recurring_transaction'],
      ['2025-02-10', -1000, 'confirmed', 'recurring_transaction'],
      ['2025-02-13', 10000, 'confirmed', 'recurring_transaction']
    ]
  )
  // With no recurring income, the historical estimate is used instead.
  const history = buildForecastEvents({
    today: '2025-01-15', horizonDays: 30, historicalMonthlyIncomeMinor: 40000, incomeDayOfMonth: 16
  })
  assert.deepEqual(history.map(event => [event.date, event.amountMinor, event.source]), [
    ['2025-01-16', 40000, 'income_history']
  ])
})

test('buildForecastEvents respects assumption switches', () => {
  const allOff = buildForecastEvents({
    today: '2025-01-15',
    horizonDays: 30,
    transactions: [
      { id: 1, type: 'expense', amount_minor: 5000, category: 'Food', transaction_date: '2025-01-20' },
      { id: 2, type: 'income', amount_minor: 10000, is_recurring: 1, recurrence: 'weekly', next_date: '2025-01-16' }
    ],
    billOccurrences: [
      { id: 3, bill_id: 5, occurrence_date: '2025-01-18', expected_amount_minor: 7000, status: 'upcoming' }
    ],
    bills: [{ id: 5, name: 'Electric', amount_minor: 7000, frequency: 'monthly', due_date: '2025-01-18', active: 1 }],
    subscriptionOccurrences: [
      { id: 4, subscription_id: 9, occurrence_date: '2025-01-22', expected_amount_minor: 1500, status: 'upcoming' }
    ],
    subscriptions: [{ id: 9, name: 'Stream', status: 'active', amount_minor: 1600, next_billing_date: '2025-01-22' }],
    debts: [{ id: 6, name: 'Loan', status: 'active', current_balance_minor: 100000, minimum_payment_minor: 5000, due_date: '2025-01-28' }],
    historicalMonthlyIncomeMinor: 40000,
    incomeOverrideMinor: 50000,
    assumptions: {
      includeConfirmed: false,
      includeRecurring: false,
      includeBills: false,
      includeSubscriptions: false,
      includeDebtMinimums: false,
      discretionaryMonthlyMinor: 0
    }
  })
  assert.deepEqual(allOff, [])

  // With only confirmed events disabled, scheduled estimates still appear but actuals do not.
  const estimatesOnly = buildForecastEvents({
    today: '2025-01-15',
    horizonDays: 30,
    transactions: [
      { id: 1, type: 'expense', amount_minor: 5000, category: 'Food', transaction_date: '2025-01-20' }
    ],
    bills: [{ id: 5, name: 'Electric', amount_minor: 7000, frequency: 'monthly', due_date: '2025-01-18', active: 1 }],
    debts: [
      { id: 6, name: 'Loan', status: 'active', current_balance_minor: 100000, minimum_payment_minor: 5000, due_date: '2025-01-28' }
    ],
    assumptions: { includeConfirmed: false }
  })
  assert.deepEqual(
    estimatesOnly.map(event => [event.date, event.amountMinor, event.label, event.source]),
    [
      ['2025-01-18', -7000, 'estimated', 'bill'],
      ['2025-01-28', -5000, 'estimated', 'debt']
    ]
  )
})

test('buildForecastEvents skips inactive bills, paused subscriptions, paid debts and zero amounts', () => {
  const events = buildForecastEvents({
    today: '2025-01-15',
    horizonDays: 30,
    bills: [
      { id: 1, name: 'Archived', amount_minor: 1000, frequency: 'monthly', due_date: '2025-01-16', active: 1, archived: 1 },
      { id: 2, name: 'Paused', amount_minor: 1000, frequency: 'monthly', due_date: '2025-01-16', active: 0, archived: 0 },
      { id: 3, name: 'Zero', amount_minor: 0, frequency: 'monthly', due_date: '2025-01-16', active: 1, archived: 0 },
      { id: 4, name: 'Ended', amount_minor: 1000, frequency: 'monthly', due_date: '2025-01-16', active: 1, archived: 0, end_date: '2025-01-01' },
      { id: 5, name: 'Monthly', amount_minor: 1000, frequency: 'monthly', due_date: '2025-01-16', active: 1, archived: 0 }
    ],
    subscriptions: [
      { id: 9, name: 'Paused', status: 'paused', amount_minor: 1000, next_billing_date: '2025-01-16' },
      { id: 10, name: 'Cancelled', status: 'cancelled', amount_minor: 1000, next_billing_date: '2025-01-16' },
      { id: 11, name: 'Active', status: 'active', amount_minor: 1000, next_billing_date: '2025-01-16' }
    ],
    debts: [
      { id: 20, name: 'Paid', status: 'paid', current_balance_minor: 100000, minimum_payment_minor: 5000, due_date: '2025-01-20' },
      { id: 21, name: 'Archived', status: 'archived', current_balance_minor: 100000, minimum_payment_minor: 5000, due_date: '2025-01-20' },
      { id: 22, name: 'No minimum', status: 'active', current_balance_minor: 100000, minimum_payment_minor: 0, due_date: '2025-01-20' },
      { id: 23, name: 'Zero balance', status: 'active', current_balance_minor: 0, minimum_payment_minor: 5000, due_date: '2025-01-20' }
    ]
  })
  assert.deepEqual(
    events.map(event => [event.date, event.source, event.name, event.amountMinor]),
    [
      ['2025-01-16', 'bill', 'Monthly', -1000],
      ['2025-01-16', 'subscription', 'Active', -1000]
    ]
  )
})

test('buildForecastEvents marks debt due-date occurrences confirmed and projects minimums', () => {
  const events = buildForecastEvents({
    today: '2025-01-15',
    horizonDays: 90,
    debts: [
      {
        id: 1, name: 'Loan', status: 'active', current_balance_minor: 30000,
        minimum_payment_minor: 10000, interest_rate_bps: 0,
        start_date: '2025-01-10', due_date: '2025-01-20', payment_frequency: 'monthly'
      }
    ]
  })
  // Payoff takes 3 months, so only 3 projected payments appear; the first is the confirmed due date.
  assert.deepEqual(
    events.map(event => [event.date, event.amountMinor, event.label]),
    [
      ['2025-01-20', -10000, 'confirmed'],
      ['2025-02-20', -10000, 'estimated'],
      ['2025-03-20', -10000, 'estimated']
    ]
  )
})

test('forecastCashFlow projects daily and monthly balances and emits warnings', () => {
  const today = '2025-01-15'
  const events = [
    { id: 'a', date: '2025-01-16', amountMinor: 50000 },
    { id: 'b', date: '2025-01-16', amountMinor: -30000 },
    { id: 'c', date: '2025-01-18', amountMinor: -130000 },
    { id: 'd', date: '2025-01-20', amountMinor: 10000 }
  ]
  const result = forecastCashFlow({ today, horizonDays: 5, openingBalanceMinor: 100000, events, bufferMinor: 20000 })
  assert.equal(result.today, today)
  assert.equal(result.horizonDays, 5)
  assert.equal(result.endDate, '2025-01-19')
  assert.equal(result.openingBalanceMinor, 100000)
  assert.equal(result.totalInflowsMinor, 50000)
  assert.equal(result.totalOutflowsMinor, 160000)
  assert.equal(result.netChangeMinor, -110000)
  assert.equal(result.projectedEndMinor, -10000)
  assert.equal(result.lowestBalanceMinor, -10000)
  assert.equal(result.lowestDate, '2025-01-18')
  assert.equal(result.bufferMinor, 20000)
  assert.equal(result.shortfallMinor, 30000)
  assert.equal(result.isNegative, true)
  assert.equal(result.belowBuffer, true)
  assert.equal(result.warnings.length, 1)
  assert.equal(result.warnings[0].code, 'negative_balance')
  assert.equal(result.warnings[0].severity, 'high')
  assert.equal(result.warnings[0].date, '2025-01-18')
  assert.equal(result.warnings[0].amountMinor, 10000)

  assert.deepEqual(
    result.daily.map(row => [row.date, row.inflowMinor, row.outflowMinor, row.netMinor, row.balanceMinor]),
    [
      ['2025-01-15', 0, 0, 0, 100000],
      ['2025-01-16', 50000, 30000, 20000, 120000],
      ['2025-01-17', 0, 0, 0, 120000],
      ['2025-01-18', 0, 130000, -130000, -10000],
      ['2025-01-19', 0, 0, 0, -10000]
    ]
  )
  assert.equal(result.daily[1].events.length, 2)
  assert.deepEqual(result.monthly, [{
    month: '2025-01', inflowMinor: 50000, outflowMinor: 160000, netMinor: -110000, closingBalanceMinor: -10000
  }])
})

test('forecastCashFlow warns below a buffer without going negative and stays quiet otherwise', () => {
  const below = forecastCashFlow({
    today: '2025-01-15', horizonDays: 3, openingBalanceMinor: 100000, events: [], bufferMinor: 150000
  })
  assert.equal(below.isNegative, false)
  assert.equal(below.belowBuffer, true)
  assert.equal(below.shortfallMinor, 50000)
  assert.equal(below.warnings.length, 1)
  assert.equal(below.warnings[0].code, 'below_buffer')
  assert.equal(below.warnings[0].severity, 'medium')
  assert.equal(below.warnings[0].amountMinor, 50000)

  const quiet = forecastCashFlow({
    today: '2025-01-15', horizonDays: 3, openingBalanceMinor: 100000, events: [], bufferMinor: 0
  })
  assert.equal(quiet.isNegative, false)
  assert.equal(quiet.belowBuffer, false)
  assert.equal(quiet.shortfallMinor, 0)
  assert.deepEqual(quiet.warnings, [])
  assert.equal(quiet.lowestDate, '2025-01-15')

  const exactBuffer = forecastCashFlow({
    today: '2025-01-15', horizonDays: 1, openingBalanceMinor: 50000, bufferMinor: 50000
  })
  assert.equal(exactBuffer.belowBuffer, false)
  assert.deepEqual(exactBuffer.warnings, [])
})

test('forecastCashFlow spans months and clamps the horizon', () => {
  const result = forecastCashFlow({
    today: '2025-01-30', horizonDays: 4, openingBalanceMinor: 1000,
    events: [
      { id: 'a', date: '2025-01-31', amountMinor: -400 },
      { id: 'b', date: '2025-02-01', amountMinor: 200 }
    ]
  })
  assert.equal(result.endDate, '2025-02-02')
  assert.deepEqual(
    result.daily.map(row => [row.date, row.balanceMinor]),
    [['2025-01-30', 1000], ['2025-01-31', 600], ['2025-02-01', 800], ['2025-02-02', 800]]
  )
  assert.deepEqual(result.monthly.map(row => [row.month, row.closingBalanceMinor]), [
    ['2025-01', 600],
    ['2025-02', 800]
  ])
  assert.equal(result.projectedEndMinor, 800)

  const huge = forecastCashFlow({ today: '2025-01-01', horizonDays: 99999 })
  assert.equal(huge.horizonDays, 3660)
  const defaulted = forecastCashFlow({ today: '2025-01-01', horizonDays: 0 })
  assert.equal(defaulted.horizonDays, 30)
})

test('eventsByLabel buckets unknown labels under estimated and handles empty input', () => {
  assert.deepEqual(eventsByLabel(), {
    actual: { count: 0, amountMinor: 0 },
    confirmed: { count: 0, amountMinor: 0 },
    estimated: { count: 0, amountMinor: 0 }
  })
  const summary = eventsByLabel([
    { label: 'actual', amountMinor: 100 },
    { label: 'confirmed', amountMinor: -50 },
    { label: 'estimated', amountMinor: -25 },
    { label: 'mystery', amountMinor: 10 },
    { amountMinor: 5 }
  ])
  assert.deepEqual(summary, {
    actual: { count: 1, amountMinor: 100 },
    confirmed: { count: 1, amountMinor: -50 },
    estimated: { count: 3, amountMinor: -10 }
  })
})
