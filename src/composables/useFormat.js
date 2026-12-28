import { useSettingsStore } from 'src/stores/settings'
import { formatCurrency, formatNumber } from 'src/utils/format'
import {
  formatDisplayDate,
  formatDuration,
  formatLongDate,
  formatRelativeDay,
  formatShortDate,
  formatShortWeekday,
  formatTime,
  formatTimestamp
} from 'src/utils/dates'

// Formatting helpers that follow the user's saved settings.
export function useFormat() {
  const settings = useSettingsStore()

  const money = value => formatCurrency(value, settings.currency, settings.locale)
  const date = iso => formatDisplayDate(iso, settings.dateFormat)
  const time = value => formatTime(value, settings.timeFormat)
  const dateTime = value => formatTimestamp(value, settings.dateFormat, settings.timeFormat)
  const number = (value, digits = 0) => formatNumber(value, settings.locale, digits)

  return {
    settings,
    money,
    date,
    time,
    dateTime,
    number,
    formatLongDate,
    formatShortDate,
    formatRelativeDay,
    formatDuration,
    formatShortWeekday
  }
}
