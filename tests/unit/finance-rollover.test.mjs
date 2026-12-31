import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ROLLOVER_MODES,
  ROLLOVER_MODE_VALUES,
  computeRollover,
  consumeLotsForSpending,
  expiryPeriodFor,
  lotsAvailableInPeriod,
  nextPeriodKey,
  periodBounds,
  periodKeyOf,
  periodLabel,
  previousPeriodKey,
  rolloverAvailability,
  rolloverStatusTone
} from '../../src/utils/rolloverEngine.js'

test('rollover mode metadata lists every supported mode', () => {
  assert.deepEqual(ROLLOVER_MODE_VALUES, ['none', 'unused', 'overspend', 'both', 'custom'])
  assert.equal(ROLLOVER_MODES.length, 5)
})

test('period helpers compute keys, labels and inclusive bounds', () => {
  assert.equal(periodKeyOf('2025-05-12'), '2025-05')
  assert.equal(periodKeyOf('bad'), '')
  assert.equal(nextPeriodKey('2025-12'), '2026-01')
  assert.equal(nextPeriodKey('2025-01'), '2025-02')
  assert.equal(nextPeriodKey('2025-00'), '')
  assert.equal(nextPeriodKey('bad'), '')
  assert.equal(previousPeriodKey('2025-01'), '2024-12')
  assert.equal(previousPeriodKey('2025-03'), '2025-02')
  assert.equal(previousPeriodKey('bad'), '')
  assert.equal(periodLabel('2025-01'), 'January 2025')
  assert.equal(periodLabel('bad'), 'bad')
  assert.deepEqual(periodBounds('2024-02'), { start: '2024-02-01', end: '2024-02-29' })
  assert.deepEqual(periodBounds('2025-02'), { start: '2025-02-01', end: '2025-02-28' })
  assert.deepEqual(periodBounds('2025-12'), { start: '2025-12-01', end: '2025-12-31' })
  assert.deepEqual(periodBounds('bad'), { start: '', end: '' })
})

test('expiryPeriodFor counts the destination period as the first eligible period', () => {
  assert.equal(expiryPeriodFor('2025-02', 1), '2025-02')
  assert.equal(expiryPeriodFor('2025-02', 3), '2025-04')
  assert.equal(expiryPeriodFor('2025-12', 2), '2026-01')
  assert.equal(expiryPeriodFor('2025-02', 0), null)
  assert.equal(expiryPeriodFor('2025-02', null), null)
  assert.equal(expiryPeriodFor('2025-02', 'abc'), null)
  assert.equal(expiryPeriodFor('', 3), null)
})

test('computeRollover with mode none never carries anything', () => {
  const result = computeRollover({ budgetMinor: 10000, spentMinor: 6000, mode: 'none' })
  assert.deepEqual(result, {
    mode: 'none',
    unusedMinor: 4000,
    overspendMinor: 0,
    carryUnusedMinor: 0,
    carryOverspendMinor: 0,
    rolloverMinor: 0,
    capped: false
  })
})

test('computeRollover carries unused budget and respects the carry cap', () => {
  assert.equal(computeRollover({ budgetMinor: 10000, spentMinor: 6000, mode: 'unused' }).rolloverMinor, 4000)
  assert.equal(computeRollover({ budgetMinor: 10000, spentMinor: 6000, mode: 'both' }).rolloverMinor, 4000)
  assert.equal(computeRollover({ budgetMinor: 10000, spentMinor: 6000, mode: 'custom' }).rolloverMinor, 4000)

  const capped = computeRollover({
    budgetMinor: 10000, spentMinor: 6000, mode: 'unused', maxCarryMinor: 2500
  })
  assert.equal(capped.carryUnusedMinor, 2500)
  assert.equal(capped.rolloverMinor, 2500)
  assert.equal(capped.capped, true)

  const exactlyAtCap = computeRollover({
    budgetMinor: 10000, spentMinor: 6000, mode: 'unused', maxCarryMinor: 4000
  })
  assert.equal(exactlyAtCap.rolloverMinor, 4000)
  assert.equal(exactlyAtCap.capped, false)

  const cappedAtZero = computeRollover({
    budgetMinor: 10000, spentMinor: 6000, mode: 'unused', maxCarryMinor: 0
  })
  assert.equal(cappedAtZero.rolloverMinor, 0)
  assert.equal(cappedAtZero.capped, true)
})

test('computeRollover carries overspending as a negative amount with its own cap', () => {
  const overspent = computeRollover({ budgetMinor: 10000, spentMinor: 13000, mode: 'overspend' })
  assert.equal(overspent.unusedMinor, 0)
  assert.equal(overspent.overspendMinor, 3000)
  assert.equal(overspent.carryOverspendMinor, 3000)
  assert.equal(overspent.rolloverMinor, -3000)
  assert.equal(overspent.capped, false)

  const both = computeRollover({ budgetMinor: 10000, spentMinor: 13000, mode: 'both' })
  assert.equal(both.rolloverMinor, -3000)

  const capped = computeRollover({
    budgetMinor: 10000, spentMinor: 13000, mode: 'overspend', maxOverspendMinor: 1000
  })
  assert.equal(capped.carryOverspendMinor, 1000)
  assert.equal(capped.rolloverMinor, -1000)
  assert.equal(capped.capped, true)

  // Unused-only mode ignores overspending entirely.
  const unusedOnly = computeRollover({ budgetMinor: 10000, spentMinor: 13000, mode: 'unused' })
  assert.equal(unusedOnly.rolloverMinor, 0)
  assert.equal(unusedOnly.overspendMinor, 3000)
  assert.equal(unusedOnly.carryOverspendMinor, 0)
})

