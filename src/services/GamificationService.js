import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { levelInfo } from 'src/utils/gamification'
import { bestStreakAcrossHabits } from 'src/utils/habitStats'
import { todayISO } from 'src/utils/dates'
import {
  getProgress,
  updateProgress,
  listAchievements,
  unlockAchievement
} from 'src/database/repositories/gamificationRepository'
import { countCompletedTasks } from 'src/database/repositories/taskRepository'
import { countHabitCompletions, getAllHabitLogs, listHabits } from 'src/database/repositories/habitRepository'
import { countAllJournalEntries } from 'src/database/repositories/journalRepository'
import { countCompletedBooks } from 'src/database/repositories/readingRepository'
import { countGoalsByStatus } from 'src/database/repositories/goalRepository'
import { countBudgets } from 'src/database/repositories/financeRepository'
import { getRecentWellnessLogs, getWaterLogsInRange } from 'src/database/repositories/wellnessRepository'

const PROGRESS_FIELDS = ['tasks_completed', 'habits_completed', 'journals_written']

function context() {
  return {
    settings: useSettingsStore(piniaInstance),
    ui: useUiStore(piniaInstance)
  }
}

function isEnabled() {
  return Boolean(useSettingsStore(piniaInstance).gamification)
}

export async function incrementProgress(field, amount = 1) {
  if (!isEnabled() || !PROGRESS_FIELDS.includes(field)) return
  const progress = await getProgress()
  await updateProgress({ [field]: Math.max(0, Number(progress[field]) + Number(amount)) })
}

export async function awardXp(amount, { silent = false } = {}) {
  const value = Number(amount) || 0
  if (!isEnabled() || value === 0) return null
  const { ui } = context()
  const progress = await getProgress()
  const before = levelInfo(progress.xp)
  const updated = await updateProgress({ xp: Math.max(0, Number(progress.xp) + value) })
  const after = levelInfo(updated.xp)
  if (value > 0 && !silent) ui.notify(`+${value} XP`, 'xp', 1700)
  if (after.level > before.level) {
    ui.notify(`Level ${after.level} reached! Keep shining.`, 'success', 3400)
  }
  return updated
}

async function buildAchievementConditions(settings) {
  const [
    completedTasks,
    habitCompletions,
    journalCount,
    activeGoals,
    completedGoals,
    archivedGoals,
    completedBooks,
    budgetCount,
    wellnessLogs,
    waterLogs,
    habits,
    habitLogs
  ] = await Promise.all([
    countCompletedTasks(),
    countHabitCompletions(),
    countAllJournalEntries(),
    countGoalsByStatus('active'),
    countGoalsByStatus('completed'),
    countGoalsByStatus('archived'),
    countCompletedBooks(),
    countBudgets(),
    getRecentWellnessLogs(100000),
    getWaterLogsInRange('0000-01-01', '9999-12-31'),
    listHabits({ includeArchived: true }),
    getAllHabitLogs()
  ])

  const logsByHabit = {}
  for (const log of habitLogs) {
    if (!logsByHabit[log.habit_id]) logsByHabit[log.habit_id] = []
    logsByHabit[log.habit_id].push(log)
  }
  const bestStreak = bestStreakAcrossHabits(habits, logsByHabit, {
    today: todayISO(),
    weekStart: settings.weekStart
  })
  const meditationMinutes = wellnessLogs.reduce((total, log) => total + (Number(log.meditation_minutes) || 0), 0)

  const goalsByDate = new Map(wellnessLogs.map(log => [log.log_date, Number(log.water_goal) || 8]))
  const cupsByDate = new Map()
  for (const log of waterLogs) {
    cupsByDate.set(log.log_date, (cupsByDate.get(log.log_date) || 0) + 1)
  }
  let hydratedDays = 0
  for (const [date, cups] of cupsByDate.entries()) {
    if (cups >= (goalsByDate.get(date) || 8)) hydratedDays += 1
  }

  return {
    first_task: completedTasks >= 1,
    task_10: completedTasks >= 10,
    task_50: completedTasks >= 50,
    first_habit: habitCompletions >= 1,
    streak_3: bestStreak >= 3,
    streak_7: bestStreak >= 7,
    streak_14: bestStreak >= 14,
    streak_30: bestStreak >= 30,
    first_journal: journalCount >= 1,
    journal_10: journalCount >= 10,
    first_goal: activeGoals + completedGoals + archivedGoals >= 1,
    goal_complete: completedGoals >= 1,
    first_book: completedBooks >= 1,
    book_5: completedBooks >= 5,
    first_budget: budgetCount >= 1,
    mindful_10: meditationMinutes >= 10,
    hydrated_7: hydratedDays >= 7
  }
}

// Checks every locked badge. Newly unlocked badges grant their bonus XP.
export async function evaluateAchievements() {
  if (!isEnabled()) return []
  const { settings, ui } = context()
  const progress = await getProgress()
  const before = levelInfo(progress.xp)
  const achievements = await listAchievements()
  const locked = achievements.filter(item => !item.unlocked_at)
  if (!locked.length) return []

  const conditions = await buildAchievementConditions(settings)
  const unlockedNow = []
  let xp = Number(progress.xp) || 0

  for (const achievement of locked) {
    if (achievement.code === 'level_5') continue
    if (!conditions[achievement.code]) continue
    const result = await unlockAchievement(achievement.code)
    if (result?.newlyUnlocked) {
      xp += Number(result.xp_reward) || 0
      unlockedNow.push(result)
    }
  }

  const levelBadge = locked.find(item => item.code === 'level_5')
  if (levelBadge && levelInfo(xp).level >= 5) {
    const result = await unlockAchievement('level_5')
    if (result?.newlyUnlocked) {
      xp += Number(result.xp_reward) || 0
      unlockedNow.push(result)
    }
  }

  if (xp !== Number(progress.xp)) {
    await updateProgress({ xp })
  }

  for (const badge of unlockedNow) {
    ui.notify(`Badge unlocked: ${badge.title} (+${badge.xp_reward} XP)`, 'badge', 3800)
  }
  const after = levelInfo(xp)
  if (after.level > before.level) {
    ui.notify(`Level ${after.level} reached! Keep shining.`, 'success', 3400)
  }

  return unlockedNow
}
