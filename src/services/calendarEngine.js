// Database-backed calendar engine for Batch 7. Accepts an injected adapter
// ({ query, run, insert, transaction }) so the same code runs against the
// Capacitor SQLite connection in the app and node:sqlite in tests. No Vue,
// Pinia or app-alias imports belong in this file.

import {
  clampRadius,
  evaluateGeofence,
  validateCoordinates,
  validateLocationReminderInput,
  DEFAULT_RADIUS_M,
  DEFAULT_COOLDOWN_SECONDS
} from '../utils/calendar/geofence.js'
import { localDateOf } from '../utils/calendar/time.js'

const PROVIDERS = ['google', 'microsoft', 'apple', 'ics']
const AUTH_STATUSES = ['connected', 'needs_reauth', 'revoked', 'disconnected']
const SYNC_STATUSES = ['never', 'running', 'success', 'partial', 'error', 'offline']
const SYNC_DIRECTIONS = ['read', 'write', 'two_way']
const LOCATION_KINDS = ['home', 'work', 'school', 'supermarket', 'gym', 'custom']

const ACCOUNT_COLUMNS = [
  'provider', 'provider_account_id', 'email', 'display_name', 'access_token', 'refresh_token',
  'token_expires_at', 'scopes', 'auth_status', 'sync_enabled', 'sync_cursor', 'feed_url',
  'last_sync_at', 'last_success_at', 'last_sync_status', 'last_sync_error'
]
const CALENDAR_COLUMNS = [
  'name', 'description', 'color', 'timezone', 'is_primary', 'sync_enabled', 'visible',
  'sync_direction', 'can_write', 'sync_token', 'last_synced_at'
]
const EVENT_COLUMNS = [
  'title', 'description', 'start_at', 'end_at', 'all_day', 'category', 'color', 'recurrence',
  'reminder_minutes', 'location', 'source', 'external_calendar_id', 'external_event_id',
  'external_uid', 'external_etag', 'external_updated_at', 'external_rrule', 'sync_status',
  'is_read_only', 'timezone', 'last_synced_at'
]
const SAVED_LOCATION_COLUMNS = ['name', 'kind', 'address', 'latitude', 'longitude', 'radius_m', 'color', 'last_used_at']
const LOCATION_REMINDER_COLUMNS = [
  'title', 'body', 'location_id', 'location_name', 'address', 'latitude', 'longitude', 'radius_m',
  'trigger_type', 'linked_type', 'linked_id', 'enabled', 'cooldown_seconds', 'inside_state',
  'last_triggered_at', 'last_entered_at', 'last_exited_at', 'snoozed_until', 'last_notification_id'
]

function toInt(value, fallback = 0) {
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? number : fallback
}

