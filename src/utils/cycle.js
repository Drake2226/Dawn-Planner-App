import { DEFAULT_CYCLE_SETTINGS } from './constants.js'
import { addDays, diffDays, isValidISO } from './dates.js'

const FLOW_GRADES = ['none', 'light', 'medium', 'heavy']
const MAX_GAP = 60
const MIN_GAP = 15
const MAX_AVERAGED_GAPS = 6

export function isFlowDay(log) {
  return Boolean(log) && FLOW_GRADES.includes(log.flow) && log.flow !== 'none'
}

export function parseSymptoms(log) {
  if (!log) return []
  if (Array.isArray(log.symptoms)) return log.symptoms.map(String)
  try {
    const parsed = JSON.parse(log.symptoms || '[]')
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

// Contiguous stretches of flow days become period episodes.
export function groupEpisodes(logs = []) {
  const flowDays = logs
    .filter(isFlowDay)
    .map(log => ({ ...log, log_date: log.log_date }))
    .sort((a, b) => (a.log_date < b.log_date ? -1 : a.log_date > b.log_date ? 1 : 0))

  const episodes = []
  let current = null
  for (const day of flowDays) {
    if (current && diffDays(current.end, day.log_date) === 1) {
      current.end = day.log_date
      current.days += 1
      current.logs.push(day)
      continue
    }
    current = {
      start: day.log_date,
      end: day.log_date,
      days: 1,
      logs: [day]
    }
    episodes.push(current)
  }
  return episodes
}

export function averageCycleLength(episodes = []) {
  const starts = episodes.map(episode => episode.start)
  const gaps = []
  for (let index = 1; index < starts.length; index += 1) {
    const gap = diffDays(starts[index - 1], starts[index])
    if (gap >= MIN_GAP && gap <= MAX_GAP) gaps.push(gap)
  }
  const recent = gaps.slice(-MAX_AVERAGED_GAPS)
  if (!recent.length) return null
  return Math.round(recent.reduce((total, gap) => total + gap, 0) / recent.length)
}

export function averagePeriodLength(episodes = []) {
  const recent = episodes.slice(-MAX_AVERAGED_GAPS).map(episode => episode.days)
  if (!recent.length) return null
  return Math.max(1, Math.round(recent.reduce((total, days) => total + days, 0) / recent.length))
}

export function normalizeCycleSettings(input = {}) {
  const cycle = Number(input.cycle_length)
  const period = Number(input.period_length)
  return {
    cycle_length: cycle >= MIN_GAP && cycle <= MAX_GAP ? Math.round(cycle) : DEFAULT_CYCLE_SETTINGS.cycle_length,
    period_length: period >= 1 && period <= 14 ? Math.round(period) : DEFAULT_CYCLE_SETTINGS.period_length
  }
}

/**
 * Builds the calendar view model for a cycle: flow days, period episodes,
 * forecasts for upcoming periods and simple status text.
 * Everything here is an estimate based on the user's own logs.
 */
export function buildCycleOverview(logs = [], settings = {}, today = '', options = {}) {
  const safeSettings = normalizeCycleSettings(settings)
  const rollout = options.rollout !== false
  const episodes = groupEpisodes(logs)
  const logsByDate = new Map(logs.map(log => [log.log_date, log]))

  const lastEpisode = episodes.length ? episodes[episodes.length - 1] : null
  const isOnPeriod = Boolean(lastEpisode && today && lastEpisode.start <= today && today <= lastEpisode.end)

  const cycleLength = averageCycleLength(episodes) || safeSettings.cycle_length
  const periodLength = averagePeriodLength(episodes) || safeSettings.period_length

  let nextStart = null
  if (lastEpisode) {
    nextStart = addDays(lastEpisode.start, cycleLength)
    while (rollout && today && diffDays(nextStart, today) > cycleLength) nextStart = addDays(nextStart, cycleLength)
  }

  const predictions = []
  if (nextStart && isValidISO(nextStart)) {
    for (let index = 0; index < 6; index += 1) {
      const start = addDays(nextStart, index * cycleLength)
      predictions.push({
        start,
        end: addDays(start, periodLength - 1)
      })
    }
  }

  return {
    episodes,
    logsByDate,
    cycleLength,
    periodLength,
    lastEpisode,
    isOnPeriod,
    nextStart,
    predictions,
    loggedCycles: Math.max(0, episodes.length - 1)
  }
}
