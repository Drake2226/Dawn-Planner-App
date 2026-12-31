import * as journalRepo from 'src/database/repositories/journalRepository'
import { listMoodOptions } from 'src/services/MoodSettingsService'
import { addDays, isValidISO, monthDates, parseISO, todayISO, toISO } from 'src/utils/dates'

// The daily pixel uses the mood saved in mood_logs for that date (the daily
// mood check-in / representative mood). If a legacy day has journal entries
// with moods but no mood_logs row, the newest journal entry's mood is shown as
// a clearly labelled fallback. Editing the day's mood overrides the pixel.
export function resolveDailyMoods({ startDate, endDate, moodLogs = [], entries = [] }) {
  const byDate = new Map()
  const sortedLogs = [...moodLogs].sort((a, b) => String(b.log_date).localeCompare(String(a.log_date)))
  for (const log of sortedLogs) {
    byDate.set(log.log_date, {
      date: log.log_date,
      mood: log.mood,
      intensity: log.intensity ?? null,
      note: log.note || '',
      source: 'mood_log',
      moodLogId: log.id,
      entry: null
    })
  }
  const sortedEntries = [...entries].sort((a, b) => {
    const dateDiff = String(b.entry_date).localeCompare(String(a.entry_date))
    if (dateDiff) return dateDiff
    const updatedDiff = String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
    if (updatedDiff) return updatedDiff
    return Number(b.id) - Number(a.id)
  })
  for (const entry of sortedEntries) {
    if (!entry.mood) continue
    if (byDate.has(entry.entry_date)) continue
    byDate.set(entry.entry_date, {
      date: entry.entry_date,
      mood: entry.mood,
      intensity: entry.mood_intensity ?? null,
      note: '',
      source: 'journal_fallback',
      moodLogId: null,
      entry
    })
  }
  void startDate
  void endDate
  return byDate
}

export async function getYearInPixels(year = new Date().getFullYear()) {
  const safeYear = Number.isFinite(Number(year)) ? Number(year) : new Date().getFullYear()
  const startDate = `${safeYear}-01-01`
  const endDate = safeYear % 4 === 0 && (safeYear % 100 !== 0 || safeYear % 400 === 0)
    ? `${safeYear}-12-31`
    : `${safeYear}-12-31`
  const [moods, moodLogs, entries] = await Promise.all([
    listMoodOptions(),
    journalRepo.listMoodsInRange(startDate, endDate),
    journalRepo.listJournalEntriesInRange(startDate, endDate)
  ])
  const moodByKey = Object.fromEntries(moods.map(mood => [mood.value, mood]))
  const daily = resolveDailyMoods({ startDate, endDate, moodLogs, entries })
  const entriesByDate = new Map()
  for (const entry of entries) {
    if (!entriesByDate.has(entry.entry_date)) entriesByDate.set(entry.entry_date, [])
    entriesByDate.get(entry.entry_date).push(entry)
  }

  const today = todayISO()
  const months = []
  let recordedDays = 0
  let noMoodDays = 0
  const frequency = new Map()
  const sentimentCounts = { positive: 0, neutral: 0, negative: 0 }

  for (let monthIndex = 0; monthIndex < 12; monthIndex += 1) {
    const dates = monthDates(safeYear, monthIndex)
    const days = dates.map(iso => {
      const record = daily.get(iso) || null
      const dayEntries = entriesByDate.get(iso) || []
      if (record) {
        recordedDays += 1
        frequency.set(record.mood, (frequency.get(record.mood) || 0) + 1)
        const meta = moodByKey[record.mood]
        if (meta && sentimentCounts[meta.sentiment] !== undefined) sentimentCounts[meta.sentiment] += 1
      } else {
        noMoodDays += 1
      }
      return {
        iso,
        day: Number(iso.slice(8, 10)),
        weekday: parseISO(iso).getDay(),
        isToday: iso === today,
        isFuture: iso > today,
        mood: record?.mood || '',
        intensity: record?.intensity ?? null,
        note: record?.note || '',
        source: record?.source || '',
        entryCount: dayEntries.length,
        hasEntries: dayEntries.length > 0,
        entryMoods: [...new Set(dayEntries.map(entry => entry.mood).filter(Boolean))],
        meta: record ? (moodByKey[record.mood] || null) : null
      }
    })
    months.push({
      index: monthIndex,
      key: `${safeYear}-${String(monthIndex + 1).padStart(2, '0')}`,
      label: new Date(safeYear, monthIndex, 1, 12).toLocaleDateString('en-US', { month: 'long' }),
      short: new Date(safeYear, monthIndex, 1, 12).toLocaleDateString('en-US', { month: 'short' }),
      days
    })
  }

  const distribution = [...frequency.entries()]
    .map(([mood, count]) => ({
      mood,
      count,
      percent: recordedDays ? Math.round((count / recordedDays) * 100) : 0,
      meta: moodByKey[mood] || null
    }))
    .sort((a, b) => b.count - a.count)

  const monthly = months.map(month => {
    const monthRecorded = month.days.filter(day => day.mood).length
    const monthCounts = { positive: 0, neutral: 0, negative: 0 }
    for (const day of month.days) {
      if (!day.mood) continue
      const meta = moodByKey[day.mood]
      if (meta && monthCounts[meta.sentiment] !== undefined) monthCounts[meta.sentiment] += 1
    }
    return {
      key: month.key,
      label: month.label,
      short: month.short,
      recorded: monthRecorded,
      total: month.days.length,
      counts: monthCounts
    }
  })

  return {
    year: safeYear,
    months,
    stats: {
      totalDays: months.reduce((sum, month) => sum + month.days.length, 0),
      recordedDays,
      noMoodDays,
      mostFrequent: distribution[0] || null,
      distribution,
      monthly,
      sentiments: sentimentCounts
    },
    moods,
    moodByKey,
    daily
  }
}

