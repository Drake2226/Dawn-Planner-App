// Command Center: real commands, suggestions from live data, and command history.
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import {
  addCommandHistory,
  clearCommandHistory,
  listCommandHistory,
  listFrequentCommands as listFrequentCommandsFromRepository
} from 'src/database/repositories/commandHistoryRepository'
import { getDayTasks } from 'src/services/TaskService'
import { getUpcomingEvents } from 'src/services/EventService'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { getFocusStatistics, loadFocusConfig, startSession, getSessionHistory } from 'src/services/FocusService'
import { getCaptureCount } from 'src/services/QuickCaptureService'
import { formatDisplayDate, formatTime, todayISO } from 'src/utils/dates'

export const COMMAND_PREFS_KEY = 'commandCenter.prefs.v1'
const DEFAULT_PREFS = { showSuggestions: true, showRecent: true, saveHistory: true }

export const COMMAND_CATEGORIES = ['Navigation', 'Actions', 'Dashboard', 'Productivity']

function nav(id, title, subtitle, icon, path, keywords = []) {
  return {
    id, title, subtitle, icon, category: 'Navigation', keywords: [title, subtitle, path, ...keywords].join(' ').toLowerCase(),
    run: async ({ router }) => { await router.push(path) }
  }
}

function action(id, title, subtitle, icon, captureType, keywords = []) {
  return {
    id, title, subtitle, icon, category: 'Actions', keywords: [title, subtitle, captureType, ...keywords].join(' ').toLowerCase(),
    run: async ({ ui }) => { ui.quickAdd(captureType) }
  }
}

