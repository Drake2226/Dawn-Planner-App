import { DatabaseSync } from 'node:sqlite'
import {
  CALENDAR_BATCH7_INDEX_STATEMENTS,
  CALENDAR_BATCH7_STATEMENTS
} from '../../../src/database/schema/calendarBatch7Schema.js'
import { formatLocalDateTime } from '../../../src/utils/calendar/time.js'

export const localDT = (month, day, hour, minute = 0, year = 2025) =>
  formatLocalDateTime(new Date(year, month - 1, day, hour, minute, 0))
export const NOW = new Date(2025, 1, 10, 12, 0, 0)
export const NOW_ISO = NOW.toISOString()

export function createCalendarAdapter(db) {
  const adapter = {
    async query(sql, params = []) {
      return db.prepare(sql).all(...params)
    },
    async run(sql, params = []) {
      const info = db.prepare(sql).run(...params)
      return { changes: Number(info.changes || 0), lastInsertRowid: Number(info.lastInsertRowid || 0) }
    },
    async insert(sql, params = []) {
      const info = db.prepare(sql).run(...params)
      return Number(info.lastInsertRowid || 0)
    },
    async transaction(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = await fn(adapter)
        db.exec('COMMIT')
        return result
      } catch (error) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failures so the original error is surfaced.
        }
        throw error
      }
    }
  }
  return adapter
}

export function createCalendarTestDb({ file = ':memory:', nowISO = NOW_ISO } = {}) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    category TEXT NOT NULL DEFAULT 'Personal',
    color TEXT NOT NULL DEFAULT '#C9E1FA',
    recurrence TEXT NOT NULL DEFAULT 'none',
    reminder_minutes INTEGER NOT NULL DEFAULT 15,
    location TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'local',
    external_calendar_id INTEGER,
    external_event_id TEXT,
    external_uid TEXT NOT NULL DEFAULT '',
    external_etag TEXT NOT NULL DEFAULT '',
    external_updated_at TEXT,
    external_rrule TEXT NOT NULL DEFAULT '',
    sync_status TEXT NOT NULL DEFAULT 'local',
    is_read_only INTEGER NOT NULL DEFAULT 0,
    timezone TEXT NOT NULL DEFAULT '',
    last_synced_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    due_date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    start_at TEXT,
    end_at TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    category TEXT NOT NULL DEFAULT 'Personal',
    color TEXT NOT NULL DEFAULT '#FFC9B5',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS task_time_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'planned',
    color TEXT NOT NULL DEFAULT '#C9E1FA',
    recurrence_rule TEXT NOT NULL DEFAULT 'none',
    actual_duration_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  for (const statement of CALENDAR_BATCH7_STATEMENTS) db.exec(statement)
  for (const statement of CALENDAR_BATCH7_INDEX_STATEMENTS) db.exec(statement)
  return db
}

export function all(db, sql, params = []) {
  return db.prepare(sql).all(...params)
}

export function get(db, sql, params = []) {
  return db.prepare(sql).get(...params)
}

export function count(db, table, where = '', params = []) {
  const row = db.prepare(`SELECT COUNT(*) AS total FROM ${table} ${where}`).get(...params)
  return Number(row?.total || 0)
}

export function insertLocalEvent(db, data = {}) {
  const now = data.nowISO || NOW_ISO
  const info = db.prepare(
    `INSERT INTO events
      (title, description, start_at, end_at, all_day, category, color, recurrence, reminder_minutes, location,
       source, external_calendar_id, external_event_id, external_uid, external_etag, external_updated_at,
       external_rrule, sync_status, is_read_only, timezone, last_synced_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    data.title || 'Event',
    data.description || '',
    data.start_at,
    data.end_at,
    data.all_day ? 1 : 0,
    data.category || 'Personal',
    data.color || '#C9E1FA',
    data.recurrence || 'none',
    data.reminder_minutes ?? 15,
    data.location || '',
    data.source || 'local',
    data.external_calendar_id ?? null,
    data.external_event_id ?? null,
    data.external_uid || '',
    data.external_etag || '',
    data.external_updated_at ?? null,
    data.external_rrule || '',
    data.sync_status || 'local',
    data.is_read_only ? 1 : 0,
    data.timezone || '',
    data.last_synced_at ?? null,
    data.created_at || now,
    data.updated_at || now
  )
  return Number(info.lastInsertRowid)
}

export function insertTask(db, data = {}) {
  const now = data.nowISO || NOW_ISO
  const info = db.prepare(
    `INSERT INTO tasks (title, description, due_date, start_time, end_time, start_at, end_at, priority, category, color, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    data.title || 'Task',
    data.description || '',
    data.due_date,
    data.start_time ?? null,
    data.end_time ?? null,
    data.start_at ?? null,
    data.end_at ?? null,
    data.priority || 'medium',
    data.category || 'Personal',
    data.color || '#FFC9B5',
    data.status || 'pending',
    now,
    now
  )
  return Number(info.lastInsertRowid)
}

export function insertBlock(db, data = {}) {
  const now = data.nowISO || NOW_ISO
  const info = db.prepare(
    `INSERT INTO task_time_blocks (task_id, title, description, start_at, end_at, timezone, status, color, recurrence_rule, actual_duration_seconds, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    data.task_id ?? null,
    data.title || 'Block',
    data.description || '',
    data.start_at,
    data.end_at,
    data.timezone || '',
    data.status || 'planned',
    data.color || '#C9E1FA',
    data.recurrence_rule || 'none',
    data.actual_duration_seconds || 0,
    now,
    now
  )
  return Number(info.lastInsertRowid)
}
