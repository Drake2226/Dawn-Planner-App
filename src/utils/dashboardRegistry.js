// Dashboard widget registry, presets and layout normalization.
// Every widget type maps to real Dawn Planner data in DashboardWidgetData.js.

export const WIDGET_CATEGORIES = [
  { id: 'productivity', label: 'Productivity' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'finance', label: 'Finance' },
  { id: 'journal', label: 'Journaling' },
  { id: 'wellness', label: 'Wellness' },
  { id: 'growth', label: 'Personal Growth' },
  { id: 'gamification', label: 'Gamification' }
]

const limitSetting = (def = 5, max = 20) => ({
  key: 'limit', label: 'Items to show', type: 'number', min: 1, max, default: def
})
const compactSetting = () => ({ key: 'compact', label: 'Compact view', type: 'toggle', default: false })
const daysSetting = (def = 7, max = 90) => ({
  key: 'days', label: 'Date range (days)', type: 'number', min: 1, max, default: def
})
const chartSetting = () => ({
  key: 'chartType', label: 'Chart type', type: 'select', default: 'bars',
  options: [{ value: 'bars', label: 'Bars' }, { value: 'list', label: 'List' }]
})
const accountSetting = () => ({ key: 'accountId', label: 'Account', type: 'account', default: 'all' })
const categorySetting = () => ({ key: 'category', label: 'Category (blank = all)', type: 'text', default: '' })
const notifySetting = () => ({ key: 'notify', label: 'Widget notifications', type: 'toggle', default: false })

function def(type, title, category, icon, description, defaultSize = 'small', settings = []) {
  return { type, title, category, icon, description, defaultSize, settings, supportedSizes: ['small', 'wide'] }
}

