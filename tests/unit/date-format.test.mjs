import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDateRange, formatMonthLabel } from '../../src/utils/dates.js'

test('month labels are stable across browser locales', () => {
  assert.equal(formatMonthLabel('2027-01'), 'January 2027')
  assert.equal(formatMonthLabel('2027-01', 'short'), 'Jan 2027')
  assert.equal(formatMonthLabel('not-a-month'), 'not-a-month')
})

test('date ranges follow the selected date format', () => {
  assert.equal(formatDateRange('2026-12-28', '2027-01-03', 'D MMM YYYY'), '28 Dec 2026 – 3 Jan 2027')
  assert.equal(formatDateRange('2026-12-28', '2027-01-03', 'DD/MM/YYYY'), '28/12/2026 – 03/01/2027')
  assert.equal(formatDateRange('2026-12-28', '2027-01-03', 'YYYY-MM-DD'), '2026-12-28 – 2027-01-03')
  assert.equal(formatDateRange('', '2027-01-03', 'DD/MM/YYYY'), '03/01/2027')
})
