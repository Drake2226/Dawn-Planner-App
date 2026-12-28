import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const BOOK_COLUMNS = [
  'title', 'author', 'cover', 'total_pages', 'current_page', 'status', 'start_date',
  'completion_date', 'notes', 'is_favorite', 'shelf'
]

function buildBookFilter({ shelf = '', status = '', favoritesOnly = false, search = '' } = {}) {
  const where = ['1 = 1']
  const values = []
  if (shelf) {
    where.push('shelf = ?')
    values.push(shelf)
  }
  if (status) {
    where.push('status = ?')
    values.push(status)
  }
  if (favoritesOnly) where.push('is_favorite = 1')
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    where.push('(LOWER(title) LIKE ? OR LOWER(author) LIKE ? OR LOWER(notes) LIKE ?)')
    values.push(like, like, like)
  }
  return { clause: where.join(' AND '), values }
}

export async function listBooks(options = {}) {
  const limit = Math.max(1, Number(options.limit) || 100)
  const offset = Math.max(0, Number(options.offset) || 0)
  const { clause, values } = buildBookFilter(options)
  return query(
    `SELECT * FROM books WHERE ${clause}
     ORDER BY is_favorite DESC, updated_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  )
}

export async function countBooks(options = {}) {
  const { clause, values } = buildBookFilter(options)
  const rows = await query(`SELECT COUNT(*) AS total FROM books WHERE ${clause}`, values)
  return Number(rows[0]?.total ?? 0)
}

export async function getBook(id) {
  const rows = await query('SELECT * FROM books WHERE id = ?', [id])
  return rows[0] || null
}

export async function createBook(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO books (
      title, author, cover, total_pages, current_page, status, start_date, completion_date, notes,
      is_favorite, shelf, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title, data.author ?? '', data.cover ?? '', Math.max(0, Number(data.total_pages) || 0),
      Math.max(0, Number(data.current_page) || 0), data.status ?? 'want_to_read', data.start_date ?? null,
      data.completion_date ?? null, data.notes ?? '', data.is_favorite ? 1 : 0, data.shelf ?? 'Uncategorized', now, now
    ]
  )
}

export async function updateBook(id, data) {
  const copy = { ...data }
  if (copy.is_favorite !== undefined) copy.is_favorite = copy.is_favorite ? 1 : 0
  await updateById('books', BOOK_COLUMNS, id, copy)
}

export async function deleteBook(id) {
  await run('DELETE FROM books WHERE id = ?', [id])
}

export async function setBookFavorite(id, favorite) {
  await updateById('books', ['is_favorite'], id, { is_favorite: favorite ? 1 : 0 })
}

export async function getReadingLogs(bookId, limit = 50) {
  return query('SELECT * FROM reading_logs WHERE book_id = ? ORDER BY log_date DESC, id DESC LIMIT ?', [bookId, limit])
}

export async function getAllReadingLogs() {
  return query('SELECT * FROM reading_logs ORDER BY log_date ASC, id ASC')
}

export async function addReadingLog(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO reading_logs (book_id, pages_read, current_page, log_date, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.book_id, Number(data.pages_read) || 0, Number(data.current_page) || 0, data.log_date, data.note ?? '', now]
  )
}

export async function deleteReadingLog(id) {
  await run('DELETE FROM reading_logs WHERE id = ?', [id])
}

export async function searchBooks(term, limit = 30) {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM books WHERE LOWER(title) LIKE ? OR LOWER(author) LIKE ? OR LOWER(notes) LIKE ? OR LOWER(shelf) LIKE ?
     ORDER BY updated_at DESC LIMIT ?`,
    [like, like, like, like, limit]
  )
}

export async function countCompletedBooks() {
  const rows = await query(`SELECT COUNT(*) AS total FROM books WHERE status = 'completed'`)
  return Number(rows[0]?.total ?? 0)
}
