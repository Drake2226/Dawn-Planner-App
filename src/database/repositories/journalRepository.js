import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const JOURNAL_COLUMNS = ['title', 'content', 'entry_date', 'category', 'tags', 'mood', 'is_favorite']

function buildJournalFilter({ favoritesOnly = false, category = '', search = '', date = '' } = {}) {
  const where = ['1 = 1']
  const values = []
  if (favoritesOnly) where.push('is_favorite = 1')
  if (category) {
    where.push('category = ?')
    values.push(category)
  }
  if (date) {
    where.push('entry_date = ?')
    values.push(date)
  }
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    where.push('(LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags) LIKE ? OR LOWER(category) LIKE ?)')
    values.push(like, like, like, like)
  }
  return { clause: where.join(' AND '), values }
}

export async function listJournalEntries(options = {}) {
  const limit = Math.max(1, Number(options.limit) || 20)
  const offset = Math.max(0, Number(options.offset) || 0)
  const { clause, values } = buildJournalFilter(options)
  return query(
    `SELECT * FROM journal_entries WHERE ${clause}
     ORDER BY entry_date DESC, id DESC LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  )
}

export async function listJournalEntriesInRange(startDate, endDate) {
  return query(
    'SELECT * FROM journal_entries WHERE entry_date >= ? AND entry_date <= ? ORDER BY entry_date ASC, id ASC',
    [startDate, endDate]
  )
}

export async function listMoodsInRange(startDate, endDate) {
  return query('SELECT * FROM mood_logs WHERE log_date >= ? AND log_date <= ? ORDER BY log_date ASC', [startDate, endDate])
}

export async function countJournalEntries(options = {}) {
  const { clause, values } = buildJournalFilter(options)
  const rows = await query(`SELECT COUNT(*) AS total FROM journal_entries WHERE ${clause}`, values)
  return Number(rows[0]?.total ?? 0)
}

export async function getJournalEntry(id) {
  const rows = await query('SELECT * FROM journal_entries WHERE id = ?', [id])
  return rows[0] || null
}

export async function getJournalEntriesByDate(date) {
  return query('SELECT * FROM journal_entries WHERE entry_date = ? ORDER BY id DESC', [date])
}

export async function countJournalEntriesOnDate(date) {
  const rows = await query('SELECT COUNT(*) AS total FROM journal_entries WHERE entry_date = ?', [date])
  return Number(rows[0]?.total ?? 0)
}

export async function createJournalEntry(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO journal_entries (title, content, entry_date, category, tags, mood, is_favorite, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title, data.content ?? '', data.entry_date, data.category ?? 'Daily', data.tags ?? '',
      data.mood ?? null, data.is_favorite ? 1 : 0, now, now
    ]
  )
}

export async function updateJournalEntry(id, data) {
  const copy = { ...data }
  if (copy.is_favorite !== undefined) copy.is_favorite = copy.is_favorite ? 1 : 0
  await updateById('journal_entries', JOURNAL_COLUMNS, id, copy)
}

export async function deleteJournalEntry(id) {
  await run('DELETE FROM journal_entries WHERE id = ?', [id])
}

export async function setJournalFavorite(id, favorite) {
  await updateById('journal_entries', ['is_favorite'], id, { is_favorite: favorite ? 1 : 0 })
}

export async function upsertMood(mood, note, date) {
  const now = nowISO()
  await run(
    `INSERT INTO mood_logs (mood, note, log_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(log_date) DO UPDATE SET mood = excluded.mood, note = excluded.note, updated_at = excluded.updated_at`,
    [mood, note ?? '', date, now, now]
  )
  return getMoodByDate(date)
}

export async function getMoodByDate(date) {
  const rows = await query('SELECT * FROM mood_logs WHERE log_date = ?', [date])
  return rows[0] || null
}

export async function listMoods(limit = 60) {
  return query('SELECT * FROM mood_logs ORDER BY log_date DESC LIMIT ?', [limit])
}

export async function deleteMoodByDate(date) {
  await run('DELETE FROM mood_logs WHERE log_date = ?', [date])
}

export async function searchJournalEntries(term, limit = 30) {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM journal_entries
     WHERE LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags) LIKE ? OR LOWER(category) LIKE ?
     ORDER BY entry_date DESC LIMIT ?`,
    [like, like, like, like, limit]
  )
}

export async function countAllJournalEntries() {
  const rows = await query('SELECT COUNT(*) AS total FROM journal_entries')
  return Number(rows[0]?.total ?? 0)
}
