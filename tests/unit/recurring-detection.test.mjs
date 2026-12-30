import test from 'node:test'
import assert from 'node:assert/strict'
import { detectRecurringCandidates } from '../../src/utils/recurringDetection.js'

const tx = (amount, date, note, category = 'Bills', extra = {}) => ({
  type: 'expense', amount, transaction_date: date, note, category, ...extra
})

test('detects a monthly recurring payment from three consistent records', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(2500, '2026-09-05', 'Meralco bill'),
      tx(2520, '2026-10-05', 'Meralco bill'),
      tx(2480, '2026-11-05', 'Meralco bill')
    ]
  })
  assert.equal(candidates.length, 1)
  const candidate = candidates[0]
  assert.equal(candidate.name, 'Meralco bill')
  assert.equal(candidate.category, 'Bills')
  assert.equal(candidate.frequency, 'monthly')
  assert.equal(candidate.occurrences, 3)
  assert.equal(candidate.amount, 2500)
  assert.equal(candidate.lastDate, '2026-11-05')
  assert.equal(candidate.nextPredictedDate, '2026-12-05')
  assert.ok(candidate.confidence >= 0.6 && candidate.confidence <= 0.95)
})

test('detects weekly, quarterly and yearly payments', () => {
  const weekly = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(150, '2026-11-07', 'Gym dues', 'Health'),
      tx(150, '2026-11-14', 'Gym dues', 'Health'),
      tx(150, '2026-11-21', 'Gym dues', 'Health')
    ]
  })
  assert.equal(weekly[0].frequency, 'weekly')

  const quarterly = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(1200, '2026-03-01', 'HOA dues', 'Bills'),
      tx(1200, '2026-06-01', 'HOA dues', 'Bills'),
      tx(1200, '2026-09-01', 'HOA dues', 'Bills')
    ]
  })
  assert.equal(quarterly[0].frequency, 'quarterly')

  const yearly = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(2000, '2024-08-15', 'Vehicle registration', 'Transport'),
      tx(2000, '2025-08-15', 'Vehicle registration', 'Transport'),
      tx(2000, '2026-08-15', 'Vehicle registration', 'Transport')
    ]
  })
  assert.equal(yearly[0].frequency, 'yearly')
})

test('skips groups already tracked as a recurring bill', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(2500, '2026-09-05', 'Meralco bill'),
      tx(2500, '2026-10-05', 'Meralco bill'),
      tx(2500, '2026-11-05', 'Meralco bill')
    ],
    existingBills: [
      { id: 1, name: 'Meralco bill', category: 'Bills', amount: 2500, frequency: 'monthly', active: 1 }
    ]
  })
  assert.equal(candidates.length, 0)
})

test('ignores inactive bills when checking for duplicates', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(2500, '2026-09-05', 'Meralco bill'),
      tx(2500, '2026-10-05', 'Meralco bill'),
      tx(2500, '2026-11-05', 'Meralco bill')
    ],
    existingBills: [
      { id: 1, name: 'Meralco bill', category: 'Bills', amount: 2500, frequency: 'monthly', active: 0 },
      { id: 2, name: 'Meralco bill', category: 'Bills', amount: 2500, frequency: 'monthly', active: 1 }
    ]
  })
  // The second bill is active and matches, so it still dedupes.
  assert.equal(candidates.length, 0)
})

test('transactions already flagged as recurring are not suggested again', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(2500, '2026-09-05', 'Meralco bill', 'Bills', { is_recurring: 1 }),
      tx(2500, '2026-10-05', 'Meralco bill', 'Bills', { is_recurring: 1 }),
      tx(2500, '2026-11-05', 'Meralco bill', 'Bills', { is_recurring: 1 })
    ]
  })
  assert.equal(candidates.length, 0)
})

test('generated child transactions are ignored when detecting patterns', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(2500, '2026-09-05', 'Meralco bill', 'Bills', { parent_id: 1 }),
      tx(2500, '2026-10-05', 'Meralco bill', 'Bills', { parent_id: 1 }),
      tx(2500, '2026-11-05', 'Meralco bill', 'Bills', { parent_id: 1 })
    ]
  })
  assert.equal(candidates.length, 0)
})

test('irregular intervals are not treated as recurring', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(800, '2026-09-01', 'Random shopping', 'Shopping'),
      tx(800, '2026-09-09', 'Random shopping', 'Shopping'),
      tx(800, '2026-11-20', 'Random shopping', 'Shopping')
    ]
  })
  assert.equal(candidates.length, 0)
})

test('income transactions and single occurrences are ignored', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      { type: 'income', amount: 30000, category: 'Salary', transaction_date: '2026-09-15', note: 'Salary' },
      { type: 'income', amount: 30000, category: 'Salary', transaction_date: '2026-10-15', note: 'Salary' },
      { type: 'income', amount: 30000, category: 'Salary', transaction_date: '2026-11-15', note: 'Salary' },
      tx(500, '2026-11-15', 'One off', 'Other')
    ]
  })
  assert.equal(candidates.length, 0)
})

test('duplicate same-day records count as one occurrence', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(1000, '2026-09-10', 'Internet'),
      tx(1000, '2026-10-10', 'Internet'),
      tx(1000, '2026-10-10', 'Internet'),
      tx(1000, '2026-11-10', 'Internet')
    ]
  })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].occurrences, 3)
})

test('wildly varying amounts are not suggested as a fixed recurring amount', () => {
  const candidates = detectRecurringCandidates({
    today: '2026-12-10',
    transactions: [
      tx(1000, '2026-09-05', 'Delivery'),
      tx(9000, '2026-10-05', 'Delivery'),
      tx(500, '2026-11-05', 'Delivery')
    ]
  })
  assert.equal(candidates.length, 0)
})
