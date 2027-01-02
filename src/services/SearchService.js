import { searchTasks } from 'src/database/repositories/taskRepository'
import { searchEvents } from 'src/database/repositories/eventRepository'
import { searchJournalEntries } from 'src/database/repositories/journalRepository'
import { searchBooks } from 'src/database/repositories/readingRepository'
import { searchGoals } from 'src/database/repositories/goalRepository'
import { searchHabits } from 'src/database/repositories/habitRepository'
import { searchTransactions } from 'src/database/repositories/financeRepository'
import {
  searchQuickCaptures,
  searchBudgets,
  searchFinancialGoals,
  searchSavedLocations,
  searchGoalRoadmaps,
  searchReminders
} from 'src/database/repositories/searchExtrasRepository'
import { todayISO } from 'src/utils/dates'

export async function searchEverything(term) {
  const query = String(term || '').trim()
  if (!query) {
    return { query: '', tasks: [], events: [], journal: [], books: [], goals: [], habits: [], transactions: [], total: 0 }
  }
  const [tasks, events, journal, books, goals, habits, transactions] = await Promise.all([
    searchTasks(query, 15),
    searchEvents(query, 15),
    searchJournalEntries(query, 15),
    searchBooks(query, 15),
    searchGoals(query, 15),
    searchHabits(query, 15),
    searchTransactions(query, 15)
  ])
  const total = tasks.length + events.length + journal.length + books.length + goals.length + habits.length + transactions.length
  return { query, tasks, events, journal, books, goals, habits, transactions, total }
}

