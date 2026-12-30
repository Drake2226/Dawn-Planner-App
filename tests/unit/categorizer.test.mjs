import test from 'node:test'
import assert from 'node:assert/strict'
import { suggestCategory } from '../../src/utils/categorizer.js'

test('suggests Bills for utility bills', () => {
  const result = suggestCategory('Meralco electric bill')
  assert.equal(result.category, 'Bills')
  assert.ok(result.confidence >= 0.6)
  assert.equal(result.needsConfirmation, false)
})

test('suggests Food for groceries and delivery', () => {
  assert.equal(suggestCategory('Grocery run at Puregold').category, 'Food')
  assert.equal(suggestCategory('GrabFood dinner').category, 'Food')
  assert.equal(suggestCategory('palengke bigas').category, 'Food')
})

test('suggests Transport for fares and fuel', () => {
  assert.equal(suggestCategory('Jeep fare').category, 'Transport')
  assert.equal(suggestCategory('Diesel fuel').category, 'Transport')
  assert.equal(suggestCategory('Angkas ride').category, 'Transport')
})

test('suggests Education, Health, Fun and Shopping for matching notes', () => {
  assert.equal(suggestCategory('Tuition fee first semester').category, 'Education')
  assert.equal(suggestCategory('School supplies').category, 'Education')
  assert.equal(suggestCategory('Paracetamol medicine').category, 'Health')
  assert.equal(suggestCategory('Doctor consultation').category, 'Health')
  assert.equal(suggestCategory('Cinema movie ticket').category, 'Fun')
  assert.equal(suggestCategory('Shopee order').category, 'Shopping')
})

test('empty or unknown notes fall back to Other with low confidence and need confirmation', () => {
  const empty = suggestCategory('')
  assert.equal(empty.category, 'Other')
  assert.equal(empty.confidence, 0)
  assert.equal(empty.needsConfirmation, true)

  const unknown = suggestCategory('xyzzy')
  assert.equal(unknown.category, 'Other')
  assert.ok(unknown.confidence < 0.6)
  assert.equal(unknown.needsConfirmation, true)
})

test('ambiguous notes lower confidence and need user confirmation', () => {
  const result = suggestCategory('grab')
  // Only Transport matches, but it is a short keyword, so confidence stays modest.
  assert.equal(result.category, 'Transport')
  assert.ok(result.confidence <= 0.6)
  assert.equal(result.needsConfirmation, true)
})

test('restricts suggestions to the supplied categories', () => {
  const result = suggestCategory('Meralco bill', { categories: ['Food', 'Other'] })
  assert.ok(['Food', 'Other'].includes(result.category))
})
