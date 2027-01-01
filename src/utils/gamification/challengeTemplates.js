// Daily challenge templates. Each template only references supported activity
// types from activityRules.js and real modules; `modules` gates eligibility on
// modules that already have records (or are always available, like life areas).
import { buildSeededRotation, filterEligibleTemplates } from './challengeEngine.js'

export const CHALLENGE_DIFFICULTIES = ['easy', 'medium', 'hard']

export const CHALLENGE_TEMPLATES = [
  // Always available (life areas are seeded by default).
  { id: 'life_area_checkin', title: 'Life Area Check-in', description: 'Review one life area today.', icon: 'target', tone: 'mint', difficulty: 'easy', activityTypes: ['life_area_assessed'], target: 1, modules: ['life_areas'], xp: 10, points: 2, companionXp: 4 },
  { id: 'life_area_pair', title: 'Two Small Check-ins', description: 'Review two life areas today.', icon: 'target', tone: 'mint', difficulty: 'medium', activityTypes: ['life_area_assessed'], target: 2, modules: ['life_areas'], xp: 18, points: 3, companionXp: 6 },
  { id: 'life_area_balance', title: 'Balance Check', description: 'Review three life areas today.', icon: 'target', tone: 'mint', difficulty: 'hard', activityTypes: ['life_area_assessed'], target: 3, modules: ['life_areas'], xp: 26, points: 5, companionXp: 8 },

  // Tasks
  { id: 'tasks_two', title: 'Clear Two', description: 'Complete 2 tasks today.', icon: 'check-circle-2', tone: 'mint', difficulty: 'easy', activityTypes: ['task_completed'], target: 2, modules: ['tasks'], xp: 12, points: 2, companionXp: 5 },
  { id: 'tasks_four', title: 'Steady Progress', description: 'Complete 4 tasks today.', icon: 'list-checks', tone: 'sky', difficulty: 'medium', activityTypes: ['task_completed'], target: 4, modules: ['tasks'], xp: 20, points: 3, companionXp: 7 },
  { id: 'tasks_six', title: 'Task Blitz', description: 'Complete 6 tasks today.', icon: 'trophy', tone: 'butter', difficulty: 'hard', activityTypes: ['task_completed'], target: 6, modules: ['tasks'], xp: 30, points: 5, companionXp: 10 },
  { id: 'priority_tasks', title: 'Important First', description: 'Complete 1 high-priority task today.', icon: 'flag', tone: 'rose', difficulty: 'medium', activityTypes: ['priority_task_completed'], target: 1, modules: ['tasks'], xp: 15, points: 2, companionXp: 5 },
  { id: 'overdue_task', title: 'Fresh Start', description: 'Complete an overdue task today.', icon: 'flag', tone: 'peach', difficulty: 'medium', activityTypes: ['overdue_task_completed'], target: 1, modules: ['tasks'], xp: 15, points: 2, companionXp: 5 },

  // Habits
  { id: 'habits_two', title: 'Habit Glow', description: 'Complete 2 habits today.', icon: 'sprout', tone: 'mint', difficulty: 'easy', activityTypes: ['habit_completed'], target: 2, modules: ['habits'], xp: 12, points: 2, companionXp: 5 },
  { id: 'habits_four', title: 'Routine Builder', description: 'Complete 4 habits today.', icon: 'sprout', tone: 'sky', difficulty: 'medium', activityTypes: ['habit_completed'], target: 4, modules: ['habits'], xp: 20, points: 3, companionXp: 7 },
  { id: 'habits_six', title: 'Habit Champion', description: 'Complete 6 habits today.', icon: 'flame', tone: 'butter', difficulty: 'hard', activityTypes: ['habit_completed'], target: 6, modules: ['habits'], xp: 30, points: 5, companionXp: 10 },

  // Journal / mood / gratitude
  { id: 'journal_one', title: 'Dear Diary', description: 'Write one journal entry today.', icon: 'pen-line', tone: 'lavender', difficulty: 'easy', activityTypes: ['journal_entry_saved'], target: 1, modules: ['journal'], xp: 12, points: 2, companionXp: 5 },
  { id: 'journal_two', title: 'Two Pages', description: 'Write 2 journal entries today.', icon: 'book-open', tone: 'lavender', difficulty: 'medium', activityTypes: ['journal_entry_saved'], target: 2, modules: ['journal'], xp: 18, points: 3, companionXp: 7 },
  { id: 'mood_checkin', title: 'Mood Check-in', description: 'Log your mood today.', icon: 'smile', tone: 'rose', difficulty: 'easy', activityTypes: ['mood_logged'], target: 1, modules: ['journal'], xp: 10, points: 2, companionXp: 4 },
  { id: 'gratitude_two', title: 'Gratitude Notes', description: 'Write 2 gratitude entries today.', icon: 'heart', tone: 'rose', difficulty: 'medium', activityTypes: ['gratitude_entry_saved'], target: 2, modules: ['gratitude'], xp: 16, points: 3, companionXp: 6 },
  { id: 'reflection_mix', title: 'Reflect Twice', description: 'Save 2 journal, mood or gratitude entries today.', icon: 'feather', tone: 'lavender', difficulty: 'medium', activityTypes: ['journal_entry_saved', 'mood_logged', 'gratitude_entry_saved'], target: 2, modules: ['journal', 'gratitude'], xp: 18, points: 3, companionXp: 6 },

  // Wellness
  { id: 'water_goal', title: 'Hydration Hero', description: 'Reach your water goal today.', icon: 'droplets', tone: 'sky', difficulty: 'easy', activityTypes: ['water_goal_reached'], target: 1, modules: ['wellness'], xp: 12, points: 2, companionXp: 5 },
  { id: 'meditation_one', title: 'Quiet Moment', description: 'Log a meditation session today.', icon: 'brain', tone: 'lavender', difficulty: 'easy', activityTypes: ['meditation_logged'], target: 1, modules: ['wellness'], xp: 12, points: 2, companionXp: 5 },
  { id: 'breathing_one', title: 'Slow Breath', description: 'Complete a breathing session today.', icon: 'leaf', tone: 'mint', difficulty: 'easy', activityTypes: ['breathing_logged'], target: 1, modules: ['wellness'], xp: 10, points: 2, companionXp: 4 },
  { id: 'steps_goal', title: 'Step It Out', description: 'Reach your steps goal today.', icon: 'footprints', tone: 'mint', difficulty: 'medium', activityTypes: ['steps_goal_reached'], target: 1, modules: ['wellness'], xp: 16, points: 3, companionXp: 6 },
  { id: 'wellness_two', title: 'Wellness Pair', description: 'Complete 2 wellness activities today.', icon: 'heart-pulse', tone: 'peach', difficulty: 'medium', activityTypes: ['water_goal_reached', 'meditation_logged', 'breathing_logged', 'steps_goal_reached'], target: 2, modules: ['wellness'], xp: 18, points: 3, companionXp: 7 },

  // Workout / self-care / food
  { id: 'workout_one', title: 'Move Your Body', description: 'Complete a workout today.', icon: 'dumbbell', tone: 'peach', difficulty: 'medium', activityTypes: ['workout_completed'], target: 1, modules: ['workout'], xp: 18, points: 3, companionXp: 7 },
  { id: 'selfcare_two', title: 'Care Ritual', description: 'Complete 2 self-care activities today.', icon: 'heart', tone: 'rose', difficulty: 'easy', activityTypes: ['selfcare_completed'], target: 2, modules: ['selfcare'], xp: 12, points: 2, companionXp: 5 },
  { id: 'meals_two', title: 'Mindful Meals', description: 'Log 2 meals today.', icon: 'salad', tone: 'mint', difficulty: 'easy', activityTypes: ['meal_logged'], target: 2, modules: ['food'], xp: 10, points: 2, companionXp: 4 },

  // Growth / reading / finance / focus / vision
  { id: 'goal_milestone_one', title: 'Milestone Moment', description: 'Complete a goal milestone today.', icon: 'flag', tone: 'lavender', difficulty: 'medium', activityTypes: ['goal_milestone_completed'], target: 1, modules: ['goals'], xp: 18, points: 3, companionXp: 7 },
  { id: 'goal_review_one', title: 'Reflect on Goals', description: 'Complete a goal review today.', icon: 'notebook-pen', tone: 'lavender', difficulty: 'easy', activityTypes: ['goal_review_completed'], target: 1, modules: ['goals'], xp: 12, points: 2, companionXp: 5 },
  { id: 'reading_log_one', title: 'Read a Little', description: 'Log reading progress today.', icon: 'book-open', tone: 'butter', difficulty: 'easy', activityTypes: ['reading_logged'], target: 1, modules: ['reading'], xp: 12, points: 2, companionXp: 5 },
  { id: 'book_finish', title: 'The End', description: 'Finish a book today.', icon: 'book-open-check', tone: 'butter', difficulty: 'hard', activityTypes: ['book_completed'], target: 1, modules: ['reading'], xp: 28, points: 5, companionXp: 10 },
  { id: 'finance_log', title: 'Money Note', description: 'Record a transaction today.', icon: 'wallet', tone: 'mint', difficulty: 'easy', activityTypes: ['finance_transaction_created'], target: 1, modules: ['finance'], xp: 10, points: 2, companionXp: 4 },
  { id: 'focus_one', title: 'Deep Focus', description: 'Complete a focus session today.', icon: 'timer', tone: 'sky', difficulty: 'medium', activityTypes: ['focus_session_completed'], target: 1, modules: ['focus'], xp: 16, points: 3, companionXp: 6 },
  { id: 'vision_two', title: 'Dream Board', description: 'Add 2 items to a vision board today.', icon: 'star', tone: 'rose', difficulty: 'easy', activityTypes: ['vision_board_item_added'], target: 2, modules: ['vision'], xp: 12, points: 2, companionXp: 5 }
]

