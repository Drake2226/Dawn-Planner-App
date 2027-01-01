import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { useGamificationStore } from 'src/stores/gamification'
import { levelInfo } from 'src/utils/gamification/progression'
import { bestStreakAcrossHabits } from 'src/utils/habitStats'
import { todayISO } from 'src/utils/dates'
import { appAdapter } from 'src/database/repositories/gamificationAdapter'
import {
  getProgress,
  listAchievements,
  listProtectionUsage
} from 'src/database/repositories/gamificationRepository'
import {
  recordActivity,
  revokeActivity as engineRevokeActivity,
  refreshGamification as engineRefreshGamification,
  awardDailyBonus as engineAwardDailyBonus,
  awardBadge
} from 'src/services/gamificationEngine'
import { countCompletedTasks } from 'src/database/repositories/taskRepository'
import { countHabitCompletions, getAllHabitLogs, listHabits } from 'src/database/repositories/habitRepository'
import { countAllJournalEntries } from 'src/database/repositories/journalRepository'
import { countCompletedBooks } from 'src/database/repositories/readingRepository'
import { countGoalsByStatus } from 'src/database/repositories/goalRepository'
import { countBudgets } from 'src/database/repositories/financeRepository'
import { getRecentWellnessLogs, getWaterLogsInRange } from 'src/database/repositories/wellnessRepository'

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function uiRef() {
  return useUiStore(piniaInstance)
}

export function isGamificationEnabled() {
  return Boolean(settingsRef().gamification)
}

export function engineOptions(overrides = {}) {
  const settings = settingsRef()
  return {
    enabled: settings.gamification !== false,
    weekStart: Number(settings.weekStart) || 0,
    challengeCount: Number(settings.gamificationChallenges) || 3,
    questCount: Number(settings.gamificationQuests) || 3,
    ...overrides
  }
}

function pushCelebration(entry) {
  try {
    useGamificationStore(piniaInstance).celebrate(entry)
  } catch {
    // Celebrations are decorative; never let them break a write flow.
  }
}

export function notifyGamificationSummary(summary, { silent = false } = {}) {
  if (!summary || summary.skipped || summary.duplicate) return
  const ui = uiRef()
  const rewards = summary.rewards || {}
  const bonus = summary.bonusRewards || {}
  const xp = (Number(rewards.xp) || 0) + (Number(bonus.xp) || 0)
  const points = (Number(rewards.points) || 0) + (Number(bonus.points) || 0)

  if (!silent) {
    if (xp > 0 && points > 0) ui.notify(`+${xp} XP · +${points} points`, 'xp', 1900)
    else if (xp > 0) ui.notify(`+${xp} XP`, 'xp', 1700)
    else if (points > 0) ui.notify(`+${points} points`, 'success', 1700)
  }

  for (const challenge of summary.challengesCompleted || []) {
    ui.notify(`Challenge complete: ${challenge.title}`, 'success', 3400)
    pushCelebration({
      tone: challenge.tone,
      icon: challenge.icon,
      title: `Challenge complete: ${challenge.title}`,
      message: `+${challenge.rewards?.xp || 0} XP · +${challenge.rewards?.points || 0} points`,
      xp: challenge.rewards?.xp,
      points: challenge.rewards?.points
    })
  }
  for (const quest of summary.questsCompleted || []) {
    ui.notify(`Quest complete: ${quest.title}`, 'success', 3800)
    pushCelebration({
      tone: quest.tone,
      icon: quest.icon,
      title: `Quest complete: ${quest.title}`,
      message: `+${quest.rewards?.xp || 0} XP · +${quest.rewards?.points || 0} points${quest.rewards?.bonusItemCode ? ' · bonus item' : ''}`,
      xp: quest.rewards?.xp,
      points: quest.rewards?.points
    })
  }
  if (summary.levelUp) {
    ui.notify(`Level ${summary.levelAfter} reached! Keep shining.`, 'success', 3600)
    pushCelebration({
      tone: 'butter',
      icon: 'crown',
      title: `Level ${summary.levelAfter}!`,
      message: 'A new level on your journey.'
    })
  }
}

// Central activity entry point. Gamification failures are logged and never
// interrupt the underlying feature save (tasks, habits, journal, etc.).
export async function trackActivity(input = {}, { silent = false, ...overrides } = {}) {
  if (!isGamificationEnabled()) return { skipped: true, reason: 'disabled' }
  try {
    const summary = await recordActivity(appAdapter, input, engineOptions(overrides))
    notifyGamificationSummary(summary, { silent })
    return summary
  } catch (error) {
    console.warn('[Dawn Planner] Gamification activity skipped:', error)
    return { error: error?.message || 'Gamification failed.' }
  }
}

export async function revokeActivity(input = {}, { silent = true, ...overrides } = {}) {
  try {
    return await engineRevokeActivity(appAdapter, input, engineOptions(overrides))
  } catch (error) {
    console.warn('[Dawn Planner] Gamification revoke skipped:', error)
    return { deleted: 0, error: error?.message || 'Gamification failed.' }
  }
}

export async function refreshGamification({ silent = false } = {}) {
  if (!isGamificationEnabled()) return { skipped: true, reason: 'disabled' }
  try {
    const summary = await engineRefreshGamification(appAdapter, engineOptions())
    notifyGamificationSummary(summary, { silent })
    return summary
  } catch (error) {
    console.warn('[Dawn Planner] Gamification refresh skipped:', error)
    return { error: error?.message || 'Gamification refresh failed.' }
  }
}

