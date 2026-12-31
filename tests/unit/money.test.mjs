import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addBps,
  addMoney,
  annualizeMinor,
  currencyExponent,
  currencyFactor,
  formatRateBps,
  fromMajor,
  isValidMoneyInput,
  maxMoney,
  minMoney,
  monthlyEquivalentMinor,
  mulDivRound,
  negateMoney,
  normalizeCurrency,
  parseMoney,
  parseRateBps,
  percentOf,
  subMoney,
  sumMoney,
  toMajor
} from '../../src/utils/money.js'

test('normalizeCurrency accepts three-letter codes and falls back to PHP', () => {
  assert.equal(normalizeCurrency('usd'), 'USD')
  assert.equal(normalizeCurrency('  eur '), 'EUR')
  assert.equal(normalizeCurrency('US'), 'PHP')
  assert.equal(normalizeCurrency(''), 'PHP')
  assert.equal(normalizeCurrency(null), 'PHP')
  assert.equal(normalizeCurrency('123'), 'PHP')
})

test('currency exponents and factors handle zero-decimal currencies', () => {
  assert.equal(currencyExponent('PHP'), 2)
  assert.equal(currencyExponent('JPY'), 0)
  assert.equal(currencyExponent('KRW'), 0)
  assert.equal(currencyExponent('VND'), 0)
  assert.equal(currencyFactor('PHP'), 100)
  assert.equal(currencyFactor('jpy'), 1)
})

test('parseMoney converts decimal strings to integer minor units without float drift', () => {
  assert.equal(parseMoney('1,234.50'), 123450)
  assert.equal(parseMoney('1234.5'), 123450)
  assert.equal(parseMoney('0.01'), 1)
  assert.equal(parseMoney('0'), 0)
  assert.equal(parseMoney('.5'), 50)
  assert.equal(parseMoney('12.'), 1200)
  assert.equal(parseMoney('  99.90  '), 9990)
  assert.equal(parseMoney('-45.67'), -4567)
  assert.equal(parseMoney('-0.00'), 0)
  assert.equal(parseMoney(12.5), 1250)
  // Classic float traps: 0.1 + 0.2 and 19.99 must parse exactly.
  assert.equal(parseMoney('19.99'), 1999)
  assert.equal(parseMoney('0.29'), 29)
})

test('parseMoney rejects invalid and over-precise input', () => {
  assert.ok(Number.isNaN(parseMoney('')))
  assert.ok(Number.isNaN(parseMoney('   ')))
  assert.ok(Number.isNaN(parseMoney('-')))
  assert.ok(Number.isNaN(parseMoney('.')))
  assert.ok(Number.isNaN(parseMoney('abc')))
  assert.ok(Number.isNaN(parseMoney('1.2.3')))
  assert.ok(Number.isNaN(parseMoney('1.234')))
  assert.ok(Number.isNaN(parseMoney('1e5')))
  assert.equal(isValidMoneyInput('12.34'), true)
  assert.equal(isValidMoneyInput('12.345'), false)
})

test('parseMoney respects zero-decimal currencies', () => {
  assert.equal(parseMoney('1500', 'JPY'), 1500)
  assert.equal(parseMoney('1,500', 'KRW'), 1500)
  assert.equal(parseMoney('1500.', 'VND'), 1500)
  assert.ok(Number.isNaN(parseMoney('1500.5', 'JPY')))
  assert.ok(Number.isNaN(parseMoney('1.25', 'KRW')))
  assert.equal(parseMoney('-250', 'JPY'), -250)
})

test('toMajor and fromMajor are display helpers only', () => {
  assert.equal(toMajor(123450), 1234.5)
  assert.equal(toMajor(1500, 'JPY'), 1500)
  assert.equal(fromMajor(1234.5), 123450)
  assert.equal(fromMajor(1500, 'JPY'), 1500)
  assert.equal(toMajor(0), 0)
  assert.equal(fromMajor(''), 0)
})

