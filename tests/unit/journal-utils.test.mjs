import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateStreaks } from '../../src/utils/streaks.js'
import { addDays, addMonths, buildMonthGrid, diffDays, endOfMonth, isValidISO, monthDates, shiftMonth } from '../../src/utils/dates.js'

test('streaks ignore duplicate dates and compute current, longest and total active days', () => {
  const dates = [
    '2026-01-01',
    '2026-01-01',
    '2026-01-02',
    '2026-01-03',
    '2026-01-05',
    '2026-01-06',
    '2026-01-06',
    'bad-date',
    '',
    null
  ]
  const result = calculateStreaks(dates, '2026-01-06')
  assert.equal(result.current, 2)
  assert.equal(result.longest, 3)
  assert.equal(result.totalDays, 5)
})

test('current streak stays alive when the last entry was yesterday', () => {
  const dates = ['2026-02-27', '2026-02-28', '2026-03-01']
  const onMarchFirst = calculateStreaks(dates, '2026-03-01')
  assert.equal(onMarchFirst.current, 3)
  const onMarchSecond = calculateStreaks(dates, '2026-03-02')
  assert.equal(onMarchSecond.current, 3)
  const onMarchFourth = calculateStreaks(dates, '2026-03-04')
  assert.equal(onMarchFourth.current, 0)
  assert.equal(onMarchFourth.longest, 3)
})

test('streak calculation spans year boundaries and empty input is zero', () => {
  const acrossYear = calculateStreaks(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02'], '2026-01-02')
  assert.equal(acrossYear.current, 4)
  assert.equal(acrossYear.longest, 4)
  assert.deepEqual(calculateStreaks([], '2026-01-02'), { current: 0, longest: 0, totalDays: 0 })
})

test('date helpers handle leap years, month boundaries and grids', () => {
  assert.equal(isValidISO('2024-02-29'), true)
  assert.equal(isValidISO('2025-02-29'), false)
  assert.equal(addDays('2025-12-31', 1), '2026-01-01')
  assert.equal(diffDays('2026-01-01', '2026-01-31'), 30)
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28')
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29')
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(endOfMonth('2024-02-10'), '2024-02-29')
  assert.equal(monthDates(2024, 1).length, 29)
  assert.equal(monthDates(2025, 1).length, 28)
  const grid = buildMonthGrid(2026, 0, 1)
  assert.equal(grid.length, 42)
  assert.equal(grid.filter(cell => cell.inMonth).length, 31)
})