export const WIDGET_DEFINITIONS = [
  // Productivity
  def('today_tasks', "Today's Tasks", 'productivity', 'list-checks', 'Tasks due today with quick open.', 'wide', [limitSetting(6), compactSetting(), notifySetting()]),
  def('upcoming_tasks', 'Upcoming Tasks', 'productivity', 'flag', 'Tasks due after today.', 'small', [limitSetting(5), compactSetting()]),
  def('completed_tasks', 'Completed Tasks', 'productivity', 'check-circle-2', 'Recently completed tasks.', 'small', [limitSetting(5), compactSetting()]),
  def('productivity_overview', 'Productivity Overview', 'productivity', 'trending-up', 'Task counts by status.', 'small', [compactSetting()]),
  def('pomodoro_timer', 'Pomodoro Timer', 'productivity', 'timer', 'Start, pause and complete a real focus session.', 'small', [
    { key: 'focusMinutes', label: 'Focus minutes', type: 'number', min: 1, max: 120, default: 25 },
    notifySetting()
  ]),
  def('focus_stats', 'Focus Time Statistics', 'productivity', 'timer', 'Focus time today and this week.', 'small', [daysSetting(7), compactSetting()]),
  def('weekly_productivity', 'Weekly Productivity Chart', 'productivity', 'trending-up', 'Completed tasks for each day.', 'wide', [daysSetting(7), chartSetting()]),
  def('kanban_overview', 'Kanban Overview', 'productivity', 'folder', 'Task counts in each board column.', 'small', [compactSetting()]),

  // Calendar
  def('today_schedule', "Today's Schedule", 'calendar', 'sun', 'Events scheduled for today.', 'wide', [limitSetting(6), compactSetting()]),
  def('upcoming_events', 'Upcoming Events', 'calendar', 'book-open', 'Events in the next days.', 'small', [daysSetting(7), limitSetting(5), compactSetting()]),
  def('calendar_overview', 'Calendar Overview', 'calendar', 'book', 'Events this week by day.', 'small', [compactSetting()]),
  def('upcoming_reminders', 'Upcoming Reminders', 'calendar', 'shield', 'Scheduled reminder records.', 'small', [limitSetting(5), daysSetting(14)]),
  def('scheduling_conflicts', 'Scheduling Conflicts', 'calendar', 'shield', 'Open scheduling conflicts.', 'small', [limitSetting(5), compactSetting()]),

  // Finance
  def('total_balance', 'Total Balance', 'finance', 'wallet', 'Account balances in reporting currency.', 'small', [accountSetting(), compactSetting()]),
  def('monthly_budget', 'Monthly Budget', 'finance', 'piggy-bank', 'Budget progress for this month.', 'small', [limitSetting(5), compactSetting()]),
  def('spending_overview', 'Spending Overview', 'finance', 'receipt', 'Expense breakdown by category.', 'wide', [daysSetting(30), chartSetting(), accountSetting(), categorySetting()]),
  def('recent_transactions', 'Recent Transactions', 'finance', 'receipt', 'Latest income and expenses.', 'small', [limitSetting(5), accountSetting(), categorySetting(), compactSetting()]),
  def('upcoming_bills', 'Upcoming Bills', 'finance', 'flag', 'Recurring bills due soon.', 'small', [limitSetting(5), compactSetting()]),
  def('savings_progress', 'Savings Progress', 'finance', 'piggy-bank', 'Savings goal progress.', 'small', [limitSetting(4), compactSetting()]),
  def('debt_overview', 'Debt Overview', 'finance', 'receipt', 'Active debt balances and minimums.', 'small', [compactSetting()]),
  def('financial_goals', 'Financial Goals', 'finance', 'target', 'Financial goals and contributions.', 'small', [limitSetting(4), compactSetting()]),

  // Journaling
  def('daily_journal', 'Daily Journal Entry', 'journal', 'notebook-pen', 'Today\'s journal status and quick write.', 'small', [compactSetting()]),
  def('recent_journal', 'Recent Journal Entries', 'journal', 'book-open', 'Latest journal entries.', 'wide', [limitSetting(4), compactSetting()]),
  def('current_mood', 'Current Mood', 'journal', 'smile', 'Mood logged today.', 'small', [compactSetting()]),
  def('mood_overview', 'Mood Overview', 'journal', 'smile', 'Mood history for recent days.', 'small', [daysSetting(14), chartSetting()]),
  def('gratitude_reminder', 'Gratitude Reminder', 'journal', 'sparkles', 'Gratitude streak and reminder time.', 'small', [compactSetting()]),

  // Wellness
  def('wellness_summary', 'Daily Wellness Summary', 'wellness', 'heart-pulse', 'Today\'s wellness activity.', 'wide', [compactSetting()]),
  def('habit_progress', 'Habit Progress', 'wellness', 'flame', 'Habits completed today.', 'small', [limitSetting(6), compactSetting()]),
  def('water_intake', 'Water Intake', 'wellness', 'droplets', 'Water cups logged today.', 'small', [compactSetting()]),
  def('sleep_overview', 'Sleep Overview', 'wellness', 'bed', 'Last night\'s sleep.', 'small', [compactSetting()]),
  def('exercise_progress', 'Exercise Progress', 'wellness', 'dumbbell', 'Workouts this week.', 'small', [compactSetting()]),
  def('wellness_goals', 'Wellness Goals', 'wellness', 'target', 'Daily wellness targets.', 'small', [compactSetting()]),

  // Personal growth
  def('active_goals', 'Active Goals', 'growth', 'target', 'Goals in progress.', 'small', [limitSetting(5), compactSetting()]),
  def('goal_progress', 'Goal Progress', 'growth', 'sprout', 'Progress of active goals.', 'wide', [limitSetting(5), compactSetting()]),
  def('vision_board_preview', 'Vision Board Preview', 'growth', 'sparkles', 'Featured vision board items.', 'small', [limitSetting(4), compactSetting()]),
  def('life_areas_overview', 'Life Areas Overview', 'growth', 'palette', 'Latest life area ratings.', 'small', [limitSetting(6), compactSetting()]),
  def('weekly_goal_review', 'Weekly Goal Review', 'growth', 'notebook-pen', 'Review schedule and last review.', 'small', [compactSetting()]),

  // Gamification
  def('current_xp', 'Current XP', 'gamification', 'star', 'Experience points earned.', 'small', [compactSetting()]),
  def('current_level', 'Current Level', 'gamification', 'medal', 'Level and progress to the next level.', 'small', [compactSetting()]),
  def('achievement_progress', 'Achievement Progress', 'gamification', 'award', 'Unlocked achievements.', 'small', [limitSetting(5), compactSetting()]),
  def('daily_challenges', 'Daily Challenges', 'gamification', 'flame', 'Today\'s challenges.', 'small', [compactSetting()]),
  def('weekly_quests', 'Weekly Quests', 'gamification', 'flag', 'Quests for this week.', 'wide', [compactSetting()]),
  def('streak_counter', 'Streak Counter', 'gamification', 'flame', 'Streaks and protection shields.', 'small', [compactSetting()]),
  def('companion_status', 'Virtual Companion Status', 'gamification', 'heart', 'Companion mood and level.', 'small', [compactSetting()])
]

export const WIDGET_MAP = Object.fromEntries(WIDGET_DEFINITIONS.map(item => [item.type, item]))