function isoNow(now) {
  const date = now instanceof Date ? now : (now ? new Date(now) : new Date())
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function cleanText(value, max = 200) {
  return String(value ?? '').trim().slice(0, max)
}

function pickDefined(data = {}, columns = []) {
  const patch = {}
  for (const column of columns) {
    if (Object.prototype.hasOwnProperty.call(data, column) && data[column] !== undefined) {
      patch[column] = data[column]
    }
  }
  return patch
}

function boolInt(value, fallback = 0) {
  if (value === undefined || value === null) return fallback
  return value ? 1 : 0
}

async function updateRow(tx, table, id, patch, nowISO) {
  const keys = Object.keys(patch)
  if (!keys.length) return 0
  const assignments = keys.map(key => `${key} = ?`).join(', ')
  const values = keys.map(key => patch[key])
  const result = await tx.run(
    `UPDATE ${table} SET ${assignments}, updated_at = ? WHERE id = ?`,
    [...values, nowISO, id]
  )
  return result.changes
}

// ---------- External calendar accounts ----------

export async function listAccounts(adapter) {
  return adapter.query('SELECT * FROM external_calendar_accounts ORDER BY id ASC')
}

export async function getAccount(adapter, id) {
  const rows = await adapter.query('SELECT * FROM external_calendar_accounts WHERE id = ?', [id])
  return rows[0] || null
}

export async function createAccount(adapter, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const provider = String(data.provider || '').toLowerCase()
  if (!PROVIDERS.includes(provider)) throw new Error('Choose a supported calendar provider.')
  const feedUrl = cleanText(data.feed_url, 500)
  if (provider === 'ics' && !/^https?:\/\//i.test(feedUrl)) {
    throw new Error('Enter a valid ICS feed URL starting with http:// or https://.')
  }
  const authStatus = AUTH_STATUSES.includes(data.auth_status) ? data.auth_status : 'connected'
  return adapter.transaction(async tx => {
    const id = await tx.insert(
      `INSERT INTO external_calendar_accounts
        (provider, provider_account_id, email, display_name, access_token, refresh_token, token_expires_at,
         scopes, auth_status, sync_enabled, sync_cursor, feed_url, last_sync_status, last_sync_error,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'never', '', ?, ?)`,
      [
        provider,
        cleanText(data.provider_account_id, 160),
        cleanText(data.email, 200),
        cleanText(data.display_name || data.email || provider, 160),
        String(data.access_token || ''),
        String(data.refresh_token || ''),
        data.token_expires_at || null,
        cleanText(data.scopes, 500),
        authStatus,
        data.sync_enabled === false ? 0 : 1,
        cleanText(data.sync_cursor, 2000),
        feedUrl,
        nowISO,
        nowISO
      ]
    )
    const rows = await tx.query('SELECT * FROM external_calendar_accounts WHERE id = ?', [id])
    return rows[0]
  })
}

export async function updateAccount(adapter, id, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const patch = pickDefined(data, ACCOUNT_COLUMNS)
  if (patch.provider !== undefined) {
    patch.provider = String(patch.provider).toLowerCase()
    if (!PROVIDERS.includes(patch.provider)) throw new Error('Choose a supported calendar provider.')
  }
  if (patch.auth_status !== undefined && !AUTH_STATUSES.includes(patch.auth_status)) {
    throw new Error('Unsupported authentication status.')
  }
  if (patch.sync_enabled !== undefined) patch.sync_enabled = patch.sync_enabled ? 1 : 0
  if (patch.last_sync_status !== undefined && !SYNC_STATUSES.includes(patch.last_sync_status)) {
    throw new Error('Unsupported sync status.')
  }
  return adapter.transaction(async tx => {
    const existing = await tx.query('SELECT * FROM external_calendar_accounts WHERE id = ?', [id])
    if (!existing.length) throw new Error('Calendar account not found.')
    if (Object.keys(patch).length) await updateRow(tx, 'external_calendar_accounts', Number(id), patch, nowISO)
    const rows = await tx.query('SELECT * FROM external_calendar_accounts WHERE id = ?', [id])
    return rows[0]
  })
}

export async function deleteAccount(adapter, id, { keepEvents = true } = {}) {
  return adapter.transaction(async tx => {
    const accountRows = await tx.query('SELECT * FROM external_calendar_accounts WHERE id = ?', [id])
    if (!accountRows.length) throw new Error('Calendar account not found.')
    const calendars = await tx.query('SELECT id FROM external_calendars WHERE account_id = ?', [id])
    const calendarIds = calendars.map(row => Number(row.id))
    if (calendarIds.length) {
      const placeholders = calendarIds.map(() => '?').join(',')
      if (keepEvents) {
        // Imported events become ordinary local events so nothing is lost.
        await tx.run(
          `UPDATE events
           SET source = 'local', external_calendar_id = NULL, external_event_id = NULL,
               external_etag = '', external_updated_at = NULL, sync_status = 'local',
               is_read_only = 0, last_synced_at = NULL, updated_at = ?
           WHERE external_calendar_id IN (${placeholders})`,
          [isoNow(new Date()), ...calendarIds]
        )
      } else {
        const events = await tx.query(`SELECT id FROM events WHERE external_calendar_id IN (${placeholders})`, calendarIds)
        for (const event of events) {
          await tx.run('DELETE FROM event_recurrence_overrides WHERE event_id = ?', [event.id])
        }
        await tx.run(`DELETE FROM events WHERE external_calendar_id IN (${placeholders})`, calendarIds)
      }
    }
    await tx.run('DELETE FROM external_calendar_accounts WHERE id = ?', [id])
    // Capture returned rows before deleting; the transaction keeps it atomic.
    return { deleted: true, account: accountRows[0], calendarIds }
  })
}

// ---------- External calendars ----------

export async function upsertExternalCalendar(adapter, accountId, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const providerCalendarId = cleanText(data.provider_calendar_id ?? data.providerCalendarId ?? data.id, 300)
  if (!providerCalendarId) throw new Error('Calendar id is required.')
  return adapter.transaction(async tx => {
    const accountRows = await tx.query('SELECT * FROM external_calendar_accounts WHERE id = ?', [accountId])
    if (!accountRows.length) throw new Error('Calendar account not found.')
    const existing = await tx.query(
      'SELECT * FROM external_calendars WHERE account_id = ? AND provider_calendar_id = ?',
      [accountId, providerCalendarId]
    )
    if (existing.length) {
      const patch = pickDefined({
        name: cleanText(data.name ?? data.summary ?? existing[0].name, 160),
        description: cleanText(data.description ?? existing[0].description, 500),
        color: cleanText(data.color ?? data.backgroundColor ?? existing[0].color, 32) || '#C9E1FA',
        timezone: cleanText(data.timezone, 80),
        is_primary: boolInt(data.is_primary ?? data.primary, existing[0].is_primary),
        can_write: boolInt(data.can_write ?? data.writable, existing[0].can_write),
        sync_direction: SYNC_DIRECTIONS.includes(data.sync_direction) ? data.sync_direction : undefined,
        sync_enabled: data.sync_enabled === undefined ? undefined : boolInt(data.sync_enabled),
        visible: data.visible === undefined ? undefined : boolInt(data.visible)
      }, CALENDAR_COLUMNS)
      await updateRow(tx, 'external_calendars', Number(existing[0].id), patch, nowISO)
      const rows = await tx.query('SELECT * FROM external_calendars WHERE id = ?', [existing[0].id])
      return rows[0]
    }
    const canWrite = data.can_write === undefined && data.writable === undefined ? 1 : boolInt(data.can_write ?? data.writable, 1)
    const id = await tx.insert(
      `INSERT INTO external_calendars
        (account_id, provider_calendar_id, name, description, color, timezone, is_primary, sync_enabled,
         visible, sync_direction, can_write, sync_token, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
      [
        Number(accountId),
        providerCalendarId,
        cleanText(data.name ?? data.summary ?? providerCalendarId, 160),
        cleanText(data.description, 500),
        cleanText(data.color ?? data.backgroundColor, 32) || '#C9E1FA',
        cleanText(data.timezone, 80),
        boolInt(data.is_primary ?? data.primary, 0),
        data.sync_enabled === false ? 0 : 1,
        data.visible === false ? 0 : 1,
        SYNC_DIRECTIONS.includes(data.sync_direction) ? data.sync_direction : 'read',
        canWrite,
        nowISO,
        nowISO
      ]
    )
    const rows = await tx.query('SELECT * FROM external_calendars WHERE id = ?', [id])
    return rows[0]
  })
}

export async function listExternalCalendars(adapter, { accountId = null, visibleOnly = false } = {}) {
  const where = []
  const params = []
  if (accountId !== null && accountId !== undefined) {
    where.push('c.account_id = ?')
    params.push(Number(accountId))
  }
  if (visibleOnly) where.push('c.visible = 1')
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return adapter.query(
    `SELECT c.*, a.provider AS account_provider, a.email AS account_email, a.display_name AS account_name,
            a.auth_status AS account_auth_status, a.sync_enabled AS account_sync_enabled
     FROM external_calendars c
     JOIN external_calendar_accounts a ON a.id = c.account_id
     ${clause}
     ORDER BY c.id ASC`,
    params
  )
}

export async function getExternalCalendar(adapter, id) {
  const rows = await adapter.query(
    `SELECT c.*, a.provider AS account_provider, a.email AS account_email, a.display_name AS account_name
     FROM external_calendars c JOIN external_calendar_accounts a ON a.id = c.account_id WHERE c.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function findExternalCalendarByProviderId(adapter, accountId, providerCalendarId) {
  const rows = await adapter.query(
    'SELECT * FROM external_calendars WHERE account_id = ? AND provider_calendar_id = ?',
    [accountId, providerCalendarId]
  )
  return rows[0] || null
}

export async function updateExternalCalendar(adapter, id, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const patch = pickDefined(data, CALENDAR_COLUMNS)
  for (const key of ['is_primary', 'sync_enabled', 'visible', 'can_write']) {
    if (patch[key] !== undefined) patch[key] = patch[key] ? 1 : 0
  }
  if (patch.sync_direction !== undefined && !SYNC_DIRECTIONS.includes(patch.sync_direction)) {
    throw new Error('Unsupported sync direction.')
  }
  return adapter.transaction(async tx => {
    const existing = await tx.query('SELECT * FROM external_calendars WHERE id = ?', [id])
    if (!existing.length) throw new Error('External calendar not found.')
    if (Object.keys(patch).length) await updateRow(tx, 'external_calendars', Number(id), patch, nowISO)
    const rows = await tx.query('SELECT * FROM external_calendars WHERE id = ?', [id])
    return rows[0]
  })
}

export async function setCalendarVisibility(adapter, id, visible, options = {}) {
  return updateExternalCalendar(adapter, id, { visible: Boolean(visible) }, options)
}

// ---------- Sync history, sync conflicts and queue ----------

export async function listSyncHistory(adapter, accountId = null, limit = 30) {
  const rows = accountId
    ? await adapter.query(
        'SELECT * FROM calendar_sync_history WHERE account_id = ? ORDER BY id DESC LIMIT ?',
        [accountId, limit]
      )
    : await adapter.query('SELECT * FROM calendar_sync_history ORDER BY id DESC LIMIT ?', [limit])
  return rows
}

export async function startSyncHistory(adapter, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const id = await adapter.insert(
    `INSERT INTO calendar_sync_history
      (account_id, calendar_id, trigger, direction, status, started_at)
     VALUES (?, ?, ?, ?, 'running', ?)`,
    [
      data.account_id ? Number(data.account_id) : null,
      data.calendar_id ? Number(data.calendar_id) : null,
      cleanText(data.trigger || 'manual', 40),
      cleanText(data.direction || 'two_way', 40),
      nowISO
    ]
  )
  const rows = await adapter.query('SELECT * FROM calendar_sync_history WHERE id = ?', [id])
  return rows[0]
}

export async function finishSyncHistory(adapter, id, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const status = ['success', 'partial', 'error'].includes(data.status) ? data.status : 'success'
  await adapter.run(
    `UPDATE calendar_sync_history
     SET status = ?, imported_count = ?, updated_count = ?, exported_count = ?, deleted_count = ?,
         conflicts_count = ?, error_code = ?, error_message = ?, finished_at = ?
     WHERE id = ?`,
    [
      status,
      toInt(data.imported_count, 0),
      toInt(data.updated_count, 0),
      toInt(data.exported_count, 0),
      toInt(data.deleted_count, 0),
      toInt(data.conflicts_count, 0),
      cleanText(data.error_code, 80),
      cleanText(data.error_message, 500),
      nowISO,
      Number(id)
    ]
  )
  const rows = await adapter.query('SELECT * FROM calendar_sync_history WHERE id = ?', [id])
  return rows[0] || null
}

export async function listSyncConflicts(adapter, { status = null, accountId = null } = {}) {
  const where = []
  const params = []
  if (status) {
    where.push('status = ?')
    params.push(status)
  }
  if (accountId) {
    where.push('account_id = ?')
    params.push(Number(accountId))
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return adapter.query(`SELECT * FROM calendar_sync_conflicts ${clause} ORDER BY id DESC`, params)
}

export async function getSyncConflict(adapter, id) {
  const rows = await adapter.query('SELECT * FROM calendar_sync_conflicts WHERE id = ?', [id])
  return rows[0] || null
}

export async function createSyncConflict(adapter, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const existing = await tx.query(
      `SELECT * FROM calendar_sync_conflicts
       WHERE account_id = ? AND external_event_id = ? AND status = 'open' LIMIT 1`,
      [Number(data.account_id), String(data.external_event_id || '')]
    )
    if (existing.length) {
      await tx.run(
        `UPDATE calendar_sync_conflicts
         SET calendar_id = ?, local_event_id = ?, local_snapshot = ?, remote_snapshot = ?, created_at = ?
         WHERE id = ?`,
        [
          data.calendar_id ? Number(data.calendar_id) : null,
          data.local_event_id ? Number(data.local_event_id) : null,
          typeof data.local_snapshot === 'string' ? data.local_snapshot : JSON.stringify(data.local_snapshot || {}),
          typeof data.remote_snapshot === 'string' ? data.remote_snapshot : JSON.stringify(data.remote_snapshot || {}),
          nowISO,
          existing[0].id
        ]
      )
      const updated = await tx.query('SELECT * FROM calendar_sync_conflicts WHERE id = ?', [existing[0].id])
      return updated[0]
    }
    const id = await tx.insert(
      `INSERT INTO calendar_sync_conflicts
        (account_id, calendar_id, local_event_id, external_event_id, local_snapshot, remote_snapshot, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
      [
        Number(data.account_id),
        data.calendar_id ? Number(data.calendar_id) : null,
        data.local_event_id ? Number(data.local_event_id) : null,
        String(data.external_event_id || ''),
        typeof data.local_snapshot === 'string' ? data.local_snapshot : JSON.stringify(data.local_snapshot || {}),
        typeof data.remote_snapshot === 'string' ? data.remote_snapshot : JSON.stringify(data.remote_snapshot || {}),
        nowISO
      ]
    )
    const rows = await tx.query('SELECT * FROM calendar_sync_conflicts WHERE id = ?', [id])
    return rows[0]
  })
}

export async function resolveSyncConflict(adapter, id, { resolution = '', status = 'resolved_local' } = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const nextStatus = ['resolved_local', 'resolved_remote'].includes(status) ? status : 'resolved_local'
  await adapter.run(
    `UPDATE calendar_sync_conflicts SET status = ?, resolution = ?, resolved_at = ? WHERE id = ?`,
    [nextStatus, cleanText(resolution, 200), nowISO, Number(id)]
  )
  return getSyncConflict(adapter, id)
}

export async function enqueueSyncOperation(adapter, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  if (!['create', 'update', 'delete'].includes(data.action)) throw new Error('Unsupported sync action.')
  const existing = data.event_id
    ? await adapter.query(
        'SELECT * FROM calendar_sync_queue WHERE event_id = ? ORDER BY id ASC',
        [Number(data.event_id)]
      )
    : []
  // Collapse consecutive edits for the same event into one pending operation.
  if (existing.length && data.action !== 'delete') {
    const createRow = existing.find(row => row.action === 'create')
    if (data.action === 'update' && createRow) {
      // A local event that has never been pushed yet only needs one create.
      await adapter.run('UPDATE calendar_sync_queue SET payload = ?, updated_at = ? WHERE id = ?', [
        typeof data.payload === 'string' ? data.payload : JSON.stringify(data.payload || {}),
        nowISO,
        createRow.id
      ])
      const rows = await adapter.query('SELECT * FROM calendar_sync_queue WHERE id = ?', [createRow.id])
      return rows[0]
    }
    for (const row of existing) await adapter.run('DELETE FROM calendar_sync_queue WHERE id = ?', [row.id])
  } else if (existing.length && data.action === 'delete') {
    const createRow = existing.find(row => row.action === 'create')
    if (createRow) {
      await adapter.run('DELETE FROM calendar_sync_queue WHERE id = ?', [createRow.id])
      return { ...createRow, skipped: true, reason: 'never_pushed' }
    }
    for (const row of existing) await adapter.run('DELETE FROM calendar_sync_queue WHERE id = ?', [row.id])
  }
  const id = await adapter.insert(
    `INSERT INTO calendar_sync_queue
      (account_id, calendar_id, event_id, action, external_event_id, payload, attempts, last_error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, '', ?, ?)`,
    [
      data.account_id ? Number(data.account_id) : null,
      data.calendar_id ? Number(data.calendar_id) : null,
      data.event_id ? Number(data.event_id) : null,
      data.action,
      cleanText(data.external_event_id, 300),
      typeof data.payload === 'string' ? data.payload : JSON.stringify(data.payload || {}),
      nowISO,
      nowISO
    ]
  )
  const rows = await adapter.query('SELECT * FROM calendar_sync_queue WHERE id = ?', [id])
  return rows[0]
}

export async function listSyncQueue(adapter, accountId = null, calendarId = null) {
  const where = []
  const params = []
  if (accountId !== null && accountId !== undefined) {
    where.push('account_id = ?')
    params.push(Number(accountId))
  }
  if (calendarId !== null && calendarId !== undefined) {
    where.push('calendar_id = ?')
    params.push(Number(calendarId))
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return adapter.query(`SELECT * FROM calendar_sync_queue ${clause} ORDER BY id ASC`, params)
}

export async function markSyncQueueError(adapter, id, message, options = {}) {
  const nowISO = isoNow(options.now)
  await adapter.run(
    'UPDATE calendar_sync_queue SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?',
    [cleanText(message, 500), nowISO, Number(id)]
  )
  const rows = await adapter.query('SELECT * FROM calendar_sync_queue WHERE id = ?', [id])
  return rows[0] || null
}

export async function removeSyncQueueItem(adapter, id) {
  await adapter.run('DELETE FROM calendar_sync_queue WHERE id = ?', [Number(id)])
}

// ---------- Events and recurrence overrides ----------

export async function listEvents(adapter) {
  return adapter.query('SELECT * FROM events ORDER BY start_at ASC, id ASC')
}

export async function getEventById(adapter, id) {
  const rows = await adapter.query('SELECT * FROM events WHERE id = ?', [id])
  return rows[0] || null
}

export async function findExternalEvent(adapter, calendarId, externalEventId) {
  const rows = await adapter.query(
    'SELECT * FROM events WHERE external_calendar_id = ? AND external_event_id = ? LIMIT 1',
    [Number(calendarId), String(externalEventId)]
  )
  return rows[0] || null
}

export async function insertEvent(adapter, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const id = await adapter.insert(
    `INSERT INTO events
      (title, description, start_at, end_at, all_day, category, color, recurrence, reminder_minutes, location,
       source, external_calendar_id, external_event_id, external_uid, external_etag, external_updated_at,
       external_rrule, sync_status, is_read_only, timezone, last_synced_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cleanText(data.title || 'Untitled event', 140),
      cleanText(data.description, 2000),
      String(data.start_at),
      String(data.end_at),
      boolInt(data.all_day),
      cleanText(data.category || 'Personal', 80) || 'Personal',
      cleanText(data.color, 32) || '#C9E1FA',
      cleanText(data.recurrence || 'none', 20) || 'none',
      toInt(data.reminder_minutes ?? 15, 15),
      cleanText(data.location, 200),
      cleanText(data.source || 'local', 40) || 'local',
      data.external_calendar_id ? Number(data.external_calendar_id) : null,
      data.external_event_id ? String(data.external_event_id) : null,
      cleanText(data.external_uid, 300),
      cleanText(data.external_etag, 300),
      data.external_updated_at || null,
      cleanText(data.external_rrule, 300),
      cleanText(data.sync_status || 'local', 30) || 'local',
      boolInt(data.is_read_only, 0),
      cleanText(data.timezone, 80),
      data.last_synced_at || null,
      nowISO,
      nowISO
    ]
  )
  const rows = await adapter.query('SELECT * FROM events WHERE id = ?', [id])
  return rows[0]
}

export async function updateEvent(adapter, id, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const patch = pickDefined(data, EVENT_COLUMNS)
  if (patch.all_day !== undefined) patch.all_day = boolInt(patch.all_day)
  if (patch.is_read_only !== undefined) patch.is_read_only = boolInt(patch.is_read_only)
  if (patch.reminder_minutes !== undefined) patch.reminder_minutes = toInt(patch.reminder_minutes, 15)
  if (patch.external_calendar_id !== undefined) {
    patch.external_calendar_id = patch.external_calendar_id ? Number(patch.external_calendar_id) : null
  }
  return adapter.transaction(async tx => {
    const existing = await tx.query('SELECT * FROM events WHERE id = ?', [id])
    if (!existing.length) throw new Error('Event not found.')
    if (Object.keys(patch).length) await updateRow(tx, 'events', Number(id), patch, nowISO)
    const rows = await tx.query('SELECT * FROM events WHERE id = ?', [id])
    return rows[0]
  })
}

export async function deleteEventRow(adapter, id) {
  return adapter.transaction(async tx => {
    await tx.run('DELETE FROM event_recurrence_overrides WHERE event_id = ?', [id])
    const result = await tx.run('DELETE FROM events WHERE id = ?', [id])
    return { deleted: result.changes || 0 }
  })
}

export async function listEventOverrides(adapter, eventIds = null) {
  if (Array.isArray(eventIds)) {
    if (!eventIds.length) return []
    const placeholders = eventIds.map(() => '?').join(',')
    return adapter.query(
      `SELECT * FROM event_recurrence_overrides WHERE event_id IN (${placeholders}) ORDER BY event_id, occurrence_date`,
      eventIds.map(Number)
    )
  }
  if (eventIds !== null && eventIds !== undefined) {
    return adapter.query(
      'SELECT * FROM event_recurrence_overrides WHERE event_id = ? ORDER BY occurrence_date',
      [Number(eventIds)]
    )
  }
  return adapter.query('SELECT * FROM event_recurrence_overrides ORDER BY event_id, occurrence_date')
}

export async function replaceEventOverrides(adapter, eventId, overrides = [], options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    await tx.run('DELETE FROM event_recurrence_overrides WHERE event_id = ?', [eventId])
    let count = 0
    for (const override of overrides || []) {
      const date = String(override.occurrence_date ?? override.occurrenceDate ?? '').slice(0, 10)
      if (!date) continue
      await tx.insert(
        `INSERT OR REPLACE INTO event_recurrence_overrides
          (event_id, occurrence_date, is_cancelled, override_start_at, override_end_at, override_title,
           override_description, override_location, external_recurrence_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(eventId),
          date,
          boolInt(override.is_cancelled ?? override.isCancelled),
          override.override_start_at ?? override.overrideStartAt ?? null,
          override.override_end_at ?? override.overrideEndAt ?? null,
          override.override_title ?? override.overrideTitle ?? null,
          override.override_description ?? override.overrideDescription ?? null,
          override.override_location ?? override.overrideLocation ?? null,
          cleanText(override.external_recurrence_id ?? override.externalRecurrenceId, 200),
          nowISO,
          nowISO
        ]
      )
      count += 1
    }
    return { eventId: Number(eventId), count }
  })
}

function fallbackIcsUid(event, index) {
  if (event.uid) return String(event.uid).slice(0, 300)
  const base = `${event.title || 'event'}|${event.start_at || ''}|${index}`
  let hash = 2166136261
  for (let i = 0; i < base.length; i += 1) {
    hash ^= base.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `ics-${(hash >>> 0).toString(16)}@dawnplanner.local`
}

// Imports parsed ICS events into `events`, deduplicating by UID. When a
// calendarId is provided (feed sync), duplicate detection is scoped to that
// calendar; otherwise it is scoped to local ICS imports.
export async function importIcsEvents(adapter, { events = [], source = 'ics', calendarId = null, accountId = null } = {}, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    let calendar = null
    if (calendarId) {
      const rows = await tx.query('SELECT * FROM external_calendars WHERE id = ?', [calendarId])
      calendar = rows[0] || null
      if (!calendar) throw new Error('External calendar not found.')
    }
    let created = 0
    let updated = 0
    const eventIds = []
    for (let index = 0; index < events.length; index += 1) {
      const item = events[index]
      if (!item || !item.start_at || !item.end_at) continue
      const uid = String(item.uid || fallbackIcsUid(item, index)).slice(0, 300)
      const existingRows = calendar
        ? await tx.query(
            'SELECT * FROM events WHERE external_calendar_id = ? AND external_event_id = ? LIMIT 1',
            [Number(calendar.id), uid]
          )
        : await tx.query(
            "SELECT * FROM events WHERE source = ? AND external_uid = ? AND external_calendar_id IS NULL LIMIT 1",
            [String(source), uid]
          )
      const readOnly = calendar ? (cleanText(calendar.sync_direction) === 'read' ? 1 : 0) : 0
      const nowIso = nowISO
      const baseData = {
        title: cleanText(item.title || 'Untitled event', 140),
        description: cleanText(item.description, 2000),
        start_at: item.start_at,
        end_at: item.end_at,
        all_day: boolInt(item.all_day),
        category: cleanText(item.category || (String(source) === 'ics' ? 'Imported' : 'Personal'), 80) || 'Personal',
        color: cleanText(item.color, 32) || '#C9E1FA',
        recurrence: cleanText(item.recurrence || 'none', 20) || 'none',
        reminder_minutes: 15,
        location: cleanText(item.location, 200),
        source: calendar ? String(source) : 'ics',
        external_calendar_id: calendar ? Number(calendar.id) : null,
        external_event_id: calendar ? uid : null,
        external_uid: uid,
        external_etag: cleanText(item.external_etag, 300),
        external_updated_at: item.external_updated_at || null,
        external_rrule: cleanText(item.external_rrule, 300),
        sync_status: calendar ? 'synced' : 'local',
        is_read_only: readOnly,
        timezone: cleanText(item.timezone, 80),
        last_synced_at: calendar ? nowIso : null
      }
      let eventId
      if (existingRows.length) {
        eventId = Number(existingRows[0].id)
        const assignments = Object.keys(baseData).map(key => `${key} = ?`).join(', ')
        await tx.run(
          `UPDATE events SET ${assignments}, updated_at = ? WHERE id = ?`,
          [...Object.values(baseData), nowIso, eventId]
        )
        updated += 1
      } else {
        const keys = Object.keys(baseData)
        const placeholders = keys.map(() => '?').join(', ')
        eventId = await tx.insert(
          `INSERT INTO events (${keys.join(', ')}, created_at, updated_at) VALUES (${placeholders}, ?, ?)`,
          [...Object.values(baseData), nowIso, nowIso]
        )
        created += 1
      }
      eventIds.push(eventId)
      await tx.run('DELETE FROM event_recurrence_overrides WHERE event_id = ?', [eventId])
      for (const override of item.overrides || []) {
        const date = String(override.occurrence_date || '').slice(0, 10)
        if (!date) continue
        await tx.insert(
          `INSERT OR REPLACE INTO event_recurrence_overrides
            (event_id, occurrence_date, is_cancelled, override_start_at, override_end_at, override_title,
             override_description, override_location, external_recurrence_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            eventId,
            date,
            boolInt(override.is_cancelled),
            override.override_start_at ?? null,
            override.override_end_at ?? null,
            override.override_title ?? null,
            override.override_description ?? null,
            override.override_location ?? null,
            cleanText(override.external_recurrence_id, 200),
            nowIso,
            nowIso
          ]
        )
      }
    }
    return { created, updated, skipped: 0, total: created + updated, eventIds }
  })
}

// ---------- Saved locations ----------

function normalizeSavedLocation(data = {}, existing = null) {
  const name = cleanText(data.name ?? existing?.name, 120)
  if (!name) throw new Error('Give this location a name.')
  const coords = validateCoordinates(
    data.latitude ?? existing?.latitude,
    data.longitude ?? existing?.longitude
  )
  const kind = LOCATION_KINDS.includes(data.kind) ? data.kind : (existing?.kind || 'custom')
  const radius = clampRadius(data.radius_m ?? existing?.radius_m ?? DEFAULT_RADIUS_M)
  return {
    name,
    kind,
    address: cleanText(data.address ?? existing?.address, 300),
    latitude: coords.latitude,
    longitude: coords.longitude,
    radius_m: radius,
    color: cleanText(data.color ?? existing?.color, 32) || '#C9E1FA'
  }
}

export async function listSavedLocations(adapter) {
  const rows = await adapter.query(
    `SELECT l.*,
            (SELECT COUNT(*) FROM location_reminders r WHERE r.location_id = l.id) AS reminder_count
     FROM saved_locations l ORDER BY l.kind = 'home' DESC, l.name COLLATE NOCASE ASC`
  )
  return rows.map(row => ({ ...row, reminder_count: Number(row.reminder_count) || 0 }))
}

export async function getSavedLocation(adapter, id) {
  const rows = await adapter.query('SELECT * FROM saved_locations WHERE id = ?', [id])
  return rows[0] || null
}

export async function createSavedLocation(adapter, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const clean = normalizeSavedLocation(data)
  const id = await adapter.insert(
    `INSERT INTO saved_locations (name, kind, address, latitude, longitude, radius_m, color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [clean.name, clean.kind, clean.address, clean.latitude, clean.longitude, clean.radius_m, clean.color, nowISO, nowISO]
  )
  return getSavedLocation(adapter, id)
}

export async function updateSavedLocation(adapter, id, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM saved_locations WHERE id = ?', [id])
    if (!rows.length) throw new Error('Saved location not found.')
    const clean = normalizeSavedLocation(data, rows[0])
    await updateRow(tx, 'saved_locations', Number(id), clean, nowISO)
    if (data.touchLastUsed) {
      await tx.run('UPDATE saved_locations SET last_used_at = ? WHERE id = ?', [nowISO, Number(id)])
    }
    const updated = await tx.query('SELECT * FROM saved_locations WHERE id = ?', [id])
    return updated[0]
  })
}

export async function deleteSavedLocation(adapter, id) {
  return adapter.transaction(async tx => {
    // Reminders keep their snapshot of the location fields.
    await tx.run('UPDATE location_reminders SET location_id = NULL, updated_at = ? WHERE location_id = ?', [
      isoNow(new Date()),
      Number(id)
    ])
    const result = await tx.run('DELETE FROM saved_locations WHERE id = ?', [Number(id)])
    return { deleted: result.changes || 0 }
  })
}

// ---------- Location reminders ----------

async function validateLinkedRecord(tx, linkedType, linkedId) {
  if (!linkedType || !linkedId) return
  if (linkedType === 'event') {
    const rows = await tx.query('SELECT id FROM events WHERE id = ?', [linkedId])
    if (!rows.length) throw new Error('The linked event could not be found.')
  } else if (linkedType === 'task') {
    try {
      const rows = await tx.query('SELECT id FROM tasks WHERE id = ?', [linkedId])
      if (!rows.length) throw new Error('The linked task could not be found.')
    } catch (error) {
      if (/linked task/.test(String(error?.message))) throw error
      // Tasks table may be absent in isolated tests; keep the link as a value.
    }
  }
}

function rowToReminderInput(row = {}, existing = null) {
  return {
    ...(existing || {}),
    ...row,
    title: row.title ?? existing?.title,
    latitude: row.latitude ?? existing?.latitude,
    longitude: row.longitude ?? existing?.longitude,
    radius_m: row.radius_m ?? existing?.radius_m,
    trigger_type: row.trigger_type ?? existing?.trigger_type,
    linked_type: row.linked_type ?? existing?.linked_type,
    linked_id: row.linked_id ?? existing?.linked_id,
    enabled: row.enabled ?? existing?.enabled,
    cooldown_seconds: row.cooldown_seconds ?? existing?.cooldown_seconds
  }
}

export async function listLocationReminders(adapter, filters = {}) {
  const where = []
  const params = []
  if (filters.enabledOnly) where.push('r.enabled = 1')
  if (filters.linkedType) {
    where.push('r.linked_type = ?')
    params.push(String(filters.linkedType))
  }
  if (filters.linkedId !== undefined && filters.linkedId !== null) {
    where.push('r.linked_id = ?')
    params.push(Number(filters.linkedId))
  }
  if (filters.locationId !== undefined && filters.locationId !== null) {
    where.push('r.location_id = ?')
    params.push(Number(filters.locationId))
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return adapter.query(
    `SELECT r.*, l.name AS saved_location_name, l.kind AS saved_location_kind
     FROM location_reminders r LEFT JOIN saved_locations l ON l.id = r.location_id
     ${clause}
     ORDER BY r.enabled DESC, r.title COLLATE NOCASE ASC`,
    params
  )
}

export async function getLocationReminder(adapter, id) {
  const rows = await adapter.query(
    `SELECT r.*, l.name AS saved_location_name, l.kind AS saved_location_kind
     FROM location_reminders r LEFT JOIN saved_locations l ON l.id = r.location_id WHERE r.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function createLocationReminder(adapter, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const clean = validateLocationReminderInput(data)
  return adapter.transaction(async tx => {
    if (clean.location_id) {
      const loc = await tx.query('SELECT * FROM saved_locations WHERE id = ?', [clean.location_id])
      if (!loc.length) throw new Error('Saved location not found.')
      if (!clean.location_name) clean.location_name = loc[0].name
      if (!clean.address) clean.address = loc[0].address || ''
    }
    await validateLinkedRecord(tx, clean.linked_type, clean.linked_id)
    const keys = Object.keys(clean)
    const id = await tx.insert(
      `INSERT INTO location_reminders (${keys.join(', ')}, inside_state, created_at, updated_at)
       VALUES (${keys.map(() => '?').join(', ')}, -1, ?, ?)`,
      [...Object.values(clean), nowISO, nowISO]
    )
    if (clean.location_id) {
      await tx.run('UPDATE saved_locations SET last_used_at = ? WHERE id = ?', [nowISO, clean.location_id])
    }
    const rows = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [id])
    return rows[0]
  })
}

export async function updateLocationReminder(adapter, id, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [id])
    if (!rows.length) throw new Error('Location reminder not found.')
    const existing = rows[0]
    const clean = validateLocationReminderInput(rowToReminderInput(data, existing))
    if (clean.location_id) {
      const loc = await tx.query('SELECT * FROM saved_locations WHERE id = ?', [clean.location_id])
      if (!loc.length) throw new Error('Saved location not found.')
    }
    if (data.linked_type !== undefined || data.linked_id !== undefined) {
      await validateLinkedRecord(tx, clean.linked_type, clean.linked_id)
    }
    const patch = pickDefined(clean, LOCATION_REMINDER_COLUMNS)
    if (data.snoozed_until !== undefined) patch.snoozed_until = data.snoozed_until
    if (data.inside_state !== undefined) patch.inside_state = toInt(data.inside_state, -1)
    if (Object.keys(patch).length) await updateRow(tx, 'location_reminders', Number(id), patch, nowISO)
    const updated = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [id])
    return updated[0]
  })
}

