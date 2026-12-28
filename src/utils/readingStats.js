import { clamp } from './format'

export function readingProgress(currentPage, totalPages) {
  const current = Math.max(0, Number(currentPage) || 0)
  const total = Math.max(0, Number(totalPages) || 0)
  if (!total) return 0
  return Math.round(clamp((current / total) * 100, 0, 100) * 10) / 10
}

export function nextBookState(book, newPage, today) {
  const total = Math.max(0, Number(book?.total_pages) || 0)
  const page = total > 0 ? clamp(Math.round(Number(newPage) || 0), 0, total) : Math.max(0, Math.round(Number(newPage) || 0))
  const wasCompleted = book?.status === 'completed'
  const finished = total > 0 && page >= total
  let status = book?.status || 'want_to_read'
  let startDate = book?.start_date || null
  let completionDate = book?.completion_date || null

  if (finished) {
    status = 'completed'
    completionDate = wasCompleted && completionDate ? completionDate : today
    startDate = startDate || today
  } else {
    if (status === 'completed') status = page > 0 ? 'reading' : 'want_to_read'
    if (page > 0) {
      status = status === 'paused' ? 'paused' : 'reading'
      startDate = startDate || today
    }
    completionDate = null
  }

  return { current_page: page, status, start_date: startDate, completion_date: completionDate }
}

export function readingStats(books = [], readingLogs = [], year = new Date().getFullYear()) {
  const completed = books.filter(book => book.status === 'completed')
  const completedThisYear = completed.filter(book => String(book.completion_date || '').startsWith(`${year}`))
  const reading = books.filter(book => book.status === 'reading')
  const pagesRead = readingLogs
    .filter(log => String(log.log_date || '').startsWith(`${year}`))
    .reduce((total, log) => total + (Number(log.pages_read) || 0), 0)
  return {
    totalBooks: books.length,
    completed: completed.length,
    completedThisYear: completedThisYear.length,
    reading: reading.length,
    wantToRead: books.filter(book => book.status === 'want_to_read').length,
    paused: books.filter(book => book.status === 'paused').length,
    favorites: books.filter(book => Number(book.is_favorite) === 1).length,
    pagesRead
  }
}