export async function getPixelDetail(date) {
  if (!isValidISO(date)) throw new Error('Choose a valid date.')
  const [moods, moodLog, entries, moodLogs] = await Promise.all([
    listMoodOptions(),
    journalRepo.getMoodByDate(date),
    journalRepo.getJournalEntriesByDate(date),
    journalRepo.listMoodsInRange(date, date)
  ])
  const moodByKey = Object.fromEntries(moods.map(mood => [mood.value, mood]))
  const daily = resolveDailyMoods({ startDate: date, endDate: date, moodLogs, entries })
  const record = daily.get(date) || null
  const withAttachments = []
  for (const entry of entries) {
    const attachments = await journalRepo.listAttachmentsForEntry(entry.id)
    withAttachments.push({ ...entry, attachments })
  }
  return {
    date,
    moodLog,
    mood: record?.mood || '',
    intensity: record?.intensity ?? null,
    note: record?.note || '',
    source: record?.source || '',
    meta: record?.mood ? (moodByKey[record.mood] || null) : null,
    entries: withAttachments
  }
}

export async function getYearPreview(year = new Date().getFullYear()) {
  const data = await getYearInPixels(year)
  return {
    year: data.year,
    months: data.months.map(month => ({
      key: month.key,
      short: month.short,
      days: month.days.map(day => ({
        iso: day.iso,
        day: day.day,
        mood: day.mood,
        color: day.meta?.color || '',
        isToday: day.isToday,
        hasEntries: day.hasEntries
      }))
    })),
    stats: data.stats
  }
}

export function todayYear() {
  return new Date().getFullYear()
}

export function shiftYear(year, amount) {
  return Number(year) + Number(amount)
}

export function isoForDate(year, monthIndex, day) {
  return toISO(new Date(year, monthIndex, day, 12))
}

export function nextDate(date) {
  return addDays(date, 1)
}
