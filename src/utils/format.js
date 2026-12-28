export const CURRENCIES = [
  { code: 'PHP', symbol: '₱', label: 'Philippine Peso (PHP)' },
  { code: 'USD', symbol: '$', label: 'US Dollar (USD)' },
  { code: 'EUR', symbol: '€', label: 'Euro (EUR)' },
  { code: 'GBP', symbol: '£', label: 'British Pound (GBP)' },
  { code: 'JPY', symbol: '¥', label: 'Japanese Yen (JPY)' },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar (AUD)' },
  { code: 'CAD', symbol: 'C$', label: 'Canadian Dollar (CAD)' },
  { code: 'SGD', symbol: 'S$', label: 'Singapore Dollar (SGD)' },
  { code: 'INR', symbol: '₹', label: 'Indian Rupee (INR)' },
  { code: 'AED', symbol: 'د.إ', label: 'UAE Dirham (AED)' },
  { code: 'NZD', symbol: 'NZ$', label: 'New Zealand Dollar (NZD)' },
  { code: 'HKD', symbol: 'HK$', label: 'Hong Kong Dollar (HKD)' }
]

export const LOCALES = [
  { code: 'en-PH', label: 'English (Philippines)' },
  { code: 'en-US', label: 'English (United States)' },
  { code: 'en-GB', label: 'English (United Kingdom)' },
  { code: 'en-AU', label: 'English (Australia)' },
  { code: 'en-CA', label: 'English (Canada)' },
  { code: 'en-SG', label: 'English (Singapore)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'en-AE', label: 'English (UAE)' },
  { code: 'en-NZ', label: 'English (New Zealand)' },
  { code: 'en-HK', label: 'English (Hong Kong)' },
  { code: 'de-DE', label: 'Deutsch (Deutschland)' },
  { code: 'fr-FR', label: 'Français (France)' },
  { code: 'ja-JP', label: '日本語 (日本)' }
]

export function formatCurrency(amount, currency = 'PHP', locale = 'en-PH') {
  const value = Number(amount) || 0
  const code = currency || 'PHP'
  try {
    return new Intl.NumberFormat(locale || 'en-PH', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: ['JPY'].includes(code) ? 0 : 2,
      maximumFractionDigits: ['JPY'].includes(code) ? 0 : 2
    }).format(value)
  } catch {
    return `${code} ${value.toFixed(2)}`
  }
}

export function formatNumber(value, locale = 'en-US', digits = 0) {
  try {
    return new Intl.NumberFormat(locale || 'en-US', {
      maximumFractionDigits: digits
    }).format(Number(value) || 0)
  } catch {
    return String(Number(value) || 0)
  }
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || 0))
}

export function percent(part, total, digits = 0) {
  if (!total) return 0
  return Number(((Number(part) / Number(total)) * 100).toFixed(digits))
}

export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}

export function currencySymbol(currency = 'PHP') {
  return CURRENCIES.find(item => item.code === currency)?.symbol || currency
}