export function getChallengeTemplate(id) {
  return CHALLENGE_TEMPLATES.find(template => template.id === id) || null
}

export function eligibleChallengeTemplates(enabledModules = []) {
  return filterEligibleTemplates(CHALLENGE_TEMPLATES, enabledModules)
}

// Stable seeded order for the date so top-ups preserve earlier picks.
export function challengeRotationForDate(dateISO, enabledModules = []) {
  return buildSeededRotation(eligibleChallengeTemplates(enabledModules), {
    seedKey: `challenge:${dateISO}`,
    difficulties: CHALLENGE_DIFFICULTIES
  })
}

export function selectDailyChallenges({ date, enabledModules = [], count = 3, excludeTemplateIds = [] } = {}) {
  const rotation = challengeRotationForDate(date, enabledModules)
  const excluded = new Set(excludeTemplateIds || [])
  const limit = Math.max(0, Math.min(6, Math.round(Number(count) || 0)))
  return rotation.filter(template => !excluded.has(template.id)).slice(0, limit)
}

export function templateToChallengeRow(template, challengeDate, nowISO) {
  return {
    challenge_date: challengeDate,
    template_id: template.id,
    title: template.title,
    description: template.description,
    icon: template.icon,
    tone: template.tone,
    difficulty: template.difficulty,
    activity_types: JSON.stringify(template.activityTypes),
    target: template.target,
    progress: 0,
    status: 'active',
    xp_reward: template.xp,
    points_reward: template.points,
    companion_xp_reward: template.companionXp,
    completed_at: null,
    created_at: nowISO,
    updated_at: nowISO
  }
}

export function challengeActivityTypes(row) {
  try {
    const parsed = JSON.parse(row.activity_types || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function challengeProgressFromActivities(row, activities = []) {
  const types = new Set(challengeActivityTypes(row))
  const count = (activities || []).filter(activity => types.has(activity.activity_type)).length
  const target = Math.max(1, Number(row.target) || 1)
  return {
    progress: Math.min(target, count),
    rawProgress: count,
    target,
    percent: Math.min(100, Math.round((count / target) * 100)),
    complete: count >= target
  }
}
