import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FINANCE_FREQUENCIES,
  FINANCE_FREQUENCY_VALUES,
  INTERVAL_UNITS,
  advanceRecurrence,
  generateOccurrences,
  indexOnOrAfter,
  nextOccurrence,
  occurrenceAt
} from '../../src/utils/financeRecurrence.js'

test('frequency metadata covers all supported schedules', () => {
  assert.deepEqual(FINANCE_FREQUENCY_VALUES, ['daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'yearly', 'custom'])
  assert.equal(FINANCE_FREQUENCIES.length, 7)
  assert.deepEqual(INTERVAL_UNITS, ['day', 'week', 'month', 'year'])
})

test('occurrenceAt stays anchored to the original day without month-end drift', () => {
  assert.equal(occurrenceAt('2025-01-31', 'monthly', 0), '2025-01-31')
  assert.equal(occurrenceAt('2025-01-31', 'monthly', 1), '2025-02-28')
  assert.equal(occurrenceAt('2025-01-31', 'monthly', 2), '2025-03-31')
  assert.equal(occurrenceAt('2025-01-31', 'monthly', 3), '2025-04-30')
  assert.equal(occurrenceAt('2024-01-31', 'monthly', 1), '2024-02-29')
})

test('occurrenceAt handles fixed frequencies', () => {
  assert.equal(occurrenceAt('2025-01-01', 'daily', 10), '2025-01-11')
  assert.equal(occurrenceAt('2025-01-01', 'weekly', 2), '2025-01-15')
  assert.equal(occurrenceAt('2025-01-15', 'quarterly', 1), '2025-04-15')
  assert.equal(occurrenceAt('2025-01-15', 'semiannual', 1), '2025-07-15')
  assert.equal(occurrenceAt('2024-02-29', 'yearly', 1), '2025-02-28')
  assert.equal(occurrenceAt('2024-02-29', 'yearly', 4), '2028-02-29')
})

test('occurrenceAt handles custom intervals and units', () => {
  assert.equal(occurrenceAt('2025-01-01', 'custom', 2, 10, 'day'), '2025-01-21')
  assert.equal(occurrenceAt('2025-01-01', 'custom', 2, 2, 'week'), '2025-01-29')
  assert.equal(occurrenceAt('2025-01-01', 'custom', 2, 3, 'month'), '2025-07-01')
  assert.equal(occurrenceAt('2025-01-01', 'custom', 1, 2, 'year'), '2027-01-01')
  // Unknown units fall back to months; zero counts clamp to one.
  assert.equal(occurrenceAt('2025-01-31', 'custom', 1, 0, 'decade'), '2025-02-28')
})

test('occurrenceAt and nextOccurrence reject invalid anchors', () => {
  assert.equal(occurrenceAt('not-a-date', 'monthly', 0), null)
  assert.equal(occurrenceAt('', 'monthly', 0), null)
  assert.equal(nextOccurrence('not-a-date', 'monthly', '2025-01-01'), null)
  assert.equal(advanceRecurrence('bad', 'monthly', { fromIso: '2025-01-01' }), null)
})

test('nextOccurrence is strict by default and inclusive when requested', () => {
  assert.equal(nextOccurrence('2025-01-31', 'monthly', '2025-02-28'), '2025-03-31')
  assert.equal(nextOccurrence('2025-01-31', 'monthly', '2025-02-28', { inclusive: true }), '2025-02-28')
  assert.equal(nextOccurrence('2025-01-01', 'weekly', '2025-01-01'), '2025-01-08')
  assert.equal(nextOccurrence('2025-01-01', 'weekly', '2025-01-01', { inclusive: true }), '2025-01-01')
  assert.equal(nextOccurrence('2025-01-15', 'quarterly', '2025-02-01'), '2025-04-15')
  assert.equal(nextOccurrence('2025-01-15', 'yearly', '2025-01-15'), '2026-01-15')
  assert.equal(nextOccurrence('2025-01-01', 'custom', '2025-01-01', { intervalCount: 2, intervalUnit: 'week' }), '2025-01-15')
})

test('advanceRecurrence uses the schedule anchor rather than the cursor', () => {
  assert.equal(advanceRecurrence('2025-01-31', 'monthly', { fromIso: '2025-02-28' }), '2025-03-31')
  assert.equal(advanceRecurrence('2025-01-31', 'monthly'), '2025-02-28')
  assert.equal(advanceRecurrence('2025-01-01', 'daily'), '2025-01-02')
})

test('indexOnOrAfter returns the first occurrence index at or after a date', () => {
  assert.equal(indexOnOrAfter('2025-01-31', 'monthly', '2025-01-01'), 0)
  assert.equal(indexOnOrAfter('2025-01-31', 'monthly', '2025-01-31'), 0)
  assert.equal(indexOnOrAfter('2025-01-31', 'monthly', '2025-02-01'), 1)
  assert.equal(indexOnOrAfter('2025-01-31', 'monthly', '2025-02-28'), 1)
  assert.equal(indexOnOrAfter('2025-01-31', 'monthly', '2025-03-01'), 2)
})

test('generateOccurrences lists dates in a window and honors endDate', () => {
  assert.deepEqual(
    generateOccurrences('2025-01-31', 'monthly', '2025-02-01', '2025-05-31'),
    ['2025-02-28', '2025-03-31', '2025-04-30', '2025-05-31']
  )
  assert.deepEqual(
    generateOccurrences('2025-01-31', 'monthly', '2025-02-01', '2025-05-31', { endDate: '2025-04-30' }),
    ['2025-02-28', '2025-03-31', '2025-04-30']
  )
  assert.deepEqual(
    generateOccurrences('2025-01-31', 'monthly', '2025-01-31', '2025-03-31'),
    ['2025-01-31', '2025-02-28', '2025-03-31']
  )
  assert.deepEqual(
    generateOccurrences('2025-01-01', 'custom', '2025-01-01', '2025-02-01', { intervalCount: 2, intervalUnit: 'week' }),
    ['2025-01-01', '2025-01-15', '2025-01-29']
  )
  // End date before the window start yields nothing.
  assert.deepEqual(
    generateOccurrences('2025-01-31', 'monthly', '2025-02-01', '2025-05-31', { endDate: '2025-01-15' }),
    []
  )
  // Window before the anchor yields nothing.
  assert.deepEqual(generateOccurrences('2025-06-01', 'monthly', '2025-01-01', '2025-05-01'), [])
  // Invalid inputs are empty, never throw.
  assert.deepEqual(generateOccurrences('bad', 'monthly', '2025-01-01', '2025-02-01'), [])
  assert.deepEqual(generateOccurrences('2025-01-01', 'monthly', 'bad', '2025-02-01'), [])
  assert.deepEqual(generateOccurrences('2025-01-01', 'monthly', '2025-01-01', 'bad'), [])
  // Limit caps the number of dates.
  assert.deepEqual(
    generateOccurrences('2025-01-01', 'monthly', '2025-01-01', '2025-12-31', { limit: 3 }),
    ['2025-01-01', '2025-02-01', '2025-03-01']
  )
})
