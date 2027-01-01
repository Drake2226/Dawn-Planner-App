// Central configuration for user XP, level thresholds and points.
// Kept free of database or Vue imports so it can be unit tested in Node and
// reused by every gamification service.

export const XP_REWARDS = {
  TASK: 10,
  HABIT: 8,
  JOURNAL: 5,
  TRANSACTION: 2,
  READING_LOG: 5,
  BOOK_FINISHED: 25,
  GOAL_MILESTONE: 10,
  GOAL_COMPLETE: 50,
  MEDITATION: 10,
  BREATHING: 5,
  WATER_GOAL: 10,
  STEPS_GOAL: 10,
  DAILY_BONUS: 25,
  MOOD: 2,
  GRATITUDE: 3,
  WORKOUT: 10,
  SELF_CARE: 5,
  MEAL: 2,
  ROADMAP_STEP: 5,
  GOAL_REVIEW: 5,
  LIFE_AREA: 5,
  FOCUS_SESSION: 5,
  VISION_ITEM: 2
}

// Level thresholds: level L starts at 50 * (L - 1)^2 XP.
export const LEVEL_BASE_XP = 50

export function xpForLevel(level, base = LEVEL_BASE_XP) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1))
  return base * Math.pow(safeLevel - 1, 2)
}

export function levelFromXp(xp, base = LEVEL_BASE_XP) {
  const safeXp = Math.max(0, Number(xp) || 0)
  return Math.floor(Math.sqrt(safeXp / base)) + 1
}

export function levelInfo(xp, base = LEVEL_BASE_XP) {
  const safeXp = Math.max(0, Number(xp) || 0)
  const level = levelFromXp(safeXp, base)
  const currentLevelXp = xpForLevel(level, base)
  const nextLevelXp = xpForLevel(level + 1, base)
  const span = Math.max(1, nextLevelXp - currentLevelXp)
  const intoLevel = Math.max(0, safeXp - currentLevelXp)
  return {
    xp: safeXp,
    level,
    currentLevelXp,
    nextLevelXp,
    xpIntoLevel: intoLevel,
    xpForNextLevel: span,
    xpRemaining: Math.max(0, nextLevelXp - safeXp),
    progressPercent: Math.min(100, Math.round((intoLevel / span) * 100))
  }
}

// Returns the levels crossed between two XP totals (inclusive of the new one).
export function levelsCrossed(previousXp, nextXp, base = LEVEL_BASE_XP) {
  const before = levelFromXp(previousXp, base)
  const after = levelFromXp(nextXp, base)
  const crossed = []
  for (let level = before + 1; level <= after; level += 1) crossed.push(level)
  return crossed
}