export const DASHBOARD_PRESETS = [
  {
    id: 'daily', name: 'Daily Planner', description: 'Your day at a glance.',
    widgets: [
      { type: 'today_tasks', size: 'wide' },
      { type: 'today_schedule', size: 'wide' },
      { type: 'habit_progress' },
      { type: 'daily_journal' },
      { type: 'current_mood' },
      { type: 'water_intake' },
      { type: 'upcoming_events' },
      { type: 'streak_counter' }
    ]
  },
  {
    id: 'productivity', name: 'Productivity Focus', description: 'Tasks, focus and progress.',
    widgets: [
      { type: 'today_tasks', size: 'wide' },
      { type: 'productivity_overview' },
      { type: 'pomodoro_timer' },
      { type: 'focus_stats' },
      { type: 'weekly_productivity', size: 'wide' },
      { type: 'upcoming_tasks' },
      { type: 'completed_tasks' },
      { type: 'kanban_overview' }
    ]
  },
  {
    id: 'finance', name: 'Finance Overview', description: 'Balances, budgets and bills.',
    widgets: [
      { type: 'total_balance' },
      { type: 'monthly_budget' },
      { type: 'spending_overview', size: 'wide' },
      { type: 'recent_transactions' },
      { type: 'upcoming_bills' },
      { type: 'savings_progress' },
      { type: 'debt_overview' },
      { type: 'financial_goals' }
    ]
  },
  {
    id: 'wellness', name: 'Wellness Tracker', description: 'Habits, water, sleep and exercise.',
    widgets: [
      { type: 'wellness_summary', size: 'wide' },
      { type: 'habit_progress' },
      { type: 'water_intake' },
      { type: 'sleep_overview' },
      { type: 'exercise_progress' },
      { type: 'wellness_goals' },
      { type: 'current_mood' }
    ]
  },
  {
    id: 'growth', name: 'Personal Growth', description: 'Goals, vision and reviews.',
    widgets: [
      { type: 'active_goals' },
      { type: 'goal_progress', size: 'wide' },
      { type: 'vision_board_preview' },
      { type: 'life_areas_overview' },
      { type: 'weekly_goal_review' },
      { type: 'gratitude_reminder' }
    ]
  },
  {
    id: 'all', name: 'All-in-One Overview', description: 'A balanced view of every module.',
    widgets: [
      { type: 'today_tasks', size: 'wide' },
      { type: 'today_schedule', size: 'wide' },
      { type: 'monthly_budget' },
      { type: 'habit_progress' },
      { type: 'active_goals' },
      { type: 'current_mood' },
      { type: 'upcoming_events' },
      { type: 'recent_transactions' },
      { type: 'current_xp' },
      { type: 'current_level' },
      { type: 'daily_challenges' },
      { type: 'water_intake' },
      { type: 'streak_counter' },
      { type: 'companion_status' }
    ]
  }
]

export const PRESET_MAP = Object.fromEntries(DASHBOARD_PRESETS.map(preset => [preset.id, preset]))
export const DEFAULT_PRESET_ID = 'all'

export function defaultWidgetConfig(definition) {
  const config = {}
  for (const setting of definition?.settings || []) config[setting.key] = setting.default
  return config
}

function normalizeConfig(definition, input = {}) {
  const config = defaultWidgetConfig(definition)
  for (const setting of definition?.settings || []) {
    const value = input?.[setting.key]
    if (value === undefined || value === null) continue
    if (setting.type === 'number') {
      const num = Number(value)
      if (Number.isFinite(num)) config[setting.key] = Math.min(setting.max ?? 9999, Math.max(setting.min ?? 0, num))
    } else if (setting.type === 'toggle') {
      config[setting.key] = Boolean(value)
    } else if (setting.type === 'select') {
      if ((setting.options || []).some(option => option.value === value)) config[setting.key] = value
    } else {
      config[setting.key] = String(value)
    }
  }
  return config
}

export function normalizeWidgetItem(input) {
  const raw = typeof input === 'string' ? { type: input } : input
  const definition = WIDGET_MAP[raw?.type]
  if (!definition) return null
  const size = definition.supportedSizes.includes(raw.size) ? raw.size : definition.defaultSize
  return {
    type: definition.type,
    size,
    hidden: Boolean(raw.hidden),
    config: normalizeConfig(definition, raw.config || {})
  }
}

export function normalizeDashboardLayout(input = {}) {
  const seen = new Set()
  const widgets = []
  for (const item of Array.isArray(input?.widgets) ? input.widgets : []) {
    const normalized = normalizeWidgetItem(item)
    if (!normalized || seen.has(normalized.type)) continue
    seen.add(normalized.type)
    widgets.push(normalized)
    if (widgets.length >= WIDGET_DEFINITIONS.length) break
  }
  return { widgets }
}

export function layoutFromPreset(presetId) {
  const preset = PRESET_MAP[presetId] || PRESET_MAP[DEFAULT_PRESET_ID]
  return normalizeDashboardLayout({
    widgets: preset.widgets.map(item => ({ ...item, hidden: false }))
  })
}

export function createWidget(type, overrides = {}) {
  const definition = WIDGET_MAP[type]
  if (!definition) throw new Error('Unknown widget type.')
  return normalizeWidgetItem({
    type,
    size: overrides.size || definition.defaultSize,
    hidden: false,
    config: { ...defaultWidgetConfig(definition), ...(overrides.config || {}) }
  })
}

export function widgetCounts(layout) {
  const widgets = layout?.widgets || []
  return {
    total: widgets.length,
    visible: widgets.filter(item => !item.hidden).length,
    hidden: widgets.filter(item => item.hidden).length
  }
}