test('computeRollover clamps bad inputs and defaults unknown modes to none', () => {
  const result = computeRollover({
    budgetMinor: -500, spentMinor: -100, mode: 'mystery', maxCarryMinor: 100
  })
  assert.equal(result.mode, 'none')
  assert.equal(result.unusedMinor, 0)
  assert.equal(result.rolloverMinor, 0)

  const negativeCaps = computeRollover({
    budgetMinor: 10000, spentMinor: 6000, mode: 'unused', maxCarryMinor: -50, maxOverspendMinor: -10
  })
  assert.equal(negativeCaps.rolloverMinor, 0)
  assert.equal(negativeCaps.capped, true)

  const exactSpend = computeRollover({ budgetMinor: 10000, spentMinor: 10000, mode: 'both' })
  assert.equal(exactSpend.rolloverMinor, 0)
  assert.equal(exactSpend.capped, false)
})

test('lotsAvailableInPeriod filters by remaining balance, availability and expiry', () => {
  const lots = [
    { id: 1, remaining_minor: 500, available_period: '2025-02', expires_period: null },
    { id: 2, remaining_minor: 0, available_period: '2025-01', expires_period: null },
    { id: 3, remaining_minor: 100, available_period: '2025-03', expires_period: null },
    { id: 4, remaining_minor: 200, available_period: '2025-01', expires_period: '2025-02' },
    { id: 5, remaining_minor: 300, available_period: '2025-01', expires_period: '2025-01' }
  ]
  assert.deepEqual(lotsAvailableInPeriod(lots, '2025-02').map(lot => lot.id), [1, 4])
  assert.deepEqual(lotsAvailableInPeriod(lots, '2025-03').map(lot => lot.id), [1, 3])
  assert.deepEqual(lotsAvailableInPeriod(lots, '2025-01').map(lot => lot.id), [4, 5])
  assert.deepEqual(lotsAvailableInPeriod(lots, '2024-12'), [])
  assert.deepEqual(lotsAvailableInPeriod(null, '2025-01'), [])
})

test('rolloverAvailability combines base budget, eligible lots, carry and adjustments', () => {
  const lots = [
    { id: 1, remaining_minor: 1500, available_period: '2025-02', expires_period: null },
    { id: 2, remaining_minor: 900, available_period: '2025-03', expires_period: null },
    { id: 3, remaining_minor: 500, available_period: '2025-01', expires_period: '2025-01' }
  ]
  const result = rolloverAvailability({
    baseBudgetMinor: 10000,
    lots,
    overspendCarryMinor: -3000,
    adjustmentsMinor: -500,
    period: '2025-02'
  })
  assert.equal(result.baseMinor, 10000)
  assert.equal(result.lotsMinor, 1500)
  assert.equal(result.overspendCarryMinor, -3000)
  assert.equal(result.adjustmentsMinor, -500)
  assert.equal(result.availableMinor, 8000)
  assert.deepEqual(result.eligibleLots.map(lot => lot.id), [1])
})

test('rolloverAvailability ignores positive overspend carry and floors availability at zero', () => {
  const result = rolloverAvailability({
    baseBudgetMinor: 1000,
    lots: [],
    overspendCarryMinor: 500,
    adjustmentsMinor: -5000,
    period: '2025-02'
  })
  assert.equal(result.overspendCarryMinor, 0)
  assert.equal(result.availableMinor, 0)

  const positiveAdjustment = rolloverAvailability({
    baseBudgetMinor: 1000, lots: [], adjustmentsMinor: 750, period: '2025-02'
  })
  assert.equal(positiveAdjustment.availableMinor, 1750)
})

test('consumeLotsForSpending only draws from lots after base budget and positive adjustments', () => {
  const lots = [
    { id: 1, remaining_minor: 1000, available_period: '2025-02' },
    { id: 2, remaining_minor: 2000, available_period: '2025-02' },
    { id: 3, remaining_minor: 500, available_period: '2025-03' }
  ]
  const updates = consumeLotsForSpending({
    lots, baseBudgetMinor: 5000, adjustmentsMinor: 1000, spentMinor: 7500, period: '2025-02'
  })
  assert.deepEqual(updates, [
    { id: 1, remaining_minor: 0 },
    { id: 2, remaining_minor: 1500 }
  ])

  // Spending covered by base budget leaves lots untouched.
  assert.deepEqual(
    consumeLotsForSpending({ lots, baseBudgetMinor: 5000, adjustmentsMinor: 0, spentMinor: 5000, period: '2025-02' }),
    []
  )
  // Negative adjustments reduce the base cover and therefore draw more from lots.
  const withNegativeAdjustment = consumeLotsForSpending({
    lots, baseBudgetMinor: 5000, adjustmentsMinor: -2000, spentMinor: 5000, period: '2025-02'
  })
  assert.deepEqual(withNegativeAdjustment, [
    { id: 1, remaining_minor: 0 },
    { id: 2, remaining_minor: 1000 }
  ])
  // Lots that only become available in a later period are never consumed early.
  assert.deepEqual(
    consumeLotsForSpending({
      lots: [
        { id: 3, remaining_minor: 500, available_period: '2025-03' },
        { id: 4, remaining_minor: 700, available_period: '2025-04' }
      ],
      baseBudgetMinor: 0,
      adjustmentsMinor: 0,
      spentMinor: 10000,
      period: '2025-03'
    }),
    [{ id: 3, remaining_minor: 0 }]
  )
})

test('rolloverStatusTone maps amounts to tones', () => {
  assert.equal(rolloverStatusTone(500), 'mint')
  assert.equal(rolloverStatusTone(-1), 'rose')
  assert.equal(rolloverStatusTone(0), 'lavender')
})
