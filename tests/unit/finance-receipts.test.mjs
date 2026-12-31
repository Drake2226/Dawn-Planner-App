import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extractReceiptText,
  parseReceiptDate,
  sha256HexFromBase64
} from '../../src/utils/receiptExtraction.js'

test('parseReceiptDate recognizes ISO, numeric and month-name formats', () => {
  assert.equal(parseReceiptDate('2025-03-14'), '2025-03-14')
  assert.equal(parseReceiptDate('Date: 2025/03/14 10:22'), '2025-03-14')
  assert.equal(parseReceiptDate('14/03/2025'), '2025-03-14')
  assert.equal(parseReceiptDate('03/14/2025'), '2025-03-14')
  assert.equal(parseReceiptDate('14.03.2025'), '2025-03-14')
  assert.equal(parseReceiptDate('Mar 14, 2025'), '2025-03-14')
  assert.equal(parseReceiptDate('March 14 2025'), '2025-03-14')
  assert.equal(parseReceiptDate('Sept. 3, 2024'), '2024-09-03')
  assert.equal(parseReceiptDate('no date here'), null)
  assert.equal(parseReceiptDate('2025-13-01'), null)
  assert.equal(parseReceiptDate('31/02/2025'), null)
  assert.equal(parseReceiptDate('2025-02-29'), null)
  assert.equal(parseReceiptDate(''), null)
})

test('extractReceiptText pulls totals, tax, discount, date, merchant, category and items', () => {
  const text = [
    'SM Supermarket',
    '123 Rizal Ave',
    'Date: 2025-03-14 10:22',
    '2 x Milk 171.00',
    'Bread 95.25',
    'Subtotal 266.25',
    'VAT 31.95',
    'Total 298.20',
    'Cash 300.00',
    'Change 1.80'
  ].join('\n')

  const result = extractReceiptText({ text, currency: 'PHP' })
  assert.equal(result.merchant, 'SM Supermarket')
  assert.equal(result.transaction_date, '2025-03-14')
  assert.equal(result.currency, 'PHP')
  assert.equal(result.subtotal_minor, 26625)
  assert.equal(result.tax_minor, 3195)
  assert.equal(result.discount_minor, null)
  assert.equal(result.total_minor, 29820)
  assert.equal(result.category, 'Food')
  assert.deepEqual(result.items, [
    { description: 'Milk', quantity: '2', unit_price_minor: 8550, total_minor: 17100 },
    { description: 'Bread', quantity: '1', unit_price_minor: null, total_minor: 9525 }
  ])
  assert.deepEqual(result.confidence, { merchant: 0.7, date: 0.8, total: 0.9, items: 0.6 })
  assert.deepEqual(result.warnings, [])
})

test('extractReceiptText handles spaced sub totals and consistent totals', () => {
  const result = extractReceiptText({
    text: [
      'Shop',
      'Item A 50.00',
      'Sub Total 80.00',
      'Tax 10.00',
      'Total 90.00'
    ].join('\n')
  })
  assert.equal(result.subtotal_minor, 8000)
  assert.equal(result.tax_minor, 1000)
  assert.equal(result.total_minor, 9000)
  // Only one item exists, so the item sum differs from the subtotal and warns.
  assert.deepEqual(result.warnings, ['Item prices do not match the receipt total. Please review the items.'])
})

test('extractReceiptText parses discounts and trailing quantities', () => {
  const result = extractReceiptText({
    text: [
      'Corner Cafe',
      'Coffee 2 x 150.00',
      'Pasta 250.00',
      'Discount 50.00',
      'Subtotal 550.00',
      'Total 500.00'
    ].join('\n')
  })
  assert.equal(result.merchant, 'Corner Cafe')
  assert.equal(result.discount_minor, 5000)
  assert.equal(result.subtotal_minor, 55000)
  assert.equal(result.total_minor, 50000)
  assert.equal(result.category, 'Food')
  const coffee = result.items.find(item => item.description === 'Coffee')
  assert.ok(coffee)
  assert.equal(coffee.quantity, '2')
  assert.equal(coffee.unit_price_minor, 7500)
  assert.equal(coffee.total_minor, 15000)
})