// Search modules exposed as filters in the Command Center.
export const GLOBAL_SEARCH_MODULES = [
  { id: 'all', label: 'All' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'events', label: 'Calendar' },
  { id: 'journal', label: 'Journal' },
  { id: 'captures', label: 'Notes & captures' },
  { id: 'finance', label: 'Finance' },
  { id: 'goals', label: 'Goals' },
  { id: 'habits', label: 'Habits' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'locations', label: 'Locations' },
  { id: 'reading', label: 'Reading' }
]

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function shortText(value, max = 110) {
  const text = String(value || '').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function matchesModule(moduleKey, selected) {
  if (!selected || selected === 'all') return true
  const groups = {
    tasks: ['tasks'],
    events: ['events'],
    journal: ['journal'],
    captures: ['captures'],
    finance: ['transactions', 'budgets', 'financialGoals'],
    goals: ['goals', 'roadmaps'],
    habits: ['habits'],
    reminders: ['reminders'],
    locations: ['locations'],
    reading: ['books']
  }
  return (groups[selected] || []).includes(moduleKey)
}

function relevance(result, query) {
  const q = query.toLowerCase()
  const title = String(result.title || '').toLowerCase()
  if (title === q) return 3
  if (title.startsWith(q)) return 2
  if (title.includes(q)) return 1
  return 0
}

// Unified cross-module search for the Command Center.
export async function searchGlobal(term, { module = 'all', limitPerModule = 8, limit = 50 } = {}) {
  const query = String(term || '').trim()
  if (!query) return { query, module, results: [], counts: {} }
  const [base, captures, budgets, financialGoals, locations, roadmaps, reminders] = await Promise.all([
    searchEverything(query),
    matchesModule('captures', module) ? searchQuickCaptures(`%${query.toLowerCase()}%`, limitPerModule) : [],
    matchesModule('budgets', module) ? searchBudgets(`%${query.toLowerCase()}%`, limitPerModule) : [],
    matchesModule('financialGoals', module) ? searchFinancialGoals(`%${query.toLowerCase()}%`, limitPerModule) : [],
    matchesModule('locations', module) ? searchSavedLocations(`%${query.toLowerCase()}%`, limitPerModule) : [],
    matchesModule('roadmaps', module) ? searchGoalRoadmaps(`%${query.toLowerCase()}%`, limitPerModule) : [],
    matchesModule('reminders', module) ? searchReminders(`%${query.toLowerCase()}%`, limitPerModule) : []
  ])

  const results = []
  const push = (moduleKey, moduleLabel, row, build) => {
    if (!matchesModule(moduleKey, module)) return
    if (results.filter(item => item.module === moduleKey).length >= limitPerModule) return
    const built = build(row)
    if (!built) return
    results.push({ id: `${moduleKey}:${row.id}`, module: moduleKey, moduleLabel, ...built })
  }

  for (const row of base.tasks || []) {
    push('tasks', 'Task', row, task => ({
      title: task.title || 'Untitled task',
      subtitle: shortText(task.description || task.notes || task.category || ''),
      date: task.due_date || task.created_at || '',
      status: task.status || '',
      route: '/planner',
      query: { task: task.id }
    }))
  }
  for (const row of base.events || []) {
    push('events', 'Calendar', row, event => ({
      title: event.title || 'Untitled event',
      subtitle: shortText(event.description || event.location || event.category || ''),
      date: event.start_at || event.created_at || '',
      status: event.category || '',
      route: '/calendar',
      query: { event: event.id, date: String(event.start_at || todayISO()).slice(0, 10) }
    }))
  }
  for (const row of base.journal || []) {
    push('journal', 'Journal', row, entry => ({
      title: entry.title || 'Journal entry',
      subtitle: shortText(stripHtml(entry.content)),
      date: entry.entry_date || entry.created_at || '',
      status: entry.mood || '',
      route: '/journal/entries',
      query: { entry: entry.id }
    }))
  }
  for (const row of base.transactions || []) {
    push('transactions', 'Transaction', row, tx => ({
      title: tx.note || tx.category || (tx.type === 'income' ? 'Income' : 'Expense'),
      subtitle: shortText(`${tx.category || ''} · ${tx.type || ''}`),
      date: tx.transaction_date || tx.created_at || '',
      status: tx.type || '',
      route: '/finance',
      query: { transaction: tx.id }
    }))
  }
  for (const row of base.goals || []) {
    push('goals', 'Goal', row, goal => ({
      title: goal.title || 'Untitled goal',
      subtitle: shortText(goal.description || goal.category || ''),
      date: goal.target_date || goal.created_at || '',
      status: goal.status || '',
      route: '/goals',
      query: { goal: goal.id }
    }))
  }
  for (const row of base.habits || []) {
    push('habits', 'Habit', row, habit => ({
      title: habit.name || 'Untitled habit',
      subtitle: shortText(habit.description || habit.category || ''),
      date: habit.created_at || '',
      status: habit.category || '',
      route: '/habits'
    }))
  }
  for (const row of base.books || []) {
    push('books', 'Reading', row, book => ({
      title: book.title || 'Untitled book',
      subtitle: shortText(book.author || book.category || ''),
      date: book.created_at || '',
      status: book.status || '',
      route: '/reading',
      query: { book: book.id }
    }))
  }
  for (const row of captures || []) {
    push('captures', 'Capture', row, capture => ({
      title: capture.title || 'Untitled capture',
      subtitle: shortText(capture.content || capture.tags || capture.category || ''),
      date: capture.captured_at || '',
      status: capture.capture_type || '',
      route: '/inbox'
    }))
  }
  for (const row of budgets || []) {
    push('budgets', 'Budget', row, budget => ({
      title: `Budget · ${budget.month}`,
      subtitle: shortText(`${budget.income ? `Income ${budget.income}` : ''} ${budget.status || ''}`),
      date: `${budget.month}-01`,
      status: budget.status || '',
      route: '/finance'
    }))
  }
  for (const row of financialGoals || []) {
    push('financialGoals', 'Financial goal', row, goal => ({
      title: goal.title || 'Financial goal',
      subtitle: shortText(goal.category || ''),
      date: '',
      status: Number(goal.active) ? 'active' : 'inactive',
      route: '/finance'
    }))
  }
  for (const row of locations || []) {
    push('locations', 'Saved location', row, location => ({
      title: location.name || 'Saved location',
      subtitle: shortText(location.address || location.kind || ''),
      date: '',
      status: location.kind || '',
      route: '/calendar/settings'
    }))
  }
  for (const row of roadmaps || []) {
    push('roadmaps', 'Roadmap', row, roadmap => ({
      title: roadmap.title || 'Goal roadmap',
      subtitle: shortText(roadmap.summary || ''),
      date: '',
      status: 'roadmap',
      route: '/goals',
      query: { goal: roadmap.goal_id }
    }))
  }
  for (const row of reminders || []) {
    push('reminders', 'Reminder', row, reminder => ({
      title: reminder.title || 'Reminder',
      subtitle: shortText(reminder.body || reminder.module || ''),
      date: reminder.schedule_at || '',
      status: reminder.module || '',
      route: '/reminders'
    }))
  }

  results.sort((a, b) => {
    const diff = relevance(b, query) - relevance(a, query)
    if (diff !== 0) return diff
    return String(b.date || '').localeCompare(String(a.date || ''))
  })
  const counts = {}
  for (const result of results) {
    const group = result.module === 'transactions' || result.module === 'budgets' || result.module === 'financialGoals'
      ? 'finance'
      : result.module === 'goals' || result.module === 'roadmaps'
        ? 'goals'
        : result.module === 'books' ? 'reading' : result.module
    counts[group] = (counts[group] || 0) + 1
  }
  return { query, module, results: results.slice(0, limit), counts }
}
