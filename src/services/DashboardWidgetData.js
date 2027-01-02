// Loads real Dawn Planner data for every dashboard widget.
// Each loader returns a small view model used by DashboardWidget.vue:
// { metrics, items, bars, progress, text, empty, pomodoro }.
import { todayISO, addDays, monthKey, startOfWeek, endOfWeek, getWeekDays, datesInRange, formatDisplayDate, formatShortWeekday, formatShortDate, formatTime, formatTimestamp, toLocalDateTimeInput } from 'src/utils/dates'
import { formatMoney, fromMajor, normalizeCurrency } from 'src/utils/money'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { getDayTasks, getTasksWithSubtasksInRange, getCompletedHistory } from 'src/services/TaskService'
import { listTasksInRange, listAllTasks } from 'src/database/repositories/taskRepository'
import { getEventsOnDate, getUpcomingEvents, getEventsForRange } from 'src/services/EventService'
import { listUpcomingNotifications } from 'src/database/repositories/notificationRepository'
import { listConflicts, conflictStats } from 'src/services/ConflictService'
import { getAccountSummary, listAccounts } from 'src/services/AccountService'
import { getMonthFinance } from 'src/services/FinanceService'
import { listTransactions, getTransactionsInRange, listSavingsGoals } from 'src/database/repositories/financeRepository'
import { getBillDashboard } from 'src/services/RecurringBillService'
import { getDebtSummary } from 'src/services/DebtService'
import { listFinancialGoals } from 'src/database/repositories/budgetRepository'
import { listJournalEntries, getJournalEntriesByDate, getMoodByDate, listMoods } from 'src/database/repositories/journalRepository'
import { listMoodOptions } from 'src/services/MoodSettingsService'
import { getGratitudeDashboard, getReminderConfig } from 'src/services/GratitudeService'
import { getWellnessDay, getWellnessGoals } from 'src/services/WellnessService'
import { getWellnessDashboard } from 'src/services/WellnessOverviewService'
import { getHabitsWithStats } from 'src/services/HabitService'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { getFeaturedBoard, getBoardDetail } from 'src/services/VisionBoardService'
import { getLifeAreasDashboard } from 'src/services/LifeAreaService'
import { getReviewDashboard } from 'src/services/GoalReviewService'
import { getProgress, listAchievements } from 'src/database/repositories/gamificationRepository'
import { isGamificationEnabled } from 'src/services/GamificationService'
import { levelInfo } from 'src/utils/gamification/progression'
import { getChallengesSnapshot } from 'src/services/ChallengeService'
import { getQuestsSnapshot } from 'src/services/QuestService'
import { getCompanionSnapshot } from 'src/services/CompanionService'
import { getProtectionOverview } from 'src/services/StreakProtectionService'
import { getFocusStatistics, getSessionHistory } from 'src/services/FocusService'
import { getBoard } from 'src/services/KanbanService'
import { getWorkoutDashboard } from 'src/services/WorkoutService'

function settingsRef() {
  try { return useSettingsStore(piniaInstance) } catch { return {} }
}

function baseCurrency() {
  return normalizeCurrency(settingsRef().currency || 'PHP')
}

function money(minor, currency = baseCurrency()) {
  return formatMoney(Number(minor) || 0, currency)
}

function majorMoney(value, currency = baseCurrency()) {
  return formatMoney(fromMajor(Number(value) || 0, currency), currency)
}

function displayDate(iso) {
  if (!iso) return ''
  try { return formatDisplayDate(String(iso).slice(0, 10), settingsRef().dateFormat || 'DD/MM/YYYY') } catch { return String(iso).slice(0, 10) }
}

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function short(text, max = 70) {
  const value = String(text || '').trim()
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

function percent(current, target) {
  const t = Number(target) || 0
  if (t <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((Number(current) / t) * 100)))
}