export const COMMANDS = [
  nav('open_dashboard', 'Open Dashboard', 'Go to your customizable dashboard', 'dashboard', '/', ['home', 'overview']),
  nav('open_calendar', 'Open Calendar', 'Events, schedule and conflicts', 'calendar', '/calendar', ['events', 'schedule']),
  nav('open_tasks', 'Open Tasks', 'Planner and task list', 'tasks', '/planner', ['planner', 'todo']),
  nav('open_finance', 'Open Finance', 'Transactions, budgets and savings', 'finance', '/finance', ['money', 'budget']),
  nav('open_shopping', 'Open AI Shopping Intelligence', 'Grocery stores, price comparison and shopping budget planner', 'shopping', '/finance/shopping', ['shopping', 'groceries', 'grocery', 'stores', 'price comparison']),
  nav('open_journal', 'Open Journal', 'Journal hub and entries', 'journal', '/journal', ['diary', 'gratitude']),
  nav('open_wellness', 'Open Wellness', 'Habits, water, sleep and workouts', 'wellness', '/wellness', ['health', 'habits']),
  nav('open_goals', 'Open Goals', 'Goals, milestones and vision', 'goals', '/goals', ['vision', 'milestones']),
  nav('open_habits', 'Open Habits', 'Daily habit tracking', 'habits', '/habits', ['routine']),
  nav('open_inbox', 'Open Capture Inbox', 'Process unorganized captures', 'inbox', '/inbox', ['capture', 'notes']),
  nav('open_export', 'Open Data Export', 'Export your data as CSV, JSON, PDF, ICS or XLSX', 'export', '/export', ['csv', 'pdf', 'backup data']),
  nav('open_backup', 'Open Encrypted Backup', 'Back up and restore your planner', 'backup', '/backup', ['restore', 'security']),
  nav('open_achievements', 'Open Progress', 'XP, levels and achievements', 'achievements', '/achievements', ['gamification', 'level']),
  nav('open_productivity', 'Open Productivity Center', 'Focus, kanban, matrix and time blocks', 'productivity', '/productivity', ['pomodoro', 'focus']),
  nav('open_reminders', 'Open Reminders', 'Scheduled notifications', 'reminders', '/reminders', ['notifications']),
  nav('open_settings', 'Open Settings', 'Preferences and app options', 'settings', '/settings', ['preferences', 'theme']),
  nav('open_more', 'Open More', 'All modules and tools', 'more', '/more', ['modules', 'menu']),
  nav('open_ai', 'Open Dawn AI', 'Ask questions, run safe commands and open AI features', 'ai', '/ai', ['ai', 'assistant', 'natural language', 'dawn ai']),
  nav('open_ai_daily', 'Open Daily Planning Assistant', 'Prioritize today around real commitments', 'daily', '/ai/daily', ['ai', 'daily plan', 'priorities']),
  nav('open_ai_budget', 'Open Budget Intelligence', 'Spending patterns, anomalies and forecasts', 'finance', '/ai/budget', ['ai', 'budget', 'anomalies', 'forecast']),
  nav('open_ai_habits', 'Open Habit Intelligence', 'Habit consistency patterns and goal links', 'habits', '/ai/habits', ['ai', 'habit patterns', 'consistency']),
  nav('open_ai_journal', 'Open Journal Intelligence', 'Consent-first journal reflections', 'journal', '/ai/journal', ['ai', 'journal analysis', 'reflection']),
  nav('open_ai_weekly', 'Open Weekly Life Review', 'Compare this week with last week', 'weekly', '/ai/weekly', ['ai', 'weekly review', 'life review']),
  nav('open_ai_settings', 'Open Dawn AI Settings', 'Providers, sharing, consent and AI data', 'settings', '/ai/settings', ['ai', 'privacy', 'consent', 'gateway']),

  action('create_task', 'Create Task', 'Open Quick Capture for a task', 'task-add', 'task', ['add task', 'new task']),
  action('create_note', 'Create Note', 'Save a note to your capture inbox', 'note-add', 'note', ['new note', 'quick note']),
  action('add_reminder', 'Add Reminder', 'Schedule a local reminder', 'reminder-add', 'reminder', ['remind me', 'notification']),
  action('create_journal', 'Create Journal Entry', 'Write a journal entry quickly', 'journal-add', 'journal', ['write', 'diary']),
  action('add_expense', 'Add Expense', 'Record a quick expense', 'expense-add', 'expense', ['spend', 'transaction']),
  action('open_quick_capture', 'Open Quick Capture', 'Capture tasks, notes, ideas and more', 'quick-capture', 'task', ['capture', 'inbox']),
  {
    id: 'start_pomodoro', title: 'Start Pomodoro', subtitle: 'Start the existing focus timer', icon: 'pomodoro',
    category: 'Actions', keywords: 'start pomodoro focus timer session productivity',
    run: async ({ router, ui }) => {
      const sessions = await getSessionHistory(5, 0)
      const active = sessions.find(session => ['running', 'paused'].includes(session.status))
      if (active) {
        ui.notify('A focus session is already active.', 'info')
      } else {
        const cfg = await loadFocusConfig()
        await startSession({ config: cfg })
        ui.notify('Focus session started')
      }
      await router.push('/productivity')
    }
  },
  {
    id: 'customize_dashboard', title: 'Customize Dashboard', subtitle: 'Add, remove and arrange widgets', icon: 'dashboard-edit',
    category: 'Dashboard', keywords: 'dashboard customize widgets edit layout',
    run: async ({ router, dashboard }) => {
      dashboard.requestEditor = true
      if (router.currentRoute.value.path !== '/') await router.push('/')
    }
  },
  {
    id: 'switch_dashboard_preset', title: 'Switch Dashboard Preset', subtitle: 'Choose a dashboard preset', icon: 'dashboard-preset',
    category: 'Dashboard', keywords: 'dashboard preset layout daily finance wellness',
    run: async ({ router, dashboard }) => {
      dashboard.requestEditor = true
      if (router.currentRoute.value.path !== '/') await router.push('/')
    }
  },
  {
    id: 'restore_default_dashboard', title: 'Restore Default Dashboard', subtitle: 'Return to the All-in-One preset', icon: 'dashboard-reset',
    category: 'Dashboard', keywords: 'dashboard reset default restore',
    run: async ({ dashboard }) => { await dashboard.resetDefault() }
  },
  nav('view_today_tasks', "View Today's Tasks", 'Open your task list', 'tasks', '/planner', ['today tasks']),
  nav('view_upcoming_events', 'View Upcoming Events', 'Open the calendar', 'calendar', '/calendar', ['upcoming events']),
  nav('view_active_goals', 'View Active Goals', 'Open goals and milestones', 'goals', '/goals', ['active goals']),
  nav('view_weekly_progress', 'View Weekly Progress', 'Open the weekly planner', 'weekly', '/weekly', ['weekly progress', 'review'])
].map(command => ({ ...command, category: command.category || 'Productivity' }))