export async function deleteLocationReminder(adapter, id) {
  const result = await adapter.run('DELETE FROM location_reminders WHERE id = ?', [Number(id)])
  return { deleted: result.changes || 0 }
}

export async function setLocationReminderEnabled(adapter, id, enabled, options = {}) {
  const nowISO = isoNow(options.now)
  const result = await adapter.run(
    'UPDATE location_reminders SET enabled = ?, updated_at = ? WHERE id = ?',
    [enabled ? 1 : 0, nowISO, Number(id)]
  )
  if (!result.changes) throw new Error('Location reminder not found.')
  return getLocationReminder(adapter, id)
}

export async function listLocationTriggerLog(adapter, reminderId = null, limit = 50) {
  const rows = reminderId
    ? await adapter.query(
        'SELECT * FROM location_trigger_log WHERE reminder_id = ? ORDER BY id DESC LIMIT ?',
        [Number(reminderId), limit]
      )
    : await adapter.query('SELECT * FROM location_trigger_log ORDER BY id DESC LIMIT ?', [limit])
  return rows
}

export async function recordLocationTrigger(adapter, reminderId, data = {}, options = {}) {
  const nowISO = isoNow(options.now)
  const id = await adapter.insert(
    `INSERT INTO location_trigger_log (reminder_id, event_type, latitude, longitude, accuracy_m, message, occurred_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      reminderId ? Number(reminderId) : null,
      ['enter', 'exit', 'nearby', 'notify', 'cooldown_skipped', 'dismissed', 'snoozed', 'completed', 'registered', 'unregistered'].includes(data.event_type)
        ? data.event_type
        : 'notify',
      data.latitude ?? null,
      data.longitude ?? null,
      data.accuracy_m ?? null,
      cleanText(data.message, 300),
      data.occurred_at || nowISO,
      nowISO
    ]
  )
  return id
}

// Applies one GPS position to a reminder: evaluates geofence rules, persists
// state/logs and returns the evaluation. Notification delivery is handled by
// LocationReminderService.
export async function applyLocationEvent(adapter, reminderId, position = {}, options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const locationCycle = await adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [reminderId])
    if (!rows.length) throw new Error('Location reminder not found.')
    const reminder = rows[0]
    const evaluation = evaluateGeofence(reminder, position, now)
    const state = evaluation.updated
    await tx.run(
      `UPDATE location_reminders
       SET inside_state = ?, last_entered_at = ?, last_exited_at = ?, last_triggered_at = ?, updated_at = ?
       WHERE id = ?`,
      [state.inside_state, state.last_entered_at, state.last_exited_at, state.last_triggered_at, nowISO, Number(reminderId)]
    )
    const logBase = {
      latitude: position.latitude ?? null,
      longitude: position.longitude ?? null,
      accuracy_m: position.accuracy ?? null
    }
    if (evaluation.transition === 'enter' || evaluation.transition === 'exit') {
      await tx.insert(
        `INSERT INTO location_trigger_log (reminder_id, event_type, latitude, longitude, accuracy_m, message, occurred_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [Number(reminderId), evaluation.transition, logBase.latitude, logBase.longitude, logBase.accuracy_m, `Distance ${Math.round(evaluation.distance)}m`, nowISO, nowISO]
      )
    }
    if (evaluation.shouldNotify) {
      await tx.insert(
        `INSERT INTO location_trigger_log (reminder_id, event_type, latitude, longitude, accuracy_m, message, occurred_at, created_at)
         VALUES (?, 'notify', ?, ?, ?, ?, ?, ?)`,
        [Number(reminderId), logBase.latitude, logBase.longitude, logBase.accuracy_m, `${evaluation.triggerType} triggered`, nowISO, nowISO]
      )
    } else if (evaluation.reason === 'cooldown') {
      await tx.insert(
        `INSERT INTO location_trigger_log (reminder_id, event_type, latitude, longitude, accuracy_m, message, occurred_at, created_at)
         VALUES (?, 'cooldown_skipped', ?, ?, ?, ?, ?, ?)`,
        [Number(reminderId), logBase.latitude, logBase.longitude, logBase.accuracy_m, 'Cooldown active', nowISO, nowISO]
      )
    }
    const updated = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [reminderId])
    return { reminder: updated[0], evaluation }
  })
  return locationCycle
}