function fmtDuration(seconds) {
  const totalMinutes = Math.round((Number(seconds) || 0) / 60)
  if (totalMinutes < 60) return `${totalMinutes} min`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`
}

function taskPriorityLabel(task) {
  const p = String(task.priority || '').toLowerCase()
  if (p === 'high' || Number(task.is_urgent) === 1) return 'High'
  if (p === 'low') return 'Low'
  return ''
}

async function loadTodayTasks(config) {
  const today = todayISO()
  const tasks = await getDayTasks(today)
  const done = tasks.filter(task => task.status === 'completed').length
  return {
    metrics: [
      { label: 'Tasks today', value: String(tasks.length), tone: 'sky' },
      { label: 'Completed', value: `${done}`, tone: 'mint' }
    ],
    items: tasks.slice(0, config.limit || 6).map(task => ({
      title: task.title,
      subtitle: task.notes ? short(stripHtml(task.notes), 50) : (task.start_time ? `Due ${formatTime(task.start_time, settingsRef().timeFormat || '12h')}` : ''),
      badge: task.status === 'completed' ? 'Done' : (taskPriorityLabel(task) || 'Open'),
      tone: task.status === 'completed' ? 'mint' : (taskPriorityLabel(task) === 'High' ? 'rose' : 'sky'),
      path: '/planner',
      query: { task: task.id }
    })),
    empty: 'No tasks due today.'
  }
}

async function loadUpcomingTasks(config) {
  const today = todayISO()
  const rows = await listTasksInRange(addDays(today, 1), addDays(today, 30))
  const tasks = rows.filter(task => task.status !== 'completed').slice(0, config.limit || 5)
  return {
    items: tasks.map(task => ({
      title: task.title,
      meta: displayDate(task.due_date),
      badge: taskPriorityLabel(task) || 'Upcoming',
      tone: 'sky',
      path: '/planner',
      query: { task: task.id }
    })),
    empty: 'No upcoming tasks.'
  }
}

async function loadCompletedTasks(config) {
  const rows = await getCompletedHistory(config.limit || 5, 0)
  return {
    items: rows.map(task => ({
      title: task.title,
      meta: task.completed_at ? displayDate(task.completed_at) : '',
      badge: 'Done',
      tone: 'mint',
      path: '/planner',
      query: { task: task.id }
    })),
    empty: 'No completed tasks yet.'
  }
}

async function loadProductivityOverview() {
  const tasks = await listAllTasks()
  const counts = { pending: 0, in_progress: 0, completed: 0 }
  for (const task of tasks) {
    if (task.status === 'completed') counts.completed += 1
    else if (task.status === 'in_progress') counts.in_progress += 1
    else counts.pending += 1
  }
  return {
    metrics: [
      { label: 'Open', value: String(counts.pending + counts.in_progress), tone: 'sky' },
      { label: 'In progress', value: String(counts.in_progress), tone: 'butter' },
      { label: 'Completed', value: String(counts.completed), tone: 'mint' }
    ],
    progress: [{
      label: 'Completion rate',
      percent: tasks.length ? Math.round((counts.completed / tasks.length) * 100) : 0,
      hint: `${counts.completed} of ${tasks.length} tasks`
    }]
  }
}

async function loadPomodoro(config) {
  const sessions = await getSessionHistory(10, 0)
  const active = sessions.find(session => ['running', 'paused'].includes(session.status)) || null
  return {
    pomodoro: {
      minutes: Math.min(120, Math.max(1, Number(config.focusMinutes) || 25)),
      active: active
        ? {
            id: active.id,
            status: active.status,
            target_end_at: active.target_end_at,
            remaining_seconds: active.remaining_seconds,
            planned_duration_seconds: active.planned_duration_seconds
          }
        : null
    },
    text: active ? '' : `Ready for a ${Math.min(120, Math.max(1, Number(config.focusMinutes) || 25))}-minute focus session.`
  }
}

async function loadFocusStats(config) {
  const stats = await getFocusStatistics(config.days || 7)
  const days = Math.max(1, Math.min(90, Number(config.days) || 7))
  return {
    metrics: [
      { label: 'Today', value: fmtDuration(stats.todaySeconds), hint: `${stats.todaySessions} sessions`, tone: 'lavender' },
      { label: 'This week', value: fmtDuration(stats.weekSeconds), hint: `${stats.weekSessions} sessions`, tone: 'sky' }
    ],
    bars: (stats.byDay || []).slice(-days).map(row => ({
      label: formatShortWeekday(row.day),
      value: Math.round((Number(row.seconds) || 0) / 60),
      display: fmtDuration(row.seconds)
    }))
  }
}

async function loadWeeklyProductivity(config) {
  const days = Math.max(1, Math.min(31, Number(config.days) || 7))
  const today = todayISO()
  const start = addDays(today, -(days - 1))
  const completed = await getCompletedHistory(400, 0)
  const counts = {}
  for (const task of completed) {
    const date = String(task.completed_at || task.updated_at || '').slice(0, 10)
    if (date) counts[date] = (counts[date] || 0) + 1
  }
  const bars = datesInRange(start, today).map(date => ({
    label: formatShortWeekday(date),
    value: counts[date] || 0
  }))
  const total = bars.reduce((sum, item) => sum + item.value, 0)
  return {
    metrics: [{ label: 'Completed', value: String(total), hint: `Last ${days} days`, tone: 'mint' }],
    bars,
    items: bars.map(item => ({ title: item.label, meta: `${item.value} completed`, badge: String(item.value), tone: 'mint' })),
    empty: 'No completed tasks in this period.'
  }
}

async function loadKanbanOverview(config) {
  const columns = await getBoard()
  const items = columns.slice(0, config.limit || 8).map(column => ({
    title: column.name,
    meta: `${(column.tasks || []).length} tasks`,
    badge: String((column.tasks || []).length),
    tone: 'lavender',
    path: '/planner',
    query: { view: 'kanban' }
  }))
  return {
    metrics: [
      { label: 'Columns', value: String(columns.length), tone: 'lavender' },
      { label: 'Board tasks', value: String(columns.reduce((sum, c) => sum + (c.tasks || []).length, 0)), tone: 'sky' }
    ],
    items,
    empty: 'Your Kanban board is empty.'
  }
}

function eventItem(event, dateISO) {
  const eventDate = String(event.start_at || dateISO || '').slice(0, 10)
  const allDay = Number(event.all_day) === 1 || !event.start_at
  const time = allDay ? 'All day' : formatTime(String(event.start_at).slice(11, 16), settingsRef().timeFormat || '12h')
  return {
    title: event.title || 'Untitled event',
    meta: `${displayDate(eventDate)}${time ? ` · ${time}` : ''}`,
    badge: event.category || 'Event',
    tone: 'lavender',
    path: '/calendar',
    query: { event: event.id, date: eventDate }
  }
}

async function loadTodaySchedule(config) {
  const today = todayISO()
  const events = await getEventsOnDate(today)
  return {
    metrics: [{ label: 'Today', value: String(events.length), hint: 'events', tone: 'lavender' }],
    items: events.slice(0, config.limit || 6).map(event => eventItem(event, today)),
    empty: 'Nothing scheduled today.'
  }
}

async function loadUpcomingEvents(config) {
  const days = Math.max(1, Math.min(90, Number(config.days) || 7))
  const events = await getUpcomingEvents(days)
  return {
    items: events.slice(0, config.limit || 5).map(event => eventItem(event)),
    empty: `No events in the next ${days} days.`
  }
}

async function loadCalendarOverview() {
  const today = todayISO()
  const weekStart = startOfWeek(today, Number(settingsRef().weekStart) || 1)
  const weekEnd = endOfWeek(today, Number(settingsRef().weekStart) || 1)
  const events = await getEventsForRange(weekStart, weekEnd)
  const counts = {}
  for (const event of events) {
    const date = String(event.start_at || '').slice(0, 10)
    if (date) counts[date] = (counts[date] || 0) + 1
  }
  const days = getWeekDays(weekStart)
  return {
    metrics: [{ label: 'This week', value: String(events.length), hint: 'events', tone: 'lavender' }],
    bars: days.map(date => ({ label: formatShortWeekday(date), value: counts[date] || 0 })),
    items: days.filter(date => counts[date]).map(date => ({ title: displayDate(date), meta: `${counts[date]} events`, path: '/calendar', query: { date } }))
  }
}

async function loadUpcomingReminders(config) {
  const rows = await listUpcomingNotifications(toLocalDateTimeInput(new Date()), Math.max(10, (config.limit || 5) * 3))
  const limit = config.limit || 5
  return {
    items: rows.slice(0, limit).map(row => ({
      title: row.title || 'Reminder',
      meta: row.schedule_at ? formatTimestamp(row.schedule_at, settingsRef().dateFormat, settingsRef().timeFormat) : '',
      badge: row.module || 'Reminder',
      tone: 'butter',
      path: '/reminders'
    })),
    empty: 'No upcoming reminders.'
  }
}

async function loadSchedulingConflicts(config) {
  const [rows, stats] = await Promise.all([listConflicts(), conflictStats(new Date())])
  const open = (rows || []).filter(row => row.status === 'open' || !row.status)
  return {
    metrics: [
      { label: 'Open', value: String(stats?.open ?? open.length), tone: 'rose' },
      { label: 'Upcoming', value: String(stats?.upcoming ?? 0), tone: 'butter' }
    ],
    items: open.slice(0, config.limit || 5).map(row => ({
      title: row.reason ? String(row.reason).replace(/_/g, ' ') : `${row.primary_item_type || 'Item'} conflict`,
      meta: row.start_at ? formatTimestamp(row.start_at, settingsRef().dateFormat, settingsRef().timeFormat) : '',
      badge: row.severity || 'Conflict',
      tone: 'rose',
      path: '/calendar/conflicts'
    })),
    empty: 'No open scheduling conflicts.'
  }
}

async function loadTotalBalance(config) {
  const summary = await getAccountSummary()
  const accounts = await listAccounts({ includeArchived: false })
  const filter = config.accountId && config.accountId !== 'all' ? Number(config.accountId) : null
  if (filter) {
    const account = accounts.find(item => Number(item.id) === filter)
    if (account) {
      const currency = normalizeCurrency(account.currency || baseCurrency())
      return {
        metrics: [
          { label: account.name, value: money(account.current_balance_minor, currency), tone: 'mint' },
          { label: 'Type', value: String(account.account_type || ''), tone: 'sky' }
        ],
        items: [],
        empty: ''
      }
    }
  }
  return {
    metrics: [
      { label: 'Total balance', value: money(summary.totalConvertedMinor, summary.currency), tone: summary.totalConvertedMinor >= 0 ? 'mint' : 'rose' },
      { label: 'Accounts', value: String(accounts.length), tone: 'sky' }
    ],
    items: accounts.slice(0, config.limit || 4).map(account => ({
      title: account.name,
      meta: account.account_type || '',
      badge: money(account.current_balance_minor, normalizeCurrency(account.currency || baseCurrency())),
      tone: Number(account.current_balance_minor) >= 0 ? 'mint' : 'rose',
      path: '/finance/accounts'
    })),
    empty: 'No accounts yet.'
  }
}

async function loadMonthlyBudget(config) {
  const data = await getMonthFinance(monthKey(todayISO()))
  const rows = (data.budgetRows || []).slice(0, config.limit || 5)
  return {
    metrics: [
      { label: 'Budget', value: money(data.summary.budgetMinor, data.currency), tone: 'butter' },
      { label: 'Spent', value: money(data.summary.expenseMinor, data.currency), hint: `${Math.round(data.summary.budgetUsedPercent || 0)}% used`, tone: 'rose' }
    ],
    progress: rows.map(row => ({
      label: row.category,
      percent: Math.round(row.usedPercent || 0),
      meta: `${money(row.spentMinor, data.currency)} of ${money(row.amountMinor, data.currency)}`
    })),
    empty: 'No budget set for this month.',
    path: '/finance'
  }
}

async function loadSpendingOverview(config) {
  const days = Math.max(1, Math.min(365, Number(config.days) || 30))
  const today = todayISO()
  const start = addDays(today, -(days - 1))
  let transactions = await getTransactionsInRange(start, today, 'expense')
  if (config.accountId && config.accountId !== 'all') {
    transactions = transactions.filter(tx => Number(tx.account_id) === Number(config.accountId))
  }
  if (String(config.category || '').trim()) {
    const term = String(config.category).trim().toLowerCase()
    transactions = transactions.filter(tx => String(tx.category || '').toLowerCase().includes(term))
  }
  const currency = baseCurrency()
  const grouped = new Map()
  for (const tx of transactions) {
    const key = tx.category || 'Other'
    const amount = normalizeCurrency(tx.currency || currency) === currency
      ? Number(tx.amount_minor) || 0
      : 0
    grouped.set(key, (grouped.get(key) || 0) + amount)
  }
  const rows = [...grouped.entries()].sort((a, b) => b[1] - a[1])
  const total = rows.reduce((sum, [, value]) => sum + value, 0)
  return {
    metrics: [{ label: 'Spending', value: money(total, currency), hint: `Last ${days} days`, tone: 'rose' }],
    bars: rows.slice(0, 8).map(([category, value]) => ({
      label: category,
      value,
      display: money(value, currency)
    })),
    items: rows.slice(0, 10).map(([category, value]) => ({
      title: category,
      meta: total ? `${Math.round((value / total) * 100)}% of spending` : '',
      badge: money(value, currency),
      tone: 'rose'
    })),
    empty: 'No expenses in this period.'
  }
}

async function loadRecentTransactions(config) {
  let rows = await listTransactions({ limit: 60 })
  if (config.accountId && config.accountId !== 'all') {
    rows = rows.filter(tx => Number(tx.account_id) === Number(config.accountId))
  }
  if (String(config.category || '').trim()) {
    const term = String(config.category).trim().toLowerCase()
    rows = rows.filter(tx => String(tx.category || '').toLowerCase().includes(term))
  }
  rows = rows.slice(0, config.limit || 5)
  return {
    items: rows.map(tx => ({
      title: tx.note || tx.category || (tx.type === 'income' ? 'Income' : 'Expense'),
      meta: `${displayDate(tx.transaction_date)} · ${tx.category || ''}`,
      badge: `${tx.type === 'income' ? '+' : '-'}${money(tx.amount_minor, normalizeCurrency(tx.currency || baseCurrency()))}`,
      tone: tx.type === 'income' ? 'mint' : 'rose',
      path: '/finance',
      query: { transaction: tx.id }
    })),
    empty: 'No transactions yet.'
  }
}

async function loadUpcomingBills(config) {
  const dashboard = await getBillDashboard(todayISO())
  const rows = [...(dashboard.overdue || []), ...(dashboard.dueToday || []), ...(dashboard.upcoming || [])].slice(0, config.limit || 5)
  return {
    metrics: [
      { label: 'Due soon', value: String((dashboard.dueToday || []).length + (dashboard.overdue || []).length), tone: 'rose' },
      { label: 'Monthly estimate', value: money(dashboard.monthlyEstimateMinor), tone: 'butter' }
    ],
    items: rows.map(row => ({
      title: row.bill_name || row.name || 'Bill',
      meta: displayDate(row.occurrence_date || row.due_date),
      badge: money(row.amount_minor, normalizeCurrency(row.currency || baseCurrency())),
      tone: row.occurrence_date && row.occurrence_date < todayISO() ? 'rose' : 'butter',
      path: '/finance/bills'
    })),
    empty: 'No upcoming bills.'
  }
}

async function loadSavingsProgress(config) {
  const goals = await listSavingsGoals()
  const currency = baseCurrency()
  const rows = goals.slice(0, config.limit || 4)
  return {
    metrics: [{ label: 'Savings goals', value: String(goals.length), tone: 'mint' }],
    progress: rows.map(goal => {
      const current = Number(goal.current_amount) || 0
      const target = Number(goal.target_amount) || 0
      return {
        label: goal.title,
        percent: percent(current, target),
        meta: `${majorMoney(current, currency)} of ${majorMoney(target, currency)}`
      }
    }),
    items: rows.map(goal => ({
      title: goal.title,
      meta: goal.target_date ? `Target ${displayDate(goal.target_date)}` : '',
      badge: `${percent(Number(goal.current_amount) || 0, Number(goal.target_amount) || 0)}%`,
      tone: 'mint',
      path: '/finance'
    })),
    empty: 'No savings goals yet.'
  }
}

async function loadDebtOverview() {
  const summary = await getDebtSummary()
  const currency = summary.currency || baseCurrency()
  return {
    metrics: [
      { label: 'Outstanding', value: money(summary.totalOutstandingMinor, currency), tone: 'rose' },
      { label: 'Monthly minimum', value: money(summary.monthlyObligationMinor, currency), tone: 'butter' },
      { label: 'Overdue', value: String(summary.overdueCount || 0), tone: summary.overdueCount ? 'rose' : 'mint' }
    ],
    items: (summary.debts || []).filter(debt => debt.status === 'active').slice(0, 4).map(debt => ({
      title: debt.name,
      meta: debt.due_date ? `Due ${displayDate(debt.due_date)}` : (debt.category || ''),
      badge: money(debt.current_balance_minor, normalizeCurrency(debt.currency || currency)),
      tone: 'rose',
      path: '/finance/debts'
    })),
    empty: 'No active debts.'
  }
}

async function loadFinancialGoals(config) {
  const goals = await listFinancialGoals()
  const currency = baseCurrency()
  const rows = (goals || []).slice(0, config.limit || 4)
  return {
    items: rows.map(goal => ({
      title: goal.title,
      meta: `Monthly ${majorMoney(goal.monthly_contribution, currency)}`,
      badge: majorMoney(goal.target_amount, currency),
      tone: 'butter',
      path: '/finance'
    })),
    empty: 'No financial goals yet.'
  }
}

async function loadDailyJournal() {
  const today = todayISO()
  const entries = await getJournalEntriesByDate(today)
  return {
    metrics: [{ label: 'Today', value: `${entries.length}`, hint: entries.length === 1 ? 'entry' : 'entries', tone: 'lavender' }],
    items: entries.slice(0, 3).map(entry => ({
      title: entry.title || 'Journal entry',
      subtitle: short(stripHtml(entry.content), 60),
      badge: entry.mood || entry.category || '',
      tone: 'lavender',
      path: '/journal/entries',
      query: { entry: entry.id }
    })),
    empty: 'No journal entry today yet.',
    action: { label: 'Write today', path: '/journal/entries', query: { new: 1, date: today } }
  }
}

async function loadRecentJournal(config) {
  const entries = await listJournalEntries({ limit: config.limit || 4 })
  return {
    items: entries.map(entry => ({
      title: entry.title || 'Journal entry',
      subtitle: short(stripHtml(entry.content), 60),
      meta: displayDate(entry.entry_date),
      badge: entry.mood || entry.category || '',
      tone: 'lavender',
      path: '/journal/entries',
      query: { entry: entry.id }
    })),
    empty: 'No journal entries yet.'
  }
}

async function loadCurrentMood() {
  const today = todayISO()
  const [mood, options] = await Promise.all([getMoodByDate(today), listMoodOptions()])
  if (!mood) {
    return {
      empty: 'No mood logged today.',
      action: { label: 'Log mood', path: '/journal/entries', query: { date: today } }
    }
  }
  const option = options.find(item => item.key === mood.mood) || {}
  return {
    metrics: [{
      label: option.label || mood.mood || 'Mood',
      value: option.emoji || '🙂',
      hint: mood.intensity ? `Intensity ${mood.intensity}/5` : displayDate(today),
      tone: 'lavender'
    }],
    text: mood.note ? short(mood.note, 80) : ''
  }
}

async function loadMoodOverview(config) {
  const days = Math.max(1, Math.min(90, Number(config.days) || 14))
  const today = todayISO()
  const [moods, options] = await Promise.all([listMoods(days), listMoodOptions()])
  const rows = [...moods].reverse()
  const optionByKey = Object.fromEntries(options.map(item => [item.key, item]))
  return {
    bars: rows.map(row => {
      const option = optionByKey[row.mood] || {}
      return {
        label: formatShortDate(row.log_date).replace(/\//g, '/'),
        value: Math.max(1, Number(option.score ?? 50) + 100),
        display: `${option.emoji || ''} ${option.label || row.mood}`.trim()
      }
    }),
    items: rows.map(row => {
      const option = optionByKey[row.mood] || {}
      return {
        title: `${option.emoji || ''} ${option.label || row.mood || 'Mood'}`.trim(),
        meta: displayDate(row.log_date),
        badge: row.intensity ? `${row.intensity}/5` : '',
        tone: 'lavender',
        path: '/journal/entries',
        query: { date: row.log_date }
      }
    }),
    empty: 'No mood check-ins yet.'
  }
}

async function loadGratitudeReminder() {
  const [dashboard, config] = await Promise.all([getGratitudeDashboard(), getReminderConfig()])
  const current = Number(dashboard.streak?.current) || 0
  return {
    metrics: [
      { label: 'Current streak', value: `${current} ${current === 1 ? 'day' : 'days'}`, tone: 'rose' },
      { label: 'Total entries', value: String(dashboard.total || 0), hint: `${dashboard.todayEntries?.length || 0} today`, tone: 'butter' }
    ],
    text: config.enabled ? `Reminder at ${formatTime(config.time || '20:00', settingsRef().timeFormat || '12h')}` : 'Reminders are off.',
    action: { label: 'Open gratitude', path: '/journal/gratitude' }
  }
}

async function loadWellnessSummary() {
  const today = todayISO()
  const [day, overview] = await Promise.all([getWellnessDay(today), getWellnessDashboard(today)])
  const sleepMinutes = Number(day.sleep?.duration_minutes) || 0
  return {
    metrics: [
      { label: 'Water', value: `${day.cups}/${day.waterGoal}`, hint: 'cups', tone: 'sky' },
      { label: 'Steps', value: String(day.steps || 0), hint: `of ${day.stepsGoal}`, tone: 'mint' },
      { label: 'Sleep', value: fmtDuration(sleepMinutes * 60), hint: `goal ${day.sleepGoal}h`, tone: 'lavender' },
      { label: 'Workouts', value: String(overview?.workout?.todaySessions?.length || 0), hint: 'today', tone: 'rose' }
    ],
    items: (overview?.workout?.todaySessions || []).slice(0, 3).map(session => ({
      title: session.name || 'Workout',
      meta: session.start_time || 'Today',
      badge: session.status || 'planned',
      tone: 'rose',
      path: '/wellness/workouts'
    })),
    empty: ''
  }
}

async function loadHabitProgress(config) {
  const today = todayISO()
  const habits = await getHabitsWithStats()
  const items = habits.slice(0, config.limit || 6).map(habit => {
    const done = (habit.logs || []).some(log => log.log_date === today && Number(log.completed ?? 1) === 1)
    return {
      title: habit.name,
      meta: done ? 'Completed today' : 'Not logged today',
      badge: done ? 'Done' : 'To do',
      tone: done ? 'mint' : 'sky',
      path: '/habits'
    }
  })
  const doneCount = items.filter(item => item.badge === 'Done').length
  return {
    metrics: [{ label: 'Habits today', value: `${doneCount}/${habits.length}`, tone: 'mint' }],
    items,
    empty: 'No habits yet.',
    action: { label: 'Open habits', path: '/habits' }
  }
}

async function loadWaterIntake() {
  const day = await getWellnessDay(todayISO())
  return {
    metrics: [
      { label: 'Water', value: `${day.cups} of ${day.waterGoal}`, hint: 'cups', tone: 'sky' },
      { label: 'Volume', value: `${day.waterMl} ml`, tone: 'sky' }
    ],
    progress: [{ label: 'Daily goal', percent: percent(day.cups, day.waterGoal) }],
    action: { label: 'Open wellness', path: '/wellness' }
  }
}

async function loadSleepOverview() {
  const day = await getWellnessDay(todayISO())
  const minutes = Number(day.sleep?.duration_minutes) || 0
  const goalMinutes = Math.round((Number(day.sleepGoal) || 8) * 60)
  return {
    metrics: [{
      label: 'Last sleep',
      value: minutes ? fmtDuration(minutes * 60) : 'Not logged',
      hint: (day.sleep?.entries?.length || 0) > 1
        ? `${day.sleep.entries.length} entries`
        : day.sleep?.bedtime ? `${day.sleep.bedtime} – ${day.sleep.wake_time || ''}` : `goal ${day.sleepGoal}h`,
      tone: 'lavender'
    }],
    progress: [{ label: 'Sleep goal', percent: percent(minutes, goalMinutes) }]
  }
}

async function loadExerciseProgress() {
  const dash = await getWorkoutDashboard(todayISO())
  const weekCount = dash.week?.count ?? dash.week?.sessions?.length ?? 0
  return {
    metrics: [
      { label: 'This week', value: String(weekCount), hint: 'workouts', tone: 'rose' },
      { label: 'Streak', value: `${Number(dash.streak?.current) || 0} d`, tone: 'butter' }
    ],
    items: (dash.recent || []).slice(0, 3).map(session => ({
      title: session.name || 'Workout',
      meta: displayDate(session.workout_date),
      badge: session.status || '',
      tone: 'rose',
      path: '/wellness/workouts'
    })),
    empty: 'No workouts logged yet.',
    action: { label: 'Workouts', path: '/wellness/workouts' }
  }
}

async function loadWellnessGoals() {
  const [goals, day] = await Promise.all([getWellnessGoals(), getWellnessDay(todayISO())])
  const sleepMinutes = Number(day.sleep?.duration_minutes) || 0
  return {
    progress: [
      { label: 'Water', percent: percent(day.cups, goals.water_goal), meta: `${day.cups}/${goals.water_goal} cups` },
      { label: 'Sleep', percent: percent(sleepMinutes, Number(goals.sleep_goal) * 60), meta: `${fmtDuration(sleepMinutes * 60)} / ${goals.sleep_goal}h` },
      { label: 'Steps', percent: percent(day.steps, goals.steps_goal), meta: `${day.steps || 0}/${goals.steps_goal}` }
    ],
    action: { label: 'Open wellness', path: '/wellness' }
  }
}

function activeGoals(goals) {
  return goals.filter(goal => !['completed', 'archived', 'cancelled'].includes(String(goal.status || 'active')))
}

async function loadActiveGoals(config) {
  const goals = activeGoals(await getGoalsWithMilestones())
  return {
    items: goals.slice(0, config.limit || 5).map(goal => ({
      title: goal.title,
      meta: goal.target_date ? `Target ${displayDate(goal.target_date)}` : '',
      badge: `${Math.round(Number(goal.progress) || 0)}%`,
      tone: 'lavender',
      path: '/goals',
      query: { goal: goal.id }
    })),
    empty: 'No active goals yet.',
    action: { label: 'Open goals', path: '/goals' }
  }
}

async function loadGoalProgress(config) {
  const goals = activeGoals(await getGoalsWithMilestones()).slice(0, config.limit || 5)
  return {
    progress: goals.map(goal => ({
      label: goal.title,
      percent: Math.round(Number(goal.progress) || 0),
      meta: goal.target_date ? `Target ${displayDate(goal.target_date)}` : ''
    })),
    empty: 'No active goals yet.'
  }
}

async function loadVisionBoardPreview(config) {
  const board = await getFeaturedBoard()
  if (!board) {
    return { empty: 'No vision board yet.', action: { label: 'Open goals', path: '/goals' } }
  }
  const detail = await getBoardDetail(board.id)
  const items = (detail?.items || []).slice(0, config.limit || 4).map(item => ({
    title: item.title || item.caption || stripHtml(item.note) || 'Vision item',
    meta: item.goal_title || item.milestone_title || '',
    badge: item.goal_progress !== null && item.goal_progress !== undefined ? `${item.goal_progress}%` : 'Vision',
    tone: 'lavender',
    path: '/goals'
  }))
  return {
    metrics: [{ label: board.title || 'Vision board', value: String((detail?.items || []).length), hint: 'items', tone: 'lavender' }],
    items,
    empty: 'This vision board has no items yet.'
  }
}

async function loadLifeAreasOverview(config) {
  const dash = await getLifeAreasDashboard()
  const areas = (dash.activeAreas || []).slice(0, config.limit || 6)
  return {
    progress: areas.map(area => ({
      label: area.name,
      percent: area.rating ? Math.round((Number(area.rating) / 10) * 100) : 0,
      meta: area.rating ? `${area.rating}/10` : 'Not rated'
    })),
    empty: 'No life areas yet.',
    action: { label: 'Open goals', path: '/goals' }
  }
}

async function loadWeeklyGoalReview() {
  const dash = await getReviewDashboard()
  return {
    metrics: [
      { label: 'Completed reviews', value: String(dash.completedCount || 0), tone: 'lavender' },
      { label: 'Next review', value: dash.nextReview ? displayDate(dash.nextReview) : 'Not set', tone: 'sky' }
    ],
    text: dash.latestReview?.title ? `Last: ${dash.latestReview.title}` : (dash.draftCount ? `${dash.draftCount} draft review(s)` : 'No completed review yet.'),
    action: { label: 'Open goals', path: '/goals' }
  }
}

function gamificationOff() {
  return { empty: 'Gamification is turned off in Settings.' }
}

async function loadCurrentXp() {
  if (!isGamificationEnabled()) return gamificationOff()
  const progress = await getProgress()
  return {
    metrics: [{ label: 'Total XP', value: String(Number(progress.xp) || 0), hint: `${progress.tasks_completed || 0} tasks`, tone: 'butter' }],
    action: { label: 'Open progress', path: '/achievements' }
  }
}

async function loadCurrentLevel() {
  if (!isGamificationEnabled()) return gamificationOff()
  const progress = await getProgress()
  const info = levelInfo(Number(progress.xp) || 0)
  return {
    metrics: [
      { label: 'Level', value: String(info.level), hint: `${info.xp} XP`, tone: 'lavender' },
      { label: 'To next level', value: `${info.xpRemaining} XP`, tone: 'sky' }
    ],
    progress: [{ label: `Level ${info.level} progress`, percent: info.progressPercent }]
  }
}

async function loadAchievementProgress(config) {
  if (!isGamificationEnabled()) return gamificationOff()
  const rows = await listAchievements()
  const unlocked = rows.filter(row => row.unlocked_at)
  return {
    metrics: [{ label: 'Unlocked', value: `${unlocked.length}/${rows.length}`, tone: 'butter' }],
    items: rows.slice(0, config.limit || 5).map(row => ({
      title: row.title,
      meta: row.description || '',
      badge: row.unlocked_at ? 'Unlocked' : 'Locked',
      tone: row.unlocked_at ? 'mint' : 'sky',
      path: '/achievements'
    })),
    empty: 'No achievements available.'
  }
}

async function loadDailyChallenges() {
  if (!isGamificationEnabled()) return gamificationOff()
  const snapshot = await getChallengesSnapshot()
  const items = (snapshot.items || []).map(item => ({
    title: item.title,
    meta: `${item.progress}/${item.target}`,
    badge: item.isCompleted ? 'Done' : `${item.percent}%`,
    tone: item.isCompleted ? 'mint' : 'butter',
    path: '/achievements'
  }))
  return {
    metrics: [{ label: 'Completed', value: `${snapshot.summary?.completed || 0}/${snapshot.summary?.total || items.length}`, tone: 'butter' }],
    items,
    empty: 'No challenges for today.'
  }
}

async function loadWeeklyQuests() {
  if (!isGamificationEnabled()) return gamificationOff()
  const snapshot = await getQuestsSnapshot()
  const items = (snapshot.items || []).map(quest => ({
    title: quest.title,
    meta: `${quest.metCount || 0}/${quest.requirementCount || 0} requirements`,
    badge: quest.isCompleted ? 'Done' : `${quest.percent || 0}%`,
    tone: quest.isCompleted ? 'mint' : 'lavender',
    path: '/achievements'
  }))
  return {
    progress: (snapshot.items || []).map(quest => ({
      label: quest.title,
      percent: quest.percent || 0,
      meta: `${quest.metCount || 0}/${quest.requirementCount || 0} requirements`
    })),
    items,
    empty: 'No quests for this week.'
  }
}

async function loadStreakCounter() {
  if (!isGamificationEnabled()) return gamificationOff()
  const overview = await getProtectionOverview()
  const sources = (overview.sources || []).slice().sort((a, b) => (Number(b.current) || 0) - (Number(a.current) || 0)).slice(0, 5)
  return {
    metrics: [
      { label: 'Shields', value: String(overview.shields || 0), tone: 'sky' },
      { label: 'Best streak', value: `${sources.length ? Math.max(...sources.map(s => Number(s.current) || 0)) : 0} d`, tone: 'flame' }
    ],
    items: sources.map(source => ({
      title: source.label || source.type,
      meta: source.typeLabel || source.type || '',
      badge: `${Number(source.current) || 0} d`,
      tone: 'butter',
      path: '/achievements'
    })),
    empty: 'No streaks yet.'
  }
}

async function loadCompanionStatus() {
  if (!isGamificationEnabled()) return gamificationOff()
  const snapshot = await getCompanionSnapshot({ refresh: false })
  if (!snapshot.exists) {
    return { empty: 'No companion yet.', action: { label: 'Open progress', path: '/achievements' } }
  }
  const companion = snapshot.companion
  return {
    metrics: [
      { label: companion.name || 'Companion', value: `Lv ${companion.levelInfo?.level || 1}`, hint: companion.moodData?.label || companion.mood || '', tone: 'rose' },
      { label: 'Shields', value: String(snapshot.shields || 0), tone: 'sky' }
    ],
    text: companion.speciesData?.name ? `${companion.speciesData.name}` : '',
    action: { label: 'Open progress', path: '/achievements' }
  }
}

const LOADERS = {
  today_tasks: loadTodayTasks,
  upcoming_tasks: loadUpcomingTasks,
  completed_tasks: loadCompletedTasks,
  productivity_overview: loadProductivityOverview,
  pomodoro_timer: loadPomodoro,
  focus_stats: loadFocusStats,
  weekly_productivity: loadWeeklyProductivity,
  kanban_overview: loadKanbanOverview,
  today_schedule: loadTodaySchedule,
  upcoming_events: loadUpcomingEvents,
  calendar_overview: loadCalendarOverview,
  upcoming_reminders: loadUpcomingReminders,
  scheduling_conflicts: loadSchedulingConflicts,
  total_balance: loadTotalBalance,
  monthly_budget: loadMonthlyBudget,
  spending_overview: loadSpendingOverview,
  recent_transactions: loadRecentTransactions,
  upcoming_bills: loadUpcomingBills,
  savings_progress: loadSavingsProgress,
  debt_overview: loadDebtOverview,
  financial_goals: loadFinancialGoals,
  daily_journal: loadDailyJournal,
  recent_journal: loadRecentJournal,
  current_mood: loadCurrentMood,
  mood_overview: loadMoodOverview,
  gratitude_reminder: loadGratitudeReminder,
  wellness_summary: loadWellnessSummary,
  habit_progress: loadHabitProgress,
  water_intake: loadWaterIntake,
  sleep_overview: loadSleepOverview,
  exercise_progress: loadExerciseProgress,
  wellness_goals: loadWellnessGoals,
  active_goals: loadActiveGoals,
  goal_progress: loadGoalProgress,
  vision_board_preview: loadVisionBoardPreview,
  life_areas_overview: loadLifeAreasOverview,
  weekly_goal_review: loadWeeklyGoalReview,
  current_xp: loadCurrentXp,
  current_level: loadCurrentLevel,
  achievement_progress: loadAchievementProgress,
  daily_challenges: loadDailyChallenges,
  weekly_quests: loadWeeklyQuests,
  streak_counter: loadStreakCounter,
  companion_status: loadCompanionStatus
}

export async function loadWidgetData(widget) {
  const loader = LOADERS[widget?.type]
  if (!loader) return { error: 'This widget is not available.' }
  try {
    return (await loader(widget.config || {})) || {}
  } catch (error) {
    console.warn(`[Dawn Planner] Widget ${widget.type} failed to load:`, error)
    return { error: error?.message || 'Could not load this widget.' }
  }
}

export const WIDGET_LOADER_TYPES = Object.keys(LOADERS)