export const COMMAND_MAP = Object.fromEntries(COMMANDS.map(command => [command.id, command]))

export function matchCommands(term) {
  const query = String(term || '').trim().toLowerCase()
  if (!query) return COMMANDS.slice()
  const words = query.split(/\s+/).filter(Boolean)
  return COMMANDS
    .filter(command => words.every(word => command.keywords.includes(word) || command.title.toLowerCase().includes(word) || command.subtitle.toLowerCase().includes(word)))
    .sort((a, b) => {
      const aStarts = a.title.toLowerCase().startsWith(query) ? 1 : 0
      const bStarts = b.title.toLowerCase().startsWith(query) ? 1 : 0
      return bStarts - aStarts
    })
}

export async function executeCommand(command, context) {
  if (!command || typeof command.run !== 'function') throw new Error('Command is not available.')
  return command.run(context)
}

// ---------- Preferences & history ----------

export async function getCommandPrefs() {
  const stored = await getSetting(COMMAND_PREFS_KEY, null)
  return { ...DEFAULT_PREFS, ...(stored && typeof stored === 'object' ? stored : {}) }
}

export async function saveCommandPrefs(patch = {}) {
  const next = { ...(await getCommandPrefs()), ...patch }
  const clean = {
    showSuggestions: Boolean(next.showSuggestions),
    showRecent: Boolean(next.showRecent),
    saveHistory: Boolean(next.saveHistory)
  }
  await setSetting(COMMAND_PREFS_KEY, clean)
  return clean
}

export async function recordCommandExecution(command, prefs = null) {
  const resolved = prefs || await getCommandPrefs()
  if (!resolved.saveHistory) return
  await addCommandHistory({
    command_id: command.id,
    label: command.title,
    kind: 'command',
    payload: { category: command.category || '' }
  })
}

export async function recordRecordOpen(result, prefs = null) {
  const resolved = prefs || await getCommandPrefs()
  if (!resolved.saveHistory) return
  await addCommandHistory({
    command_id: `record:${result.module}:${result.id}`,
    label: result.title,
    kind: 'record',
    payload: { path: result.route, query: result.query || null, module: result.module }
  })
}

export async function listRecentCommands(limit = 8) {
  return listCommandHistory(limit)
}

export async function listFrequentCommands(limit = 4) {
  return listFrequentCommandsFromRepository(limit)
}

export async function clearRecentCommands() {
  await clearCommandHistory()
}

// ---------- Intelligent suggestions ----------

function eventWhen(event) {
  const start = String(event.start_at || '')
  const date = start.slice(0, 10)
  const time = start.length > 11 ? formatTime(start.slice(11, 16), '12h') : ''
  const dateLabel = date ? (() => { try { return formatDisplayDate(date, 'DD/MM/YYYY') } catch { return date } })() : ''
  return [dateLabel, time].filter(Boolean).join(' · ')
}

