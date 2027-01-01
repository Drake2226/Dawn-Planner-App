// Streak protection rules. A protected day is an overlay date that keeps a
// real streak alive; underlying records are never edited or fabricated.
import { addDays, diffDays, isValidISO, todayISO } from '../dates.js'

export const STREAK_PROTECTION_TYPES = ['habit', 'gratitude', 'journal', 'workout', 'selfcare', 'overall']

export const STREAK_TYPE_LABELS = {
  habit: 'Habit',
  gratitude: 'Gratitude',
  journal: 'Journal',
  workout: 'Workout',
  selfcare: 'Self-care',
  overall: 'Overall'
}

export const DEFAULT_PROTECTION_RULES = {
  mode: 'manual',
  maxDays: 3,
  windowDays: 2,
  minStreak: 3,
  cost: 1
}

export const PROTECTION_ROLLING_DAYS = 30

function clampInt(value, min, max, fallback) {
  const number = Math.round(Number(value))
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

export function normalizeProtectionRules(input = {}) {
  const data = input && typeof input === 'object' ? input : {}
  return {
    mode: data.mode === 'auto' ? 'auto' : 'manual',
    // The window is at least 2 so that yesterday can always be protected.
    maxDays: clampInt(data.maxDays, 1, 14, DEFAULT_PROTECTION_RULES.maxDays),
    windowDays: clampInt(data.windowDays, 2, 7, DEFAULT_PROTECTION_RULES.windowDays),
    minStreak: clampInt(data.minStreak, 1, 60, DEFAULT_PROTECTION_RULES.minStreak),
    cost: clampInt(data.cost, 1, 5, DEFAULT_PROTECTION_RULES.cost)
  }
}

export function protectedOverlay(dates = [], protectedDates = []) {
  const set = new Set()
  for (const value of [...(dates || []), ...(protectedDates || [])]) {
    const day = String(value || '').slice(0, 10)
    if (isValidISO(day)) set.add(day)
  }
  return [...set].sort()
}

// Consecutive covered days ending exactly at `date` (0 when `date` is missing).
export function streakEndingAt(covered, date) {
  if (!isValidISO(date) || !covered.has(date)) return 0
  let run = 0
  let cursor = date
  let guard = 0
  while (covered.has(cursor) && guard < 5000) {
    run += 1
    cursor = addDays(cursor, -1)
    guard += 1
  }
  return run
}

export function allowedProtectionDates(today, rules = DEFAULT_PROTECTION_RULES) {
  const safeToday = isValidISO(today) ? today : todayISO()
  const normalized = normalizeProtectionRules(rules)
  const dates = []
  for (let offset = 1; offset <= normalized.windowDays - 1; offset += 1) {
    dates.push(addDays(safeToday, -offset))
  }
  return dates
}

export function protectionCountInWindow(usage = [], today, { windowDays = PROTECTION_ROLLING_DAYS } = {}) {
  const safeToday = isValidISO(today) ? today : todayISO()
  const from = addDays(safeToday, -windowDays)
  return (usage || []).filter(row => {
    const day = String(row.protected_date || row.protectedDate || '').slice(0, 10)
    return isValidISO(day) && day > from && day <= safeToday
  }).length
}

// Validates a request to protect `date` for a streak. `dates` are the real
// completion dates for that streak; `protectedDates` are existing protected
// days for the same streak; `usage` is all protection rows for the same streak;
// `ownedShields` is the current shield inventory quantity.
export function validateProtection({
  dates = [],
  protectedDates = [],
  date,
  today = todayISO(),
  rules = DEFAULT_PROTECTION_RULES,
  usage = [],
  ownedShields = 0,
  alreadyProtected = false
} = {}) {
  const normalized = normalizeProtectionRules(rules)
  const safeToday = isValidISO(today) ? today : todayISO()
  const day = String(date || '').slice(0, 10)
  if (!isValidISO(day)) return { ok: false, reason: 'invalid_date', message: 'Choose a valid date to protect.' }
  if (day >= safeToday) {
    return { ok: false, reason: 'not_past', message: 'Only a missed day before today can be protected.' }
  }
  const allowed = allowedProtectionDates(safeToday, normalized)
  if (!allowed.includes(day)) {
    return { ok: false, reason: 'outside_window', message: 'That day is outside the protection window.' }
  }
  const actual = new Set((dates || []).map(value => String(value || '').slice(0, 10)).filter(isValidISO))
  const covered = new Set([...actual, ...(protectedDates || []).map(value => String(value || '').slice(0, 10)).filter(isValidISO)])
  if (actual.has(day)) {
    return { ok: false, reason: 'already_recorded', message: 'That day already has a real record.' }
  }
  if (alreadyProtected || covered.has(day)) {
    return { ok: false, reason: 'already_protected', message: 'That day is already protected.' }
  }
  const previousDay = addDays(day, -1)
  if (!covered.has(previousDay)) {
    return { ok: false, reason: 'no_active_streak', message: 'Only a recent streak can be protected.' }
  }
  const streakBefore = streakEndingAt(covered, previousDay)
  if (streakBefore < normalized.minStreak) {
    return {
      ok: false,
      reason: 'streak_too_short',
      message: `A streak of at least ${normalized.minStreak} days is needed before a missed day.`,
      streakBefore
    }
  }
  const usedInWindow = protectionCountInWindow(usage, safeToday)
  if (usedInWindow >= normalized.maxDays) {
    return { ok: false, reason: 'limit_reached', message: `You can protect up to ${normalized.maxDays} days in 30 days for this streak.`, streakBefore }
  }
  if (Number(ownedShields) < normalized.cost) {
    return { ok: false, reason: 'no_shields', message: 'No Streak Shield available. Earn one with a 7-day habit streak or in the shop.', streakBefore }
  }
  return { ok: true, reason: '', message: '', streakBefore }
}

// Auto mode picks the most recent protectable missed day for a streak.
export function findAutoProtectDate({
  dates = [],
  protectedDates = [],
  today = todayISO(),
  rules = DEFAULT_PROTECTION_RULES,
  usage = [],
  ownedShields = 0
} = {}) {
  const normalized = normalizeProtectionRules(rules)
  const allowed = allowedProtectionDates(today, normalized)
  for (const day of allowed) {
    const result = validateProtection({ dates, protectedDates, date: day, today, rules: normalized, usage, ownedShields })
    if (result.ok) return { date: day, ...result }
  }
  return null
}

export function protectionReasonLabel(reason) {
  const map = {
    invalid_date: 'Choose a valid date.',
    not_past: 'Only a missed day before today can be protected.',
    outside_window: 'That day is outside the protection window.',
    already_recorded: 'That day already has a real record.',
    already_protected: 'That day is already protected.',
    no_active_streak: 'Only a recent streak can be protected.',
    streak_too_short: 'That streak is too short to protect.',
    limit_reached: 'Protection limit reached for this month.',
    no_shields: 'No Streak Shield available.'
  }
  return map[reason] || 'This streak cannot be protected right now.'
}

// Overlays protected days onto dates for streak calculations.
export function overlayDates(dates = [], protectedDates = []) {
  return protectedOverlay(dates, protectedDates)
}

// Streak stats with protection applied only to current/longest streak runs.
export function protectedStreakStats(dates = [], protectedDates = [], today = todayISO()) {
  const overlay = new Set(protectedOverlay(dates, protectedDates))
  const sorted = [...overlay].sort()
  const actualCount = new Set((dates || []).map(value => String(value || '').slice(0, 10)).filter(isValidISO)).size
  if (!sorted.length) return { current: 0, longest: 0, totalDays: actualCount, protectedDays: Math.max(0, overlay.size - actualCount) }
  let longest = 1
  let run = 1
  for (let index = 1; index < sorted.length; index += 1) {
    if (diffDays(sorted[index - 1], sorted[index]) === 1) {
      run += 1
      if (run > longest) longest = run
    } else {
      run = 1
    }
  }
  const has = overlay
  const safeToday = isValidISO(today) ? today : todayISO()
  const anchor = has.has(safeToday) ? safeToday : (has.has(addDays(safeToday, -1)) ? addDays(safeToday, -1) : '')
  const current = anchor ? streakEndingAt(has, anchor) : 0
  return {
    current,
    longest,
    totalDays: actualCount,
    protectedDays: Math.max(0, overlay.size - actualCount)
  }
}
