import { useSettingsStore } from 'src/stores/settings'
import { formatMoney, toMajor, formatRateBps } from 'src/utils/money'
import { formatShortDate } from 'src/utils/dates'

// Formatting helpers for services that work in integer minor units.
export function useFinanceFormat() {
  const settings = useSettingsStore()
  const money = (minor, currency = settings.currency) => formatMoney(minor, currency || settings.currency, settings.locale)
  const major = (minor, currency = settings.currency) => toMajor(minor, currency || settings.currency)
  const date = iso => (iso ? formatShortDate(iso) : '—')
  const rate = bps => `${formatRateBps(bps)}%`
  return { settings, money, major, date, rate }
}

export const COMMON_CURRENCIES = ['PHP', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD', 'HKD', 'AED', 'CNY']