export async function getCommandSuggestions() {
  const today = todayISO()
  const [tasksRes, eventsRes, goalsRes, focusRes, inboxRes] = await Promise.allSettled([
    getDayTasks(today),
    getUpcomingEvents(7),
    getGoalsWithMilestones(),
    getFocusStatistics(7),
    getCaptureCount('inbox')
  ])
  const suggestions = []

  if (tasksRes.status === 'fulfilled') {
    const pending = (tasksRes.value || []).filter(task => task.status !== 'completed')
    if (pending.length) {
      suggestions.push({
        id: 'tasks_today',
        icon: 'tasks',
        text: `You have ${pending.length} ${pending.length === 1 ? 'task' : 'tasks'} due today.`,
        hint: 'Open today\'s tasks',
        action: { type: 'command', id: 'view_today_tasks' }
      })
    }
  }

  if (eventsRes.status === 'fulfilled') {
    const next = (eventsRes.value || [])[0]
    if (next) {
      suggestions.push({
        id: 'next_event',
        icon: 'calendar',
        text: `Next: ${next.title || 'Calendar event'}`,
        hint: eventWhen(next) || 'Open your next calendar event',
        action: { type: 'record', result: { id: `events:${next.id}`, module: 'events', title: next.title || 'Calendar event', route: '/calendar', query: { event: next.id, date: String(next.start_at || today).slice(0, 10) } } }
      })
    }
  }

  if (goalsRes.status === 'fulfilled') {
    const active = (goalsRes.value || []).find(goal => String(goal.status || 'active') === 'active')
    if (active) {
      suggestions.push({
        id: 'active_goal',
        icon: 'goals',
        text: `Continue your goal: ${active.title}`,
        hint: `${Math.round(Number(active.progress) || 0)}% complete`,
        action: { type: 'record', result: { id: `goals:${active.id}`, module: 'goals', title: active.title, route: '/goals', query: { goal: active.id } } }
      })
    }
  }

  if (focusRes.status === 'fulfilled') {
    const todaySeconds = Number(focusRes.value?.todaySeconds) || 0
    if (todaySeconds === 0) {
      suggestions.push({
        id: 'start_focus',
        icon: 'pomodoro',
        text: 'Start a focus session.',
        hint: 'Use the existing Pomodoro timer',
        action: { type: 'command', id: 'start_pomodoro' }
      })
    }
  }

  if (inboxRes.status === 'fulfilled' && Number(inboxRes.value) > 0) {
    suggestions.push({
      id: 'inbox_pending',
      icon: 'inbox',
      text: `${inboxRes.value} ${Number(inboxRes.value) === 1 ? 'capture is' : 'captures are'} waiting in your inbox.`,
      hint: 'Process captures',
      action: { type: 'route', path: '/inbox' }
    })
  }

  return suggestions.slice(0, 5)
}

export async function runSuggestion(suggestion, context, prefs = null) {
  if (!suggestion?.action) return
  if (suggestion.action.type === 'command') {
    const command = COMMAND_MAP[suggestion.action.id]
    if (!command) return
    await recordCommandExecution({ ...command, id: `suggestion:${command.id}` }, prefs)
    return executeCommand(command, context)
  }
  if (suggestion.action.type === 'record' && suggestion.action.result) {
    await recordRecordOpen(suggestion.action.result, prefs)
    const { router } = context
    const { route, query } = suggestion.action.result
    await router.push(query ? { path: route, query } : route)
    return
  }
  if (suggestion.action.type === 'route') {
    await context.router.push(suggestion.action.path)
  }
}

// Reopens a recent entry: commands run again, record links navigate again.
export async function runRecentEntry(entry, context) {
  if (!entry) return
  if (entry.kind === 'record' && entry.payload?.path) {
    const { router } = context
    await router.push(entry.payload.query ? { path: entry.payload.path, query: entry.payload.query } : entry.payload.path)
    return
  }
  const command = COMMAND_MAP[entry.command_id]
  if (!command) throw new Error('This command is no longer available.')
  await executeCommand(command, context)
}
