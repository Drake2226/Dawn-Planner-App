// Backwards-compatible re-export of the central progression configuration.
// New gamification code should import from src/utils/gamification/* modules.
export { XP_REWARDS, LEVEL_BASE_XP, xpForLevel, levelFromXp, levelInfo, levelsCrossed } from './gamification/progression.js'