export async function setLocationNotificationId(adapter, reminderId, notificationId, options = {}) {
  await adapter.run(
    'UPDATE location_reminders SET last_notification_id = ?, updated_at = ? WHERE id = ?',
    [notificationId ? Number(notificationId) : null, isoNow(options.now), Number(reminderId)]
  )
}

export async function snoozeLocationReminder(adapter, id, untilISO, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [id])
    if (!rows.length) throw new Error('Location reminder not found.')
    const until = untilISO || new Date(new Date(nowISO).getTime() + 15 * 60000).toISOString()
    await tx.run(
      'UPDATE location_reminders SET snoozed_until = ?, last_triggered_at = NULL, updated_at = ? WHERE id = ?',
      [until, nowISO, Number(id)]
    )
    await tx.insert(
      `INSERT INTO location_trigger_log (reminder_id, event_type, message, occurred_at, created_at)
       VALUES (?, 'snoozed', ?, ?, ?)`,
      [Number(id), `Snoozed until ${until}`, nowISO, nowISO]
    )
    const updated = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [id])
    return updated[0]
  })
}

export async function dismissLocationReminder(adapter, id, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    await tx.insert(
      `INSERT INTO location_trigger_log (reminder_id, event_type, message, occurred_at, created_at)
       VALUES (?, 'dismissed', 'Notification dismissed', ?, ?)`,
      [Number(id), nowISO, nowISO]
    )
    return getLocationReminder(adapter, id)
  })
}

export async function completeLocationReminder(adapter, id, options = {}) {
  const nowISO = isoNow(options.now)
  return adapter.transaction(async tx => {
    const rows = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [id])
    if (!rows.length) throw new Error('Location reminder not found.')
    // Completing a reminder disables it so it does not fire again.
    await tx.run('UPDATE location_reminders SET enabled = 0, updated_at = ? WHERE id = ?', [nowISO, Number(id)])
    await tx.insert(
      `INSERT INTO location_trigger_log (reminder_id, event_type, message, occurred_at, created_at)
       VALUES (?, 'completed', 'Marked as complete', ?, ?)`,
      [Number(id), nowISO, nowISO]
    )
    const updated = await tx.query('SELECT * FROM location_reminders WHERE id = ?', [id])
    return updated[0]
  })
}

export async function logGeofenceRegistration(adapter, reminderId, eventType, message = '', options = {}) {
  const nowISO = isoNow(options.now)
  return recordLocationTrigger(
    adapter,
    reminderId,
    { event_type: eventType === 'unregistered' ? 'unregistered' : 'registered', message },
    { now: options.now }
  )
}

export { localDateOf }
