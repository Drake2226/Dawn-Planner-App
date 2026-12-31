import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const ENTRY_COLUMNS = ['gratitude_text', 'category_id', 'entry_date']
const CATEGORY_COLUMNS = ['name', 'color', 'icon', 'is_default']

// ---------- Categories ----------

export async function listGratitudeCategories() {
  return query('SELECT * FROM gratitude_categories ORDER BY is_default DESC, name ASC')
}

export async function getGratitudeCategory(id) {
  const rows = await query('SELECT * FROM gratitude_categories WHERE id = ?', [id])
  return rows[0] || null
}

export async function createGratitudeCategory(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO gratitude_categories (name, color, icon, is_default, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.name, data.color || '#FFE8A8', data.icon || 'heart', data.is_default ? 1 : 0, now, now]
  )
}

export async function updateGratitudeCategory(id, data) {
  const copy = { ...data }
  await updateById('gratitude_categories', CATEGORY_COLUMNS, id, copy)
}

export async function deleteGratitudeCategory(id) {
  await run('DELETE FROM gratitude_categories WHERE id = ?', [id])
}

export async function categoryUsage() {
  return query(
    `SELECT c.id, c.name, c.color, c.icon, COUNT(g.id) AS total
     FROM gratitude_categories c
     LEFT JOIN gratitude_entries g ON g.category_id = c.id
     GROUP BY c.id
     ORDER BY total DESC, c.name ASC`
  )
}

// ---------- Entries ----------

const ENTRY_SELECT = `
  SELECT g.*, j.title AS entry_title, j.content AS entry_content, j.mood AS entry_mood,
         j.tags AS entry_tags, j.is_favorite AS entry_is_favorite, j.entry_type AS entry_type,
         c.name AS category_name, c.color AS category_color, c.icon AS category_icon
  FROM gratitude_entries g
  JOIN journal_entries j ON j.id = g.journal_entry_id
  LEFT JOIN gratitude_categories c ON c.id = g.category_id
`

function buildEntryFilter({ date = '', startDate = '', endDate = '', categoryId = null, search = '', favoritesOnly = false } = {}) {
  const where = ['1 = 1']
  const values = []
  if (date) {
    where.push('g.entry_date = ?')
    values.push(date)
  }
  if (startDate) {
    where.push('g.entry_date >= ?')
    values.push(startDate)
  }
  if (endDate) {
    where.push('g.entry_date <= ?')
    values.push(endDate)
  }
  if (categoryId) {
    where.push('g.category_id = ?')
    values.push(categoryId)
  }
  if (favoritesOnly) where.push('j.is_favorite = 1')
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    where.push('(LOWER(g.gratitude_text) LIKE ? OR LOWER(COALESCE(c.name, \'\')) LIKE ? OR LOWER(j.tags) LIKE ?)')
    values.push(like, like, like)
  }
  return { clause: where.join(' AND '), values }
}

export async function listGratitudeEntries(filters = {}) {
  const { clause, values } = buildEntryFilter(filters)
  const limit = Math.max(1, Number(filters.limit) || 200)
  return query(
    `${ENTRY_SELECT} WHERE ${clause} ORDER BY g.entry_date DESC, g.id DESC LIMIT ?`,
    [...values, limit]
  )
}

export async function countGratitudeEntries(filters = {}) {
  const { clause, values } = buildEntryFilter(filters)
  const rows = await query(
    `SELECT COUNT(*) AS total FROM gratitude_entries g
     JOIN journal_entries j ON j.id = g.journal_entry_id
     LEFT JOIN gratitude_categories c ON c.id = g.category_id
     WHERE ${clause}`,
    values
  )
  return Number(rows[0]?.total ?? 0)
}

export async function getGratitudeEntry(id) {
  const rows = await query(`${ENTRY_SELECT} WHERE g.id = ?`, [id])
  return rows[0] || null
}

export async function getGratitudeEntryByJournalId(journalEntryId) {
  const rows = await query(`${ENTRY_SELECT} WHERE g.journal_entry_id = ?`, [journalEntryId])
  return rows[0] || null
}

export async function createGratitudeEntry(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO gratitude_entries (journal_entry_id, gratitude_text, category_id, entry_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.journal_entry_id, data.gratitude_text, data.category_id ?? null, data.entry_date, now, now]
  )
}

export async function updateGratitudeEntry(id, data) {
  const copy = { ...data }
  await updateById('gratitude_entries', ENTRY_COLUMNS, id, copy)
}

export async function deleteGratitudeEntry(id) {
  await run('DELETE FROM gratitude_entries WHERE id = ?', [id])
}

export async function listGratitudeDates() {
  const rows = await query('SELECT DISTINCT entry_date FROM gratitude_entries ORDER BY entry_date ASC')
  return rows.map(row => row.entry_date)
}

export async function countGratitudeEntriesOnDate(date) {
  const rows = await query('SELECT COUNT(*) AS total FROM gratitude_entries WHERE entry_date = ?', [date])
  return Number(rows[0]?.total ?? 0)
}

export async function monthlyGratitudeActivity(startMonth, endMonth) {
  return query(
    `SELECT substr(entry_date, 1, 7) AS month, COUNT(*) AS total
     FROM gratitude_entries WHERE entry_date >= ? AND entry_date <= ?
     GROUP BY month ORDER BY month ASC`,
    [`${startMonth}-01`, `${endMonth}-31`]
  )
}

export async function totalGratitudeCount() {
  const rows = await query('SELECT COUNT(*) AS total FROM gratitude_entries')
  return Number(rows[0]?.total ?? 0)
}