export async function awardDailyBonus(date = todayISO()) {
  if (!isGamificationEnabled()) return { skipped: true, reason: 'disabled' }
  try {
    const result = await engineAwardDailyBonus(appAdapter, { date }, engineOptions())
    if (result?.granted) {
      uiRef().notify(`All tasks done! +${result.amount} XP bonus`, 'xp', 3000)
      if (result.levelUp) uiRef().notify(`Level ${result.levelAfter} reached! Keep shining.`, 'success', 3400)
    }
    return result
  } catch (error) {
    console.warn('[Dawn Planner] Daily bonus skipped:', error)
    return { granted: false, error: error?.message || 'Daily bonus failed.' }
  }
}

export async function collectAchievementMetrics() {
  const settings = settingsRef()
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
    habitLogs,
    protectionRows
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
    getAllHabitLogs(),
    listProtectionUsage()
  ])

  const logsByHabit = {}
  for (const log of habitLogs) {
    if (!logsByHabit[log.habit_id]) logsByHabit[log.habit_id] = []
    logsByHabit[log.habit_id].push(log)
  }
  const protectedDatesByHabit = {}
  for (const row of protectionRows) {
    if (row.streak_type !== 'habit' || !String(row.streak_key).startsWith('habit:')) continue
    const habitId = String(row.streak_key).slice('habit:'.length)
    if (!protectedDatesByHabit[habitId]) protectedDatesByHabit[habitId] = []
    protectedDatesByHabit[habitId].push(row.protected_date)
  }
  const bestStreak = bestStreakAcrossHabits(habits, logsByHabit, {
    today: todayISO(),
    weekStart: settings.weekStart,
    protectedDatesByHabit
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
  const progress = await getProgress()
  const level = levelInfo(progress.xp).level

  const conditions = {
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
    hydrated_7: hydratedDays >= 7,
    level_5: level >= 5
  }
  const metrics = {
    first_task: [completedTasks, 1],
    task_10: [completedTasks, 10],
    task_50: [completedTasks, 50],
    first_habit: [habitCompletions, 1],
    streak_3: [bestStreak, 3],
    streak_7: [bestStreak, 7],
    streak_14: [bestStreak, 14],
    streak_30: [bestStreak, 30],
    first_journal: [journalCount, 1],
    journal_10: [journalCount, 10],
    first_goal: [activeGoals + completedGoals + archivedGoals, 1],
    goal_complete: [completedGoals, 1],
    first_book: [completedBooks, 1],
    book_5: [completedBooks, 5],
    first_budget: [budgetCount, 1],
    mindful_10: [meditationMinutes, 10],
    hydrated_7: [hydratedDays, 7],
    level_5: [level, 5]
  }
  return { conditions, metrics }
}

// Evaluates every locked badge from real records, unlocks newly earned ones and
// grants their rewards through the idempotent ledger.
export async function evaluateAchievements() {
  if (!isGamificationEnabled()) return []
  try {
    const achievements = await listAchievements()
    const locked = achievements.filter(item => !item.unlocked_at)
    if (!locked.length) return []
    const { conditions } = await collectAchievementMetrics()
    const unlockedNow = []
    for (const achievement of locked) {
      if (achievement.code === 'level_5') continue
      if (!conditions[achievement.code]) continue
      const result = await awardBadge(appAdapter, {
        code: achievement.code,
        xpReward: Number(achievement.xp_reward) || 0,
        grantShield: achievement.code === 'streak_7',
        title: achievement.title
      }, engineOptions())
      if (result?.newlyUnlocked) unlockedNow.push({ ...achievement, ...result, achievement })
    }
    // Level badge is evaluated after other badge XP has been granted.
    const levelBadge = locked.find(item => item.code === 'level_5')
    if (levelBadge) {
      const progress = await getProgress()
      if (levelInfo(progress.xp).level >= 5) {
        const result = await awardBadge(appAdapter, {
          code: 'level_5',
          xpReward: Number(levelBadge.xp_reward) || 0,
          grantShield: false,
          title: levelBadge.title
        }, engineOptions())
        if (result?.newlyUnlocked) unlockedNow.push({ ...levelBadge, ...result, achievement: levelBadge })
      }
    }
    const ui = uiRef()
    for (const badge of unlockedNow) {
      const title = badge.title || badge.achievement?.title || badge.code
      ui.notify(`Badge unlocked: ${title} (+${badge.xp || badge.achievement?.xp_reward || 0} XP)`, 'badge', 3800)
      if (badge.shieldGranted) ui.notify('Streak Shield added to your inventory', 'success', 3200)
      if (badge.levelUp) ui.notify(`Level ${badge.levelAfter} reached! Keep shining.`, 'success', 3400)
      pushCelebration({
        tone: 'lavender',
        icon: 'award',
        title: `Badge unlocked: ${title}`,
        message: badge.shieldGranted ? 'Includes a Streak Shield!' : `+${badge.xp || 0} XP`
      })
    }
    return unlockedNow
  } catch (error) {
    console.warn('[Dawn Planner] Achievement evaluation skipped:', error)
    return []
  }
}
