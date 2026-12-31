import { addDays, diffDays, isValidISO, todayISO } from './dates.js'

// A day counts once when at least one saved record exists on that local ISO date.
// Duplicate dates are ignored, so repeated saves never increase a streak.
export function calculateStreaks(dates = [], today = todayISO()) {
  const unique = [...new Set(
    (Array.isArray(dates) ? dates : [])
      .map(value => String(value || '').slice(0, 10))
      .filter(isValidISO)
  )].sort()

  if (!unique.length) return { current: 0, longest: 0, totalDays: 0 }

  let longest = 1
  let run = 1
  for (let index = 1; index < unique.length; index += 1) {
    if (diffDays(unique[index - 1], unique[index]) === 1) {
      run += 1
      if (run > longest) longest = run
    } else {
      run = 1
    }
  }

  const has = new Set(unique)
  const anchor = has.has(today) ? today : (has.has(addDays(today, -1)) ? addDays(today, -1) : '')
  let current = 0
  if (anchor) {
    let cursor = anchor
    while (has.has(cursor)) {
      current += 1
      cursor = addDays(cursor, -1)
    }
  }

  return { current, longest, totalDays: unique.length }
}
