// Decimal-safe money utilities. Authoritative amounts are integer minor units.
// Floating point is only used for legacy REAL mirror columns and display.

const ZERO_DECIMAL = new Set(['JPY', 'KRW', 'VND'])

export function normalizeCurrency(currency) {
  const code = String(currency || 'PHP').trim().toUpperCase()
  return /^[A-Z]{3}$/.test(code) ? code : 'PHP'
}

export function currencyExponent(currency) {
  return ZERO_DECIMAL.has(normalizeCurrency(currency)) ? 0 : 2
}

export const CURRENCY_EXPONENTS = { PHP: 2, USD: 2, EUR: 2, GBP: 2, JPY: 0 }

export function currencyFactor(currency) {
  return 10 ** currencyExponent(currency)
}

export function parseMoney(input, currency = 'PHP') {
  const exp = currencyExponent(currency)
  let text = String(input ?? '').trim().replace(/[,\s]/g, '')
  if (!text || text === '-' || text === '.') return NaN
  if (!/^-?\d*(\.\d*)?$/.test(text)) return NaN
  const negative = text.startsWith('-')
  if (negative) text = text.slice(1)
  const [wholeRaw = '', fracRaw = ''] = text.split('.')
  const whole = wholeRaw || '0'
  if (!whole && !fracRaw) return NaN
  const decimals = fracRaw.replace(/0+$/, '')
  if (decimals.length > exp) return NaN
  const padded = decimals.padEnd(exp, '0')
  const minorText = `${whole}${padded}`.replace(/^0+(?=\d)/, '')
  const value = Number(minorText)
  if (!Number.isSafeInteger(value)) return NaN
  return negative && value !== 0 ? -value : value
}

export function isValidMoneyInput(input, currency = 'PHP') {
  return Number.isFinite(parseMoney(input, currency))
}

// Legacy REAL mirror. Never use the result for arithmetic.
export function toMajor(minor, currency = 'PHP') {
  return Number(minor || 0) / currencyFactor(currency)
}

export function fromMajor(value, currency = 'PHP') {
  return Math.round((Number(value) || 0) * currencyFactor(currency))
}

export function formatMoney(minor, currency = 'PHP', locale = 'en-PH', options = {}) {
  const exp = currencyExponent(currency)
  const code = normalizeCurrency(currency)
  const value = Number(minor || 0) / 10 ** exp
  try {
    return new Intl.NumberFormat(locale || 'en-PH', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: options.minimumFractionDigits ?? exp,
      maximumFractionDigits: options.maximumFractionDigits ?? exp
    }).format(value)
  } catch {
    return `${code} ${value.toFixed(exp)}`
  }
}

export function addMoney(...values) {
  return values.reduce((total, value) => total + (Number.isSafeInteger(value) ? value : 0), 0)
}

export function subMoney(a, b) {
  return a - b
}

export function negateMoney(value) {
  return value === 0 ? 0 : -value
}

export function sumMoney(values = []) {
  return values.reduce((total, value) => total + (Number(value) || 0), 0)
}

export function minMoney(a, b) {
  return a < b ? a : b
}

export function maxMoney(a, b) {
  return a > b ? a : b
}

function divRoundBigInt(numerator, denominator) {
  if (denominator === 0n) throw new Error('Cannot divide by zero.')
  const negative = (numerator < 0n) !== (denominator < 0n)
  let a = numerator < 0n ? -numerator : numerator
  const b = denominator < 0n ? -denominator : denominator
  const quotient = a / b
  const remainder = a % b
  const rounded = remainder * 2n >= b ? quotient + 1n : quotient
  return negative ? -rounded : rounded
}

// Multiplies an integer amount by a rational and rounds half away from zero.
export function mulDivRound(value, numerator, denominator = 1) {
  const result = divRoundBigInt(BigInt(value || 0) * BigInt(numerator || 0), BigInt(denominator))
  if (result > BigInt(Number.MAX_SAFE_INTEGER) || result < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error('Amount is too large to calculate safely.')
  }
  return Number(result)
}

export function percentOf(value, bps) {
  return mulDivRound(value, bps, 10000)
}

// Parses a percentage string such as "5.25" into basis points (525).
export function parseRateBps(input) {
  const text = String(input ?? '').trim().replace(/%/g, '').replace(/,/g, '')
  if (!text) return NaN
  if (!/^-?\d*(\.\d*)?$/.test(text)) return NaN
  const negative = text.startsWith('-')
  const clean = negative ? text.slice(1) : text
  const [wholeRaw = '', fracRaw = ''] = clean.split('.')
  const whole = wholeRaw || '0'
  const frac = fracRaw.replace(/0+$/, '')
  if (frac.length > 2) return NaN
  const value = Number(whole) * 100 + Number(frac.padEnd(2, '0') || 0)
  if (!Number.isSafeInteger(value)) return NaN
  return negative ? -value : value
}

export function formatRateBps(bps) {
  const value = Number(bps) || 0
  return (value / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')
}

const FREQUENCY_PER_YEAR = {
  daily: 365,
  weekly: 52,
  biweekly: 26,
  monthly: 12,
  quarterly: 4,
  semiannual: 2,
  yearly: 1
}

// Converts an amount charged at a frequency into an annual amount (minor units),
// using integer arithmetic and half-up rounding once at the end.
export function annualizeMinor(amountMinor, frequency = 'monthly', intervalCount = 1, intervalUnit = 'month') {
  const amount = Number(amountMinor) || 0
  if (frequency === 'custom') {
    const count = Math.max(1, Number(intervalCount) || 1)
    const perYear = { day: 365, week: 52, month: 12, year: 1 }[intervalUnit] || 12
    return mulDivRound(amount, perYear, count)
  }
  const multiplier = FREQUENCY_PER_YEAR[frequency]
  if (!multiplier) return mulDivRound(amount, 12, 1)
  return mulDivRound(amount, multiplier, 1)
}

export function monthlyEquivalentMinor(amountMinor, frequency = 'monthly', intervalCount = 1, intervalUnit = 'month') {
  const annual = annualizeMinor(amountMinor, frequency, intervalCount, intervalUnit)
  return mulDivRound(annual, 1, 12)
}

export function addBps(a, b) {
  return (Number(a) || 0) + (Number(b) || 0)
}