test('integer helpers never coerce unsafe values silently', () => {
  assert.equal(addMoney(100, 200, 300), 600)
  assert.equal(addMoney(100, 'oops', 1.5, NaN, 50), 150)
  assert.equal(subMoney(500, 125), 375)
  assert.equal(negateMoney(0), 0)
  assert.equal(negateMoney(25), -25)
  assert.equal(sumMoney([10, 20, '30', null]), 60)
  assert.equal(minMoney(5, 9), 5)
  assert.equal(maxMoney(5, 9), 9)
})

test('mulDivRound rounds half away from zero with BigInt intermediates', () => {
  assert.equal(mulDivRound(5, 1, 2), 3)
  assert.equal(mulDivRound(-5, 1, 2), -3)
  assert.equal(mulDivRound(4, 1, 2), 2)
  assert.equal(mulDivRound(-4, 1, 2), -2)
  assert.equal(mulDivRound(2, 1, 3), 1)
  assert.equal(mulDivRound(1, 1, 3), 0)
  assert.equal(mulDivRound(-1, 1, 3), 0)
  // Large products that would lose precision as floating point.
  assert.equal(mulDivRound(9007199254740, 10, 10), 9007199254740)
  assert.equal(mulDivRound(100000, 5, 3), 166667)
  assert.equal(mulDivRound(999, 250, 10000), 25)
  assert.equal(percentOf(10000, 500), 500)
  assert.equal(percentOf(10000, 1250), 1250)
  assert.throws(() => mulDivRound(100, 1, 0), /divide by zero/i)
  assert.throws(() => mulDivRound(Number.MAX_SAFE_INTEGER, 1000, 1), /too large/i)
})

test('rate parsing converts percentages to basis points', () => {
  assert.equal(parseRateBps('5.25'), 525)
  assert.equal(parseRateBps('5.2'), 520)
  assert.equal(parseRateBps('5.20'), 520)
  assert.equal(parseRateBps('5'), 500)
  assert.equal(parseRateBps('5%'), 500)
  assert.equal(parseRateBps('0.01'), 1)
  assert.equal(parseRateBps('-1.5'), -150)
  assert.equal(parseRateBps('1,200.5'), 120050)
  assert.ok(Number.isNaN(parseRateBps('5.255')))
  assert.ok(Number.isNaN(parseRateBps('')))
  assert.ok(Number.isNaN(parseRateBps('abc')))
  assert.equal(addBps(525, 25), 550)
  assert.equal(addBps('525', 25), 550)
})

test('formatRateBps trims trailing zeros', () => {
  assert.equal(formatRateBps(525), '5.25')
  assert.equal(formatRateBps(500), '5')
  assert.equal(formatRateBps(550), '5.5')
  assert.equal(formatRateBps(0), '0')
  assert.equal(formatRateBps(1), '0.01')
  assert.equal(formatRateBps(null), '0')
})

test('annualizeMinor and monthlyEquivalentMinor convert frequencies in integers', () => {
  assert.equal(annualizeMinor(10000, 'monthly'), 120000)
  assert.equal(annualizeMinor(10000, 'weekly'), 520000)
  assert.equal(annualizeMinor(10000, 'biweekly'), 260000)
  assert.equal(annualizeMinor(10000, 'daily'), 3650000)
  assert.equal(annualizeMinor(10000, 'quarterly'), 40000)
  assert.equal(annualizeMinor(10000, 'semiannual'), 20000)
  assert.equal(annualizeMinor(10000, 'yearly'), 10000)
  assert.equal(annualizeMinor(10000, 'custom', 3, 'month'), 40000)
  assert.equal(annualizeMinor(10000, 'custom', 2, 'week'), 260000)
  assert.equal(annualizeMinor(10000, 'custom', 10, 'day'), 365000)
  assert.equal(annualizeMinor(10000, 'custom', 2, 'year'), 5000)
  assert.equal(annualizeMinor(10000, 'unknown'), 120000)
  assert.equal(monthlyEquivalentMinor(120000, 'yearly'), 10000)
  assert.equal(monthlyEquivalentMinor(5000, 'monthly'), 5000)
  assert.equal(monthlyEquivalentMinor(10000, 'weekly'), 43333)
  assert.equal(monthlyEquivalentMinor(10000, 'custom', 1, 'week'), 43333)
  assert.equal(monthlyEquivalentMinor(10000, 'quarterly'), 3333)
})
