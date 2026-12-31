import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const JOURNAL_COLUMNS = [
  'title', 'content', 'entry_date', 'category', 'tags', 'mood', 'mood_intensity', 'is_favorite',
  'entry_type', 'location'
]
const ATTACHMENT_COLUMNS = [
  'attachment_type', 'file_path', 'thumb_path', 'mime_type', 'file_size', 'duration_seconds',
  'original_name', 'metadata'
]

function buildJournalFilter({
  favoritesOnly = false,
  category = '',
  search = '',
  date = '',
  startDate = '',
  endDate = '',
  entryType = '',
  mood = '',
  tag = ''
} = {}) {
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
  if (startDate) {
    where.push('entry_date >= ?')
    values.push(startDate)
  }
  if (endDate) {
    where.push('entry_date <= ?')
    values.push(endDate)
  }
  if (entryType) {
    where.push('entry_type = ?')
    values.push(entryType)
  }
  if (mood) {
    where.push('mood = ?')
    values.push(mood)
  }
  if (tag) {
    where.push('LOWER(tags) LIKE ?')
    values.push(`%${String(tag).trim().toLowerCase()}%`)
  }
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    where.push(`(LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags) LIKE ? OR LOWER(category) LIKE ?
      OR EXISTS (
        SELECT 1 FROM journal_attachments a
        WHERE a.journal_entry_id = journal_entries.id
          AND (LOWER(a.metadata) LIKE ? OR LOWER(a.original_name) LIKE ?)
      ))`)
    values.push(like, like, like, like, like, like)
  }
  return { clause: where.join(' AND '), values }
}

export async function listJournalEntries(options = {}) {
  const limit = Math.max(1, Number(options.limit) || 20)
  const offset = Math.max(0, Number(options.offset) || 0)
  const { clause, values } = buildJournalFilter(options)
  const order = options.sort === 'oldest' ? 'ASC' : 'DESC'
  return query(
    `SELECT * FROM journal_entries WHERE ${clause}
     ORDER BY entry_date ${order}, id ${order} LIMIT ? OFFSET ?`,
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
    `INSERT INTO journal_entries
      (title, content, entry_date, category, tags, mood, mood_intensity, is_favorite, entry_type, location, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title, data.content ?? '', data.entry_date, data.category ?? 'Daily', data.tags ?? '',
      data.mood ?? null, data.mood_intensity ?? null, data.is_favorite ? 1 : 0,
      data.entry_type || 'text', data.location ?? '', now, now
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

export async function upsertMood(mood, note, date, intensity = null) {
  const now = nowISO()
  const existing = await getMoodByDate(date)
  let nextIntensity = null
  if (intensity !== null && intensity !== undefined && intensity !== '') {
    nextIntensity = Number(intensity)
  } else if (existing && existing.mood === mood) {
    nextIntensity = existing.intensity ?? null
  }
  await run(
    `INSERT INTO mood_logs (mood, note, log_date, intensity, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(log_date) DO UPDATE SET
       mood = excluded.mood, note = excluded.note, intensity = excluded.intensity, updated_at = excluded.updated_at`,
    [mood, note ?? '', date, nextIntensity, now, now]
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
       OR EXISTS (
         SELECT 1 FROM journal_attachments a
         WHERE a.journal_entry_id = journal_entries.id
           AND (LOWER(a.metadata) LIKE ? OR LOWER(a.original_name) LIKE ?)
       )
     ORDER BY entry_date DESC LIMIT ?`,
    [like, like, like, like, like, like, limit]
  )
}

export async function countAllJournalEntries() {
  const rows = await query('SELECT COUNT(*) AS total FROM journal_entries')
  return Number(rows[0]?.total ?? 0)
}

export async function listJournalDates() {
  const rows = await query('SELECT DISTINCT entry_date FROM journal_entries ORDER BY entry_date ASC')
  return rows.map(row => row.entry_date)
}

export async function countJournalEntriesByType() {
  return query('SELECT entry_type, COUNT(*) AS total FROM journal_entries GROUP BY entry_type')
}

// ---------- Attachments ----------

export async function listAttachmentsForEntry(entryId) {
  return query('SELECT * FROM journal_attachments WHERE journal_entry_id = ? ORDER BY id ASC', [entryId])
}

export async function getAttachment(id) {
  const rows = await query('SELECT * FROM journal_attachments WHERE id = ?', [id])
  return rows[0] || null
}

export async function createAttachment(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO journal_attachments
      (journal_entry_id, attachment_type, file_path, thumb_path, mime_type, file_size, duration_seconds,
       original_name, metadata, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.journal_entry_id,
      data.attachment_type,
      data.file_path,
      data.thumb_path ?? '',
      data.mime_type ?? '',
      Math.max(0, Math.round(Number(data.file_size) || 0)),
      Math.max(0, Number(data.duration_seconds) || 0),
      data.original_name ?? '',
      data.metadata ?? '{}',
      now,
      now
    ]
  )
}

export async function updateAttachment(id, data) {
  const copy = { ...data }
  await updateById('journal_attachments', ATTACHMENT_COLUMNS, id, copy)
}

export async function deleteAttachment(id) {
  await run('DELETE FROM journal_attachments WHERE id = ?', [id])
}

export async function listAttachmentsWithEntries(type = '', options = {}) {
  const limit = Math.max(1, Number(options.limit) || 200)
  const where = ['1 = 1']
  const values = []
  if (type) {
    where.push('a.attachment_type = ?')
    values.push(type)
  }
  if (options.entryId) {
    where.push('a.journal_entry_id = ?')
    values.push(options.entryId)
  }
  return query(
    `SELECT a.*, e.title AS entry_title, e.content AS entry_content, e.entry_date, e.category AS entry_category,
            e.tags AS entry_tags, e.mood AS entry_mood, e.mood_intensity AS entry_mood_intensity,
            e.is_favorite AS entry_is_favorite, e.entry_type AS entry_type, e.location AS entry_location
     FROM journal_attachments a
     JOIN journal_entries e ON e.id = a.journal_entry_id
     WHERE ${where.join(' AND ')}
     ORDER BY e.entry_date DESC, a.id DESC LIMIT ?`,
    [...values, limit]
  )
}

export async function listAttachmentsInRange(startDate, endDate, type = 'photo') {
  return query(
    `SELECT a.*, e.title AS entry_title, e.content AS entry_content, e.entry_date, e.mood AS entry_mood,
            e.tags AS entry_tags, e.is_favorite AS entry_is_favorite, e.entry_type AS entry_type
     FROM journal_attachments a
     JOIN journal_entries e ON e.id = a.journal_entry_id
     WHERE a.attachment_type = ? AND e.entry_date >= ? AND e.entry_date <= ?
     ORDER BY e.entry_date ASC, a.id ASC`,
    [type, startDate, endDate]
  )
}

export async function countAttachments(type = '') {
  const where = type ? 'WHERE attachment_type = ?' : ''
  const rows = await query(`SELECT COUNT(*) AS total FROM journal_attachments ${where}`, type ? [type] : [])
  return Number(rows[0]?.total ?? 0)
}

export async function sumAttachmentBytes(type = '') {
  const where = type ? 'WHERE attachment_type = ?' : ''
  const rows = await query(`SELECT COALESCE(SUM(file_size), 0) AS bytes FROM journal_attachments ${where}`, type ? [type] : [])
  return Number(rows[0]?.bytes ?? 0)
}
