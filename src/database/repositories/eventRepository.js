import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const EVENT_COLUMNS = [
  'title', 'description', 'start_at', 'end_at', 'all_day', 'category', 'color', 'recurrence',
  'reminder_minutes', 'location'
]

export async function listAllEvents() {
  return query('SELECT * FROM events ORDER BY start_at ASC, id ASC')
}

export async function getEvent(id) {
  const rows = await query('SELECT * FROM events WHERE id = ?', [id])
  return rows[0] || null
}

export async function createEvent(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO events (
      title, description, start_at, end_at, all_day, category, color, recurrence, reminder_minutes,
      location, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title, data.description ?? '', data.start_at, data.end_at, data.all_day ? 1 : 0,
      data.category ?? 'Personal', data.color ?? '#C9E1FA', data.recurrence ?? 'none',
      Number(data.reminder_minutes ?? 15), data.location ?? '', now, now
    ]
  )
}

export async function updateEvent(id, data) {
  await updateById('events', EVENT_COLUMNS, id, data)
}

export async function deleteEvent(id) {
  await run('DELETE FROM events WHERE id = ?', [id])
}

export async function searchEvents(term, limit = 30) {
  const like = `%${String(term || '').trim().toLowerCase()}%`
  return query(
    `SELECT * FROM events
     WHERE LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(location) LIKE ? OR LOWER(category) LIKE ?
     ORDER BY start_at DESC LIMIT ?`,
    [like, like, like, like, limit]
  )
}
