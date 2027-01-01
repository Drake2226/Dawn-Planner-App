import * as readingRepo from 'src/database/repositories/readingRepository'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { isValidISO, todayISO } from 'src/utils/dates'
import { nextBookState } from 'src/utils/readingStats'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'

const STATUSES = ['want_to_read', 'reading', 'completed', 'paused']

function syncBookCompletion(bookId, { status, title }) {
  const input = {
    activityType: 'book_completed',
    sourceType: 'book',
    sourceId: bookId,
    title: `Book: ${title || 'Book'}`
  }
  return status === 'completed' ? trackActivity(input) : revokeActivity(input)
}

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function clampPage(value, total) {
  const page = Math.max(0, Math.round(Number(value) || 0))
  return total > 0 ? Math.min(page, total) : page
}

export async function saveBook(form, { id = null } = {}) {
  const existing = id ? await readingRepo.getBook(id) : null
  if (id && !existing) throw new Error('Book not found.')

  const title = String(form.title || '').trim()
  if (!title) throw new Error('Book title is required.')
  const totalPages = Math.max(0, Math.round(Number(form.total_pages) || 0))
  const rawPage = Math.max(0, Math.round(Number(form.current_page) || 0))
  const currentPage = clampPage(rawPage, totalPages)
  let status = STATUSES.includes(form.status) ? form.status : (existing?.status || 'want_to_read')

  if (status === 'completed' && totalPages > 0) {
    // Marking a book complete fills the last page when no page was entered.
    if (currentPage <= 0) {
      // Keep current page 0 only if total pages is unknown; otherwise set to total.
    }
  }

  let startDate = form.start_date || existing?.start_date || null
  let completionDate = form.completion_date || existing?.completion_date || null
  if (startDate && !isValidISO(startDate)) throw new Error('Choose a valid start date.')
  if (completionDate && !isValidISO(completionDate)) throw new Error('Choose a valid completion date.')

  let page = status === 'completed' && totalPages > 0 ? totalPages : currentPage

  if (status === 'reading') {
    startDate = startDate || todayISO()
    completionDate = null
    if (totalPages > 0 && page >= totalPages) {
      status = 'completed'
      completionDate = todayISO()
    }
  } else if (status === 'completed') {
    startDate = startDate || todayISO()
    completionDate = completionDate || todayISO()
    page = totalPages > 0 ? totalPages : page
  } else if (status === 'want_to_read') {
    page = clampPage(page, 0)
  }

  const payload = {
    title,
    author: String(form.author ?? '').trim(),
    cover: form.cover ?? existing?.cover ?? '',
    total_pages: totalPages,
    current_page: page,
    status,
    start_date: startDate,
    completion_date: status === 'completed' ? completionDate : null,
    notes: String(form.notes ?? '').trim(),
    is_favorite: form.is_favorite !== undefined ? (form.is_favorite ? 1 : 0) : Number(existing?.is_favorite || 0),
    shelf: String(form.shelf || 'Uncategorized').trim() || 'Uncategorized'
  }

  let bookId
  if (existing) {
    await readingRepo.updateBook(id, payload)
    bookId = id
  } else {
    bookId = await readingRepo.createBook(payload)
  }
  if (settingsRef().gamification) {
    const wasCompleted = existing?.status === 'completed'
    await syncBookCompletion(bookId, { status: payload.status, title: payload.title })
    if (payload.status === 'completed' && !wasCompleted) {
      uiRef().notify('You finished a book! 📚', 'success', 3000)
    }
    await evaluateAchievements()
  }
  uiRef().notify(existing ? 'Book updated' : 'Book added to your shelf')
  uiRef().bump()
  return bookId
}

