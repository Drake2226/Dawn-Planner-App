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
  DAILY_BONUS: 25
}

// Level thresholds: level L starts at 50 * (L - 1)^2 XP.
export function xpForLevel(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1))
  return 50 * Math.pow(safeLevel - 1, 2)
}

export function levelFromXp(xp) {
  const safeXp = Math.max(0, Number(xp) || 0)
  return Math.floor(Math.sqrt(safeXp / 50)) + 1
}

export function levelInfo(xp) {
  const safeXp = Math.max(0, Number(xp) || 0)
  const level = levelFromXp(safeXp)
  const currentLevelXp = xpForLevel(level)
  const nextLevelXp = xpForLevel(level + 1)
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
