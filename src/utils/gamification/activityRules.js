// Central catalog of qualifying activities. Every service routes real,
// completed records through these rules; the ledger uses the amounts here.
// `trackerOnly` entries only feed challenges/quests and never grant rewards.

export const ACTIVITY_RULES = {
  task_completed: {
    label: 'Task completed',
    category: 'productivity',
    xp: 10,
    points: 1,
    companionXp: 5,
    trigger: 'task_completed'
  },
  priority_task_completed: {
    label: 'Priority task completed',
    category: 'productivity',
    xp: 0,
    points: 0,
    companionXp: 0,
    trackerOnly: true
  },
  overdue_task_completed: {
    label: 'Overdue task completed',
    category: 'productivity',
    xp: 0,
    points: 0,
    companionXp: 0,
    trackerOnly: true
  },
  habit_completed: {
    label: 'Habit completed',
    category: 'habits',
    xp: 8,
    points: 1,
    companionXp: 4,
    trigger: 'habit_completed'
  },
  journal_entry_saved: {
    label: 'Journal entry written',
    category: 'journal',
    xp: 5,
    points: 1,
    companionXp: 4,
    trigger: 'journal_saved'
  },
  mood_logged: {
    label: 'Mood logged',
    category: 'journal',
    xp: 2,
    points: 0,
    companionXp: 2,
    trigger: 'journal_saved'
  },
  gratitude_entry_saved: {
    label: 'Gratitude entry written',
    category: 'journal',
    xp: 3,
    points: 1,
    companionXp: 3,
    trigger: 'journal_saved'
  },
  workout_completed: {
    label: 'Workout completed',
    category: 'wellness',
    xp: 10,
    points: 2,
    companionXp: 5,
    trigger: 'wellness_completed'
  },
  selfcare_completed: {
    label: 'Self-care activity completed',
    category: 'wellness',
    xp: 5,
    points: 1,
    companionXp: 3,
    trigger: 'wellness_completed'
  },
  meal_logged: {
    label: 'Meal logged',
    category: 'wellness',
    xp: 2,
    points: 0,
    companionXp: 1,
    trigger: 'wellness_completed'
  },
  water_goal_reached: {
    label: 'Water goal reached',
    category: 'wellness',
    xp: 10,
    points: 1,
    companionXp: 3,
    trigger: 'wellness_completed'
  },
  meditation_logged: {
    label: 'Meditation logged',
    category: 'wellness',
    xp: 10,
    points: 0,
    companionXp: 3,
    trigger: 'wellness_completed'
  },
  breathing_logged: {
    label: 'Breathing session completed',
    category: 'wellness',
    xp: 5,
    points: 0,
    companionXp: 2,
    trigger: 'wellness_completed'
  },
  steps_goal_reached: {
    label: 'Steps goal reached',
    category: 'wellness',
    xp: 10,
    points: 0,
    companionXp: 3,
    trigger: 'wellness_completed'
  },
  finance_transaction_created: {
    label: 'Transaction recorded',
    category: 'finance',
    xp: 2,
    points: 0,
    companionXp: 1,
    trigger: 'task_completed'
  },
  goal_milestone_completed: {
    label: 'Goal milestone completed',
    category: 'growth',
    xp: 10,
    points: 2,
    companionXp: 5,
    trigger: 'goal_milestone'
  },
  goal_completed: {
    label: 'Goal completed',
    category: 'growth',
    xp: 50,
    points: 5,
    companionXp: 10,
    trigger: 'goal_milestone'
  },
  roadmap_step_completed: {
    label: 'Roadmap action step completed',
    category: 'growth',
    xp: 5,
    points: 1,
    companionXp: 3,
    trigger: 'goal_milestone'
  },
  goal_review_completed: {
    label: 'Goal review completed',
    category: 'growth',
    xp: 5,
    points: 1,
    companionXp: 3,
    trigger: 'goal_milestone'
  },
  life_area_assessed: {
    label: 'Life area reviewed',
    category: 'growth',
    xp: 5,
    points: 0,
    companionXp: 3,
    trigger: 'goal_milestone'
  },
  reading_logged: {
    label: 'Reading progress logged',
    category: 'growth',
    xp: 5,
    points: 0,
    companionXp: 2,
    trigger: 'task_completed'
  },
  book_completed: {
    label: 'Book finished',
    category: 'growth',
    xp: 25,
    points: 2,
    companionXp: 6,
    trigger: 'goal_milestone'
  },
  focus_session_completed: {
    label: 'Focus session completed',
    category: 'productivity',
    xp: 5,
    points: 1,
    companionXp: 3,
    trigger: 'task_completed'
  },
  vision_board_item_added: {
    label: 'Vision board item added',
    category: 'growth',
    xp: 2,
    points: 0,
    companionXp: 2,
    trigger: 'goal_milestone'
  }
}

export const ACTIVITY_TYPES = Object.keys(ACTIVITY_RULES)

export function getActivityRule(activityType) {
  return ACTIVITY_RULES[activityType] || null
}

export function isValidActivityType(activityType) {
  return Boolean(ACTIVITY_RULES[activityType])
}

export function isTrackerOnly(activityType) {
  return Boolean(ACTIVITY_RULES[activityType]?.trackerOnly)
}

export function rewardFor(activityType) {
  const rule = ACTIVITY_RULES[activityType]
  if (!rule) return { xp: 0, points: 0, companionXp: 0 }
  return { xp: rule.xp || 0, points: rule.points || 0, companionXp: rule.companionXp || 0 }
}