export async function logReadingProgress(bookId, newPage, note = '', date = todayISO()) {
  const book = await readingRepo.getBook(bookId)
  if (!book) throw new Error('Book not found.')
  if (!isValidISO(date)) throw new Error('Choose a valid reading date.')
  const total = Math.max(0, Number(book.total_pages) || 0)
  const page = clampPage(newPage, total)
  const previousPage = Math.max(0, Number(book.current_page) || 0)
  const pagesRead = Math.max(0, page - previousPage)
  const next = nextBookState(book, page, todayISO())
  const wasCompleted = book.status === 'completed'

  await readingRepo.updateBook(bookId, next)
  let logId = null
  if (page !== previousPage || String(note || '').trim()) {
    logId = await readingRepo.addReadingLog({
      book_id: bookId,
      pages_read: pagesRead,
      current_page: page,
      log_date: date,
      note: String(note || '').trim()
    })
  }

  if (settingsRef().gamification) {
    if (logId) {
      await trackActivity({
        activityType: 'reading_logged',
        sourceType: 'reading_log',
        sourceId: logId,
        title: `Reading: ${book.title} · p.${page}`
      })
    }
    if (!wasCompleted && next.status === 'completed') {
      uiRef().notify('You finished a book! 📚', 'success', 3200)
    }
    await syncBookCompletion(bookId, { status: next.status, title: book.title })
    await evaluateAchievements()
  }

  if (next.status === 'completed' && !wasCompleted) {
    // The finish notification above covers this case.
  } else {
    uiRef().notify(pagesRead > 0 ? `+${pagesRead} ${pagesRead === 1 ? 'page' : 'pages'} logged` : 'Progress updated')
  }
  uiRef().bump()
  return readingRepo.getBook(bookId)
}

export async function setBookStatus(bookId, status) {
  const book = await readingRepo.getBook(bookId)
  if (!book) throw new Error('Book not found.')
  if (!STATUSES.includes(status)) throw new Error('Invalid reading status.')
  const today = todayISO()
  const patch = { status }
  if (status === 'reading') {
    patch.start_date = book.start_date || today
    patch.completion_date = null
  } else if (status === 'completed') {
    patch.start_date = book.start_date || today
    patch.completion_date = today
    if (Number(book.total_pages) > 0) patch.current_page = Number(book.total_pages)
  } else if (status === 'want_to_read') {
    patch.current_page = 0
    patch.start_date = null
    patch.completion_date = null
  } else if (status === 'paused') {
    patch.completion_date = null
  }
  await readingRepo.updateBook(bookId, patch)
  if (settingsRef().gamification) {
    const wasCompleted = book.status === 'completed'
    await syncBookCompletion(bookId, { status, title: book.title })
    if (status === 'completed' && !wasCompleted) {
      uiRef().notify('You finished a book! 📚', 'success', 3000)
    }
    await evaluateAchievements()
  }
  uiRef().notify('Reading status updated')
  uiRef().bump()
  return readingRepo.getBook(bookId)
}

export async function toggleBookFavorite(bookId, favorite) {
  await readingRepo.setBookFavorite(bookId, favorite)
  uiRef().bump()
}

export async function deleteBookById(bookId) {
  try {
    const logs = await readingRepo.getReadingLogs(bookId, 1000)
    for (const log of logs || []) {
      await revokeActivity({
        activityType: 'reading_logged',
        sourceType: 'reading_log',
        sourceId: log.id
      })
    }
  } catch {
    // Best-effort activity cleanup.
  }
  await revokeActivity({
    activityType: 'book_completed',
    sourceType: 'book',
    sourceId: bookId
  })
  await readingRepo.deleteBook(bookId)
  uiRef().notify('Book removed from your shelf', 'info')
  uiRef().bump()
}

export async function deleteReadingLog(logId) {
  await readingRepo.deleteReadingLog(logId)
  await revokeActivity({
    activityType: 'reading_logged',
    sourceType: 'reading_log',
    sourceId: logId
  })
  uiRef().bump()
}

export async function getReadingGoal() {
  const goal = Number(await getSetting('reading_goal', 12))
  return Number.isFinite(goal) && goal > 0 ? goal : 12
}

export async function saveReadingGoal(value) {
  const goal = Math.max(1, Math.round(Number(value) || 1))
  await setSetting('reading_goal', goal)
  uiRef().notify('Reading goal updated')
  uiRef().bump()
  return goal
}
