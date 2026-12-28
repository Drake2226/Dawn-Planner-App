import { searchTasks } from 'src/database/repositories/taskRepository'
import { searchEvents } from 'src/database/repositories/eventRepository'
import { searchJournalEntries } from 'src/database/repositories/journalRepository'
import { searchBooks } from 'src/database/repositories/readingRepository'
import { searchGoals } from 'src/database/repositories/goalRepository'
import { searchHabits } from 'src/database/repositories/habitRepository'
import { searchTransactions } from 'src/database/repositories/financeRepository'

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