test('extractReceiptText falls back to the largest amount when no total label exists', () => {
  const result = extractReceiptText({
    text: ['Corner Cafe', 'Coffee 150.00', 'Pasta 250.00'].join('\n')
  })
  assert.equal(result.merchant, 'Corner Cafe')
  assert.equal(result.transaction_date, null)
  assert.equal(result.total_minor, 25000)
  assert.equal(result.confidence.total, 0.5)
  assert.equal(result.category, 'Food')
  assert.equal(result.items.length, 2)
  assert.deepEqual(result.warnings, ['Item prices do not match the receipt total. Please review the items.'])
})

test('extractReceiptText warns when subtotal and tax do not add up to the total', () => {
  const result = extractReceiptText({
    text: ['Shop', 'Item A 50.00', 'Subtotal 80.00', 'Tax 10.00', 'Total 100.00'].join('\n')
  })
  assert.equal(result.subtotal_minor, 8000)
  assert.equal(result.tax_minor, 1000)
  assert.equal(result.total_minor, 10000)
  assert.ok(result.warnings.includes('Subtotal and tax do not add up to the total. Please double-check.'))
  assert.ok(result.warnings.includes('Item prices do not match the receipt total. Please review the items.'))
})

test('extractReceiptText suggests categories from merchant and receipt text', () => {
  const categoryOf = text => extractReceiptText({ text }).category
  assert.equal(categoryOf('Meralco Electric Bill\nTotal 2500.00'), 'Bills')
  assert.equal(categoryOf('Mercury Drug Pharmacy\nTotal 320.50'), 'Health')
  assert.equal(categoryOf('Grab Taxi\nTotal 185.00'), 'Transport')
  assert.equal(categoryOf('National Book Store\nTotal 499.00'), 'Education')
  assert.equal(categoryOf('City High School Tuition\nTotal 5000.00'), 'Education')
  assert.equal(categoryOf('Random Merchant\nTotal 10.00'), '')
})

test('extractReceiptText returns empty suggestions for empty or non-receipt text', () => {
  const empty = extractReceiptText()
  assert.equal(empty.merchant, '')
  assert.equal(empty.transaction_date, null)
  assert.equal(empty.total_minor, null)
  assert.equal(empty.subtotal_minor, null)
  assert.equal(empty.tax_minor, null)
  assert.equal(empty.discount_minor, null)
  assert.deepEqual(empty.items, [])
  assert.deepEqual(empty.warnings, [])
  assert.deepEqual(empty.confidence, { merchant: 0, date: 0, total: 0, items: 0 })

  // Numeric-only lines produce no merchant and no items.
  const numeric = extractReceiptText({ text: '123.45\n678.90' })
  assert.equal(numeric.merchant, '')
  assert.equal(numeric.total_minor, 67890)
  assert.deepEqual(numeric.items, [])
})

test('extractReceiptText respects zero-decimal currencies', () => {
  const result = extractReceiptText({
    text: ['Tokyo Store', 'Ramen 1200', 'Total 1500'].join('\n'),
    currency: 'JPY'
  })
  assert.equal(result.currency, 'JPY')
  assert.equal(result.total_minor, 1500)
  assert.equal(result.items[0].total_minor, 1200)
})

test('extractReceiptText ignores negative discount amounts and low-value noise lines', () => {
  const result = extractReceiptText({
    text: ['Shop', 'Item A 50.00', 'Discount -5.00', 'Total 50.00'].join('\n')
  })
  assert.equal(result.discount_minor, null)
  assert.equal(result.total_minor, 5000)
  // "Discount -5.00" is skipped as an item by the label filter.
  assert.deepEqual(result.items.map(item => item.description), ['Item A'])
})

test('sha256HexFromBase64 hashes file contents and tolerates data URLs', async () => {
  const expected = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
  assert.equal(await sha256HexFromBase64('aGVsbG8='), expected)
  assert.equal(await sha256HexFromBase64('data:text/plain;base64,aGVsbG8='), expected)
  assert.equal(await sha256HexFromBase64(''), '')
  assert.equal(await sha256HexFromBase64('   '), '')
  const a = await sha256HexFromBase64('aGVsbG8=')
  const b = await sha256HexFromBase64('aGVsbG8=')
  assert.equal(a, b)
  assert.notEqual(a, await sha256HexFromBase64('d29ybGQ='))
})
