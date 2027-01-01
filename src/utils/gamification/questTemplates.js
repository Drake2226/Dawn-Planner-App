// Weekly quest templates. Every requirement counts real supported activities
// inside the user's local week (settings.weekStart). Quests are multi-step and
// complete only when every requirement is met.
import { buildSeededRotation, filterEligibleTemplates } from './challengeEngine.js'

export const QUEST_TEMPLATES = [
  // Always available (life areas are seeded by default).
  {
    id: 'quest_area_tour',
    title: 'Life Area Tour',
    description: 'Check in with a few parts of your life this week.',
    icon: 'target',
    tone: 'mint',
    modules: ['life_areas'],
    xp: 25,
    points: 6,
    companionXp: 10,
    requirements: [
      { key: 'assess', label: 'Review 3 life areas', activityTypes: ['life_area_assessed'], target: 3, mode: 'count' },
      { key: 'days', label: 'Check in on 2 different days', activityTypes: ['life_area_assessed'], target: 2, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_balance_week',
    title: 'Balance Week',
    description: 'Keep an eye on what matters across the week.',
    icon: 'target',
    tone: 'sky',
    modules: ['life_areas'],
    xp: 35,
    points: 8,
    companionXp: 12,
    requirements: [
      { key: 'assess', label: 'Review 4 life areas', activityTypes: ['life_area_assessed'], target: 4, mode: 'count' },
      { key: 'days', label: 'Check in on 3 different days', activityTypes: ['life_area_assessed'], target: 3, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_weekly_reflection',
    title: 'Weekly Reflection',
    description: 'A gentle weekly rhythm of checking in with your life areas.',
    icon: 'notebook-pen',
    tone: 'lavender',
    modules: ['life_areas'],
    xp: 45,
    points: 10,
    companionXp: 15,
    requirements: [
      { key: 'assess', label: 'Review 5 life areas', activityTypes: ['life_area_assessed'], target: 5, mode: 'count' },
      { key: 'days', label: 'Check in on 3 different days', activityTypes: ['life_area_assessed'], target: 3, mode: 'distinct_days' }
    ]
  },

  // Tasks & habits
  {
    id: 'quest_task_rhythm',
    title: 'Task Rhythm',
    description: 'Keep your tasks moving through the week.',
    icon: 'list-checks',
    tone: 'mint',
    modules: ['tasks'],
    xp: 35,
    points: 8,
    companionXp: 12,
    requirements: [
      { key: 'tasks', label: 'Complete 8 tasks', activityTypes: ['task_completed'], target: 8, mode: 'count' },
      { key: 'days', label: 'Complete a task on 4 different days', activityTypes: ['task_completed'], target: 4, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_habit_keeper',
    title: 'Habit Keeper',
    description: 'Show up for your habits across the week.',
    icon: 'sprout',
    tone: 'mint',
    modules: ['habits'],
    xp: 35,
    points: 8,
    companionXp: 12,
    requirements: [
      { key: 'habits', label: 'Complete 10 habits', activityTypes: ['habit_completed'], target: 10, mode: 'count' },
      { key: 'days', label: 'Complete a habit on 4 different days', activityTypes: ['habit_completed'], target: 4, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_balanced_week',
    title: 'Balanced Week',
    description: 'A steady mix of tasks and habits, with a shield as a bonus.',
    icon: 'scale',
    tone: 'butter',
    modules: ['tasks', 'habits'],
    xp: 45,
    points: 12,
    companionXp: 15,
    bonusItemCode: 'streak_shield',
    requirements: [
      { key: 'tasks', label: 'Complete 6 tasks', activityTypes: ['task_completed'], target: 6, mode: 'count' },
      { key: 'habits', label: 'Complete 5 habits', activityTypes: ['habit_completed'], target: 5, mode: 'count' },
      { key: 'days', label: 'Stay active on 4 different days', activityTypes: ['task_completed', 'habit_completed'], target: 4, mode: 'distinct_days' }
    ]
  },

  // Journal & gratitude
  {
    id: 'quest_mindful_week',
    title: 'Mindful Week',
    description: 'Make space for writing and gratitude.',
    icon: 'pen-line',
    tone: 'lavender',
    modules: ['journal', 'gratitude'],
    xp: 35,
    points: 8,
    companionXp: 12,
    requirements: [
      { key: 'journal', label: 'Write 2 journal entries', activityTypes: ['journal_entry_saved'], target: 2, mode: 'count' },
      { key: 'gratitude', label: 'Write 2 gratitude entries', activityTypes: ['gratitude_entry_saved'], target: 2, mode: 'count' },
      { key: 'days', label: 'Reflect on 3 different days', activityTypes: ['journal_entry_saved', 'gratitude_entry_saved', 'mood_logged'], target: 3, mode: 'distinct_days' }
    ]
  },

  // Wellness
  {
    id: 'quest_wellness_week',
    title: 'Wellness Week',
    description: 'Tend to your body and mind a few times this week.',
    icon: 'heart-pulse',
    tone: 'peach',
    modules: ['wellness'],
    xp: 35,
    points: 8,
    companionXp: 12,
    requirements: [
      { key: 'wellness', label: 'Complete 5 wellness activities', activityTypes: ['water_goal_reached', 'meditation_logged', 'breathing_logged', 'steps_goal_reached'], target: 5, mode: 'count' },
      { key: 'days', label: 'Check in on 3 different days', activityTypes: ['water_goal_reached', 'meditation_logged', 'breathing_logged', 'steps_goal_reached'], target: 3, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_move_week',
    title: 'Move More',
    description: 'Move your body a few times this week.',
    icon: 'dumbbell',
    tone: 'peach',
    modules: ['workout'],
    xp: 40,
    points: 10,
    companionXp: 15,
    requirements: [
      { key: 'workouts', label: 'Complete 3 workouts', activityTypes: ['workout_completed'], target: 3, mode: 'count' },
      { key: 'days', label: 'Work out on 2 different days', activityTypes: ['workout_completed'], target: 2, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_selfcare_week',
    title: 'Gentle Care',
    description: 'Make room for rest and self-care.',
    icon: 'heart',
    tone: 'rose',
    modules: ['selfcare'],
    xp: 35,
    points: 8,
    companionXp: 12,
    requirements: [
      { key: 'selfcare', label: 'Complete 5 self-care activities', activityTypes: ['selfcare_completed'], target: 5, mode: 'count' },
      { key: 'days', label: 'Practice self-care on 3 different days', activityTypes: ['selfcare_completed'], target: 3, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_meal_week',
    title: 'Nourish Week',
    description: 'Keep a gentle note of your meals.',
    icon: 'salad',
    tone: 'mint',
    modules: ['food'],
    xp: 30,
    points: 6,
    companionXp: 10,
    requirements: [
      { key: 'meals', label: 'Log 8 meals', activityTypes: ['meal_logged'], target: 8, mode: 'count' },
      { key: 'days', label: 'Log meals on 4 different days', activityTypes: ['meal_logged'], target: 4, mode: 'distinct_days' }
    ]
  },

  // Growth
  {
    id: 'quest_growth_week',
    title: 'Growing Forward',
    description: 'Move your goals and reviews forward.',
    icon: 'flag',
    tone: 'lavender',
    modules: ['goals'],
    xp: 40,
    points: 10,
    companionXp: 14,
    requirements: [
      { key: 'milestones', label: 'Complete 2 goal milestones or a review', activityTypes: ['goal_milestone_completed', 'goal_review_completed'], target: 2, mode: 'count' },
      { key: 'days', label: 'Touch your goals on 2 different days', activityTypes: ['goal_milestone_completed', 'goal_review_completed', 'goal_completed'], target: 2, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_reading_week',
    title: 'Reading Week',
    description: 'Spend a few quiet moments reading.',
    icon: 'book-open',
    tone: 'butter',
    modules: ['reading'],
    xp: 30,
    points: 6,
    companionXp: 10,
    requirements: [
      { key: 'logs', label: 'Log reading progress 3 times', activityTypes: ['reading_logged'], target: 3, mode: 'count' },
      { key: 'days', label: 'Read on 2 different days', activityTypes: ['reading_logged'], target: 2, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_reading_finish',
    title: 'Finish a Story',
    description: 'Cozy up and finish a book this week.',
    icon: 'book-open-check',
    tone: 'butter',
    modules: ['reading'],
    xp: 40,
    points: 10,
    companionXp: 14,
    requirements: [
      { key: 'finish', label: 'Finish 1 book', activityTypes: ['book_completed'], target: 1, mode: 'count' },
      { key: 'logs', label: 'Log reading progress 2 times', activityTypes: ['reading_logged'], target: 2, mode: 'count' }
    ]
  },
  {
    id: 'quest_focus_week',
    title: 'Focus Flow',
    description: 'Protect a few pockets of focused time.',
    icon: 'timer',
    tone: 'sky',
    modules: ['focus'],
    xp: 30,
    points: 6,
    companionXp: 10,
    requirements: [
      { key: 'sessions', label: 'Complete 4 focus sessions', activityTypes: ['focus_session_completed'], target: 4, mode: 'count' },
      { key: 'days', label: 'Focus on 3 different days', activityTypes: ['focus_session_completed'], target: 3, mode: 'distinct_days' }
    ]
  },
  {
    id: 'quest_vision_week',
    title: 'Dream Builder',
    description: 'Add a few sparks to your vision boards.',
    icon: 'star',
    tone: 'rose',
    modules: ['vision'],
    xp: 25,
    points: 5,
    companionXp: 8,
    requirements: [
      { key: 'items', label: 'Add 3 vision board items', activityTypes: ['vision_board_item_added'], target: 3, mode: 'count' },
      { key: 'days', label: 'Add items on 2 different days', activityTypes: ['vision_board_item_added'], target: 2, mode: 'distinct_days' }
    ]
  }
]

export function getQuestTemplate(id) {
  return QUEST_TEMPLATES.find(template => template.id === id) || null
}

export function eligibleQuestTemplates(enabledModules = []) {
  return filterEligibleTemplates(QUEST_TEMPLATES, enabledModules)
}

export function questRotationForWeek(weekStartISO, enabledModules = []) {
  return buildSeededRotation(eligibleQuestTemplates(enabledModules), {
    seedKey: `quest:${weekStartISO}`,
    difficulties: ['normal']
  })
}

export function selectWeeklyQuests({ weekStart, enabledModules = [], count = 3, excludeTemplateIds = [] } = {}) {
  const rotation = questRotationForWeek(weekStart, enabledModules)
  const excluded = new Set(excludeTemplateIds || [])
  const limit = Math.max(0, Math.min(6, Math.round(Number(count) || 0)))
  return rotation.filter(template => !excluded.has(template.id)).slice(0, limit)
}

export function templateToQuestRow(template, weekStart, weekEnd, nowISO) {
  return {
    week_start: weekStart,
    week_end: weekEnd,
    template_id: template.id,
    title: template.title,
    description: template.description,
    icon: template.icon,
    tone: template.tone,
    xp_reward: template.xp,
    points_reward: template.points,
    companion_xp_reward: template.companionXp,
    bonus_item_code: template.bonusItemCode || null,
    progress_percent: 0,
    status: 'active',
    completed_at: null,
    created_at: nowISO,
    updated_at: nowISO
  }
}

export function requirementActivityTypes(requirement = {}) {
  if (Array.isArray(requirement.activityTypes)) return requirement.activityTypes
  if (Array.isArray(requirement.activity_types)) return requirement.activity_types
  try {
    const parsed = JSON.parse(requirement.activity_types || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// Computes a requirement's progress from activities in the period. `mode` is
// 'count' (matching activity rows) or 'distinct_days' (unique local dates).
export function requirementProgress(requirement = {}, activities = []) {
  const types = new Set(requirementActivityTypes(requirement))
  const matching = (activities || []).filter(activity => types.has(activity.activity_type))
  const mode = requirement.mode === 'distinct_days' ? 'distinct_days' : 'count'
  const target = Math.max(1, Number(requirement.target) || 1)
  let value = matching.length
  if (mode === 'distinct_days') {
    value = new Set(matching.map(activity => activity.local_date).filter(Boolean)).size
  }
  return {
    progress: Math.min(target, value),
    rawProgress: value,
    target,
    mode,
    met: value >= target,
    percent: Math.min(100, Math.round((value / target) * 100))
  }
}

export function questProgressSummary(quest, requirements = [], activities = []) {
  let metCount = 0
  const items = (requirements || []).map((requirement, index) => {
    const result = requirementProgress(requirement, activities)
    if (result.met) metCount += 1
    return {
      key: requirement.requirement_key || requirement.key || `req_${index}`,
      label: requirement.label,
      target: result.target,
      mode: result.mode,
      progress: result.progress,
      rawProgress: result.rawProgress,
      met: result.met,
      percent: result.percent
    }
  })
  const total = items.length || 1
  const complete = items.length > 0 && metCount === items.length
  const percent = items.length
    ? Math.round(items.reduce((sum, item) => sum + item.percent, 0) / total)
    : 0
  return { items, metCount, total: items.length, complete, percent }
}
