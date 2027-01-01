// External calendar synchronization orchestration. Pure of Vue/Pinia/app aliases
// and accepts an injected provider adapter + database adapter so sync logic can
// be tested with node:sqlite and a fake provider.

import {
  listAccounts,
  getAccount,
  updateAccount,
  listExternalCalendars,
  upsertExternalCalendar,
  updateExternalCalendar,
  startSyncHistory,
  finishSyncHistory,
  createSyncConflict,
  resolveSyncConflict as markSyncConflictResolved,
  listSyncQueue,
  markSyncQueueError,
  removeSyncQueueItem,
  enqueueSyncOperation,
  findExternalEvent,
  insertEvent,
  updateEvent,
  deleteEventRow,
  replaceEventOverrides,
  listEventOverrides,
  getEventById,
  listSyncConflicts
} from '../calendarEngine.js'
import { recheckRangeConflicts } from '../calendarConflictEngine.js'
import { addDays, toISO } from '../../utils/dates.js'
import { localDateOf, parseDateTime } from '../../utils/calendar/time.js'
import { rruleToRecurrence } from '../../utils/calendar/recurrence.js'

function isoNow(now) {
  const date = now instanceof Date ? now : (now ? new Date(now) : new Date())
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function classifyError(error) {
  const status = Number(error?.status || 0)
  const code = String(error?.code || '').toLowerCase()
  const message = String(error?.message || '')
  if (
    [401, 403].includes(status) ||
    ['auth_expired', 'invalid_grant', 'unauthorized', 'revoked', 'insufficient_scope', 'auth_required', 'permission_denied'].includes(code)
  ) {
    return 'auth'
  }
  if (status === 429 || status === 503 || ['rate_limited', 'rate_limit', 'too_many_requests'].includes(code)) return 'rate_limit'
  if (code === 'network' || error instanceof TypeError || /network|failed to fetch|offline|timeout/i.test(message)) return 'network'
  return 'error'
}

function errorResult(error, fallbackCode) {
  return {
    kind: classifyError(error),
    code: String(error?.code || fallbackCode || 'sync_failed').slice(0, 80),
    message: String(error?.message || 'Calendar synchronization failed.').slice(0, 500),
    retryAfter: error?.retryAfter || null,
    status: Number(error?.status || 0)
  }
}

function localModified(local) {
  if (!local) return false
  if (['pending', 'pending_create', 'pending_update', 'conflict'].includes(String(local.sync_status || ''))) return true
  if (local.last_synced_at && local.updated_at && String(local.updated_at) > String(local.last_synced_at)) return true
  return false
}

function remoteComparable(local, remote, calendar) {
  return {
    title: remote.title || 'Untitled event',
    description: remote.description || '',
    start_at: remote.start_at,
    end_at: remote.end_at,
    all_day: remote.all_day ? 1 : 0,
    location: remote.location || '',
    recurrence: remote.recurrence || 'none',
    external_rrule: remote.external_rrule || '',
    external_etag: remote.external_etag || '',
    external_updated_at: remote.external_updated_at || null
  }
}

function localComparable(local) {
  return {
    title: local.title || 'Untitled event',
    description: local.description || '',
    start_at: local.start_at,
    end_at: local.end_at,
    all_day: Number(local.all_day) ? 1 : 0,
    location: local.location || '',
    recurrence: local.recurrence || 'none',
    external_rrule: local.external_rrule || '',
    external_etag: local.external_etag || '',
    external_updated_at: local.external_updated_at || null
  }
}

function remoteChanged(local, remote, calendar) {
  const a = localComparable(local)
  const b = remoteComparable(local, remote, calendar)
  return JSON.stringify(a) !== JSON.stringify(b)
}

function snapshotLocal(local) {
  return {
    title: local.title,
    description: local.description,
    start_at: local.start_at,
    end_at: local.end_at,
    all_day: Number(local.all_day) ? 1 : 0,
    category: local.category,
    color: local.color,
    recurrence: local.recurrence,
    location: local.location,
    reminder_minutes: local.reminder_minutes
  }
}

function snapshotRemote(remote) {
  return {
    external_event_id: remote.external_event_id,
    external_uid: remote.external_uid || remote.external_event_id,
    title: remote.title || 'Untitled event',
    description: remote.description || '',
    start_at: remote.start_at,
    end_at: remote.end_at,
    all_day: remote.all_day ? 1 : 0,
    location: remote.location || '',
    recurrence: remote.recurrence || 'none',
    external_rrule: remote.external_rrule || '',
    external_etag: remote.external_etag || '',
    external_updated_at: remote.external_updated_at || null,
    timezone: remote.timezone || '',
    overrides: remote.overrides || []
  }
}

function remoteFieldsFromEvent(remote, account, calendar, nowISO) {
  return {
    title: remote.title || 'Untitled event',
    description: remote.description || '',
    start_at: remote.start_at,
    end_at: remote.end_at,
    all_day: remote.all_day ? 1 : 0,
    category: 'Personal',
    color: calendar.color || '#C9E1FA',
    recurrence: remote.recurrence || rruleToRecurrence(remote.external_rrule) || 'none',
    reminder_minutes: 15,
    location: remote.location || '',
    source: account.provider,
    external_calendar_id: Number(calendar.id),
    external_event_id: String(remote.external_event_id),
    external_uid: remote.external_uid || String(remote.external_event_id),
    external_etag: remote.external_etag || '',
    external_updated_at: remote.external_updated_at || null,
    external_rrule: remote.external_rrule || '',
    sync_status: 'synced',
    is_read_only: calendar.can_write ? 0 : 1,
    timezone: remote.timezone || '',
    last_synced_at: nowISO
  }
}

function trackRange(range, value) {
  const date = String(value || '').slice(0, 10)
  if (!date) return
  if (!range.start || date < range.start) range.start = date
  if (!range.end || date > range.end) range.end = date
}

export async function runAccountSync(adapter, accountId, provider, options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const trigger = options.trigger || 'manual'
  const account = await getAccount(adapter, accountId)
  if (!account) throw new Error('Calendar account not found.')

  if (options.isOnline === false) {
    await updateAccount(
      adapter,
      accountId,
      {
        last_sync_status: 'offline',
        last_sync_error: 'You are offline. Pending changes will sync when you reconnect.',
        last_sync_at: nowISO
      },
      { now }
    )
    return {
      accountId: Number(accountId),
      provider: account.provider,
      status: 'offline',
      imported_count: 0,
      updated_count: 0,
      exported_count: 0,
      deleted_count: 0,
      conflicts_count: 0,
      newConflicts: [],
      error_code: 'offline',
      error_message: 'You are offline. Pending changes will sync when you reconnect.'
    }
  }

  if (account.auth_status === 'needs_reauth' || account.auth_status === 'revoked') {
    return {
      accountId: Number(accountId),
      provider: account.provider,
      status: 'error',
      imported_count: 0,
      updated_count: 0,
      exported_count: 0,
      deleted_count: 0,
      conflicts_count: 0,
      newConflicts: [],
      error_code: 'auth_required',
      error_message: 'Reconnect this calendar account to continue syncing.'
    }
  }

  let workingAccount = { ...account }
  const decrypt = options.decryptTokens || (value => value)
  const encrypt = options.encryptTokens || (value => value)
  try {
    const decrypted = await decrypt(workingAccount)
    if (decrypted && typeof decrypted === 'object') workingAccount = { ...workingAccount, ...decrypted }
  } catch {
    // If the token vault fails, let provider calls surface the auth error.
  }

  let history = null
  let imported = 0
  let updated = 0
  let exported = 0
  let deleted = 0
  let syncConflictCount = 0
  const errors = []
  const newConflicts = []
  const affectedRange = { start: '', end: '' }

  const refreshAccess = async () => {
    if (typeof provider.refreshToken !== 'function') {
      const error = new Error('Authentication expired. Reconnect this calendar account.')
      error.code = 'auth_expired'
      error.status = 401
      throw error
    }
    const tokens = await provider.refreshToken(workingAccount)
    if (!tokens?.access_token) {
      const error = new Error('Authentication expired. Reconnect this calendar account.')
      error.code = 'auth_expired'
      error.status = 401
      throw error
    }
    workingAccount = {
      ...workingAccount,
      ...tokens,
      refresh_token: tokens.refresh_token ?? workingAccount.refresh_token,
      token_expires_at: tokens.token_expires_at ?? workingAccount.token_expires_at,
      scopes: tokens.scopes ?? workingAccount.scopes
    }
    const stored = await encrypt({
      access_token: workingAccount.access_token,
      refresh_token: workingAccount.refresh_token,
      token_expires_at: workingAccount.token_expires_at,
      scopes: workingAccount.scopes
    })
    await updateAccount(
      adapter,
      accountId,
      {
        ...stored,
        auth_status: 'connected',
        last_sync_error: ''
      },
      { now }
    )
    return workingAccount
  }

  const callWithAuth = async fn => {
    try {
      return await fn(workingAccount)
    } catch (error) {
      if (classifyError(error) === 'auth') {
        await refreshAccess()
        return fn(workingAccount)
      }
      throw error
    }
  }

  try {
    // Refresh an expiring access token before hitting provider APIs.
    if (provider.refreshToken && workingAccount.token_expires_at) {
      const expiresAt = new Date(workingAccount.token_expires_at).getTime()
      if (Number.isFinite(expiresAt) && expiresAt - now.getTime() < 5 * 60 * 1000) {
        await refreshAccess()
      }
    }

    history = await startSyncHistory(
      adapter,
      { account_id: accountId, trigger, direction: options.direction || 'two_way' },
      { now }
    )

    let calendars = await listExternalCalendars(adapter, { accountId })
    if (!calendars.length && typeof provider.fetchCalendars === 'function') {
      const remoteCalendars = await callWithAuth(acc => provider.fetchCalendars(acc))
      for (const remote of remoteCalendars || []) {
        const canWrite = remote.can_write === undefined ? Boolean(remote.canWrite) : Boolean(remote.can_write)
        await upsertExternalCalendar(
          adapter,
          accountId,
          {
            ...remote,
            can_write: canWrite,
            sync_direction: remote.sync_direction || (canWrite ? 'two_way' : 'read')
          },
          { now }
        )
      }
      calendars = await listExternalCalendars(adapter, { accountId })
    }

    const syncCalendars = (calendars || []).filter(calendar => Number(calendar.sync_enabled))
    if (!syncCalendars.length) {
      // Nothing selected yet; still let the provider list calendars on first connect.
      const finished = await finishSyncHistory(
        adapter,
        history.id,
        { status: 'success', imported_count: 0, updated_count: 0, exported_count: 0, deleted_count: 0, conflicts_count: 0 },
        { now }
      )
      await updateAccount(
        adapter,
        accountId,
        { last_sync_at: nowISO, last_success_at: nowISO, last_sync_status: 'success', last_sync_error: '' },
        { now }
      )
      return {
        accountId: Number(accountId),
        provider: account.provider,
        status: 'success',
        imported_count: 0,
        updated_count: 0,
        exported_count: 0,
        deleted_count: 0,
        conflicts_count: 0,
        newConflicts: [],
        error_code: '',
        error_message: '',
        history: finished
      }
    }

    for (const calendar of syncCalendars) {
      try {
        const calendarChanged = { start: '', end: '' }
        const fetchResult =
          (await callWithAuth(acc =>
            provider.fetchEvents(acc, {
              ...calendar,
              provider_calendar_id: calendar.provider_calendar_id,
              sync_token: calendar.sync_token || ''
            }, { syncToken: calendar.sync_token || '' })
          )) || {}
        const remoteEvents = Array.isArray(fetchResult.events) ? fetchResult.events : []
        const fullSnapshot = Boolean(fetchResult.fullSnapshot) || String(calendar.sync_direction) === 'read' && !calendar.sync_token
        const remoteIds = new Set()

        for (const remote of remoteEvents) {
          if (!remote?.external_event_id) continue
          remoteIds.add(String(remote.external_event_id))
          const local = await findExternalEvent(adapter, calendar.id, remote.external_event_id)
          if (remote.status === 'cancelled') {
            if (local) {
              trackRange(calendarChanged, local.start_at)
              if (localModified(local)) {
                await createSyncConflict(
                  adapter,
                  {
                    account_id: accountId,
                    calendar_id: calendar.id,
                    local_event_id: local.id,
                    external_event_id: String(remote.external_event_id),
                    local_snapshot: snapshotLocal(local),
                    remote_snapshot: { deleted: true, external_event_id: String(remote.external_event_id) }
                  },
                  { now }
                )
                await updateEvent(adapter, local.id, { sync_status: 'conflict' }, { now })
                syncConflictCount += 1
              } else {
                await deleteEventRow(adapter, local.id)
                deleted += 1
              }
            }
            continue
          }
          if (!remote.start_at || !remote.end_at) continue
          if (!local) {
            const inserted = await insertEvent(adapter, remoteFieldsFromEvent(remote, account, calendar, nowISO), { now })
            await replaceEventOverrides(adapter, inserted.id, remote.overrides || [], { now })
            imported += 1
            trackRange(calendarChanged, inserted.start_at)
            trackRange(calendarChanged, inserted.end_at)
          } else {
            const changed = remoteChanged(local, remote, calendar)
            if (!changed) continue
            if (localModified(local)) {
              await createSyncConflict(
                adapter,
                {
                  account_id: accountId,
                  calendar_id: calendar.id,
                  local_event_id: local.id,
                  external_event_id: String(remote.external_event_id),
                  local_snapshot: snapshotLocal(local),
                  remote_snapshot: snapshotRemote(remote)
                },
                { now }
              )
              await updateEvent(adapter, local.id, { sync_status: 'conflict' }, { now })
              syncConflictCount += 1
              continue
            }
            await updateEvent(adapter, local.id, remoteFieldsFromEvent(remote, account, calendar, nowISO), { now })
            await replaceEventOverrides(adapter, local.id, remote.overrides || [], { now })
            updated += 1
            trackRange(calendarChanged, local.start_at)
            trackRange(calendarChanged, local.end_at)
          }
        }

        // Full-snapshot sources (ICS feeds) can report removed events by omission.
        if (fullSnapshot) {
          const locals = await adapter.query(
            'SELECT * FROM events WHERE external_calendar_id = ?',
            [Number(calendar.id)]
          )
          for (const local of locals) {
            if (!local.external_event_id || remoteIds.has(String(local.external_event_id))) continue
            trackRange(calendarChanged, local.start_at)
            if (localModified(local)) {
              await createSyncConflict(
                adapter,
                {
                  account_id: accountId,
                  calendar_id: calendar.id,
                  local_event_id: local.id,
                  external_event_id: String(local.external_event_id),
                  local_snapshot: snapshotLocal(local),
                  remote_snapshot: { deleted: true, external_event_id: String(local.external_event_id) }
                },
                { now }
              )
              await updateEvent(adapter, local.id, { sync_status: 'conflict' }, { now })
              syncConflictCount += 1
            } else {
              await deleteEventRow(adapter, local.id)
              deleted += 1
            }
          }
        }

        // Push queued local changes for writable calendars.
        const direction = String(calendar.sync_direction || 'read')
        if (direction === 'two_way' || direction === 'write' || direction === 'write_only') {
          const queue = await listSyncQueue(adapter, accountId, calendar.id)
          for (const item of queue) {
            try {
              if (item.action === 'create') {
                const local = item.event_id ? await getEventById(adapter, item.event_id) : null
                if (!local) {
                  await removeSyncQueueItem(adapter, item.id)
                  continue
                }
                const created = await callWithAuth(acc => provider.createEvent(acc, calendar, local))
                if (!created?.external_event_id) throw new Error('The provider did not return an event id.')
                await updateEvent(
                  adapter,
                  local.id,
                  {
                    external_calendar_id: Number(calendar.id),
                    external_event_id: String(created.external_event_id),
                    external_etag: created.external_etag || '',
                    external_updated_at: created.external_updated_at || nowISO,
                    sync_status: 'synced',
                    last_synced_at: nowISO
                  },
                  { now }
                )
                await removeSyncQueueItem(adapter, item.id)
                exported += 1
                trackRange(calendarChanged, local.start_at)
              } else if (item.action === 'update') {
                const local = item.event_id ? await getEventById(adapter, item.event_id) : null
                const externalEventId = item.external_event_id || local?.external_event_id
                if (!local || !externalEventId) {
                  await removeSyncQueueItem(adapter, item.id)
                  continue
                }
                const updatedRemote = await callWithAuth(acc => provider.updateEvent(acc, calendar, externalEventId, local))
                await updateEvent(
                  adapter,
                  local.id,
                  {
                    external_event_id: String(externalEventId),
                    external_etag: updatedRemote?.external_etag ?? local.external_etag ?? '',
                    external_updated_at: updatedRemote?.external_updated_at || nowISO,
                    sync_status: 'synced',
                    last_synced_at: nowISO
                  },
                  { now }
                )
                await removeSyncQueueItem(adapter, item.id)
                exported += 1
                trackRange(calendarChanged, local.start_at)
              } else if (item.action === 'delete') {
                const externalEventId = item.external_event_id
                if (!externalEventId) {
                  await removeSyncQueueItem(adapter, item.id)
                  continue
                }
                try {
                  await callWithAuth(acc => provider.deleteEvent(acc, calendar, externalEventId))
                } catch (deleteError) {
                  // Deleting something already gone is a successful sync.
                  if (Number(deleteError?.status) !== 404 && Number(deleteError?.status) !== 410) throw deleteError
                }
                await removeSyncQueueItem(adapter, item.id)
                exported += 1
              }
            } catch (pushError) {
              const info = errorResult(pushError, 'export_failed')
              if (info.kind === 'auth' || info.kind === 'rate_limit' || info.kind === 'network') throw pushError
              await markSyncQueueError(adapter, item.id, info.message, { now })
              errors.push(info)
            }
          }
        }

        await updateExternalCalendar(
          adapter,
          calendar.id,
          {
            sync_token: fetchResult.nextSyncToken ?? calendar.sync_token ?? '',
            last_synced_at: nowISO
          },
          { now }
        )

        if (calendarChanged.start) {
          trackRange(affectedRange, calendarChanged.start)
          trackRange(affectedRange, calendarChanged.end)
        }
      } catch (calendarError) {
        const info = errorResult(calendarError, 'sync_failed')
        errors.push(info)
        if (info.kind === 'auth') throw calendarError
        if (info.kind === 'rate_limit' || info.kind === 'network') break
      }
    }

    if (affectedRange.start) {
      try {
        const recheck = await recheckRangeConflicts(adapter, {
          rangeStart: affectedRange.start,
          rangeEnd: affectedRange.end,
          bufferMinutes: options.bufferMinutes ?? 0,
          defaultTaskMinutes: options.defaultTaskMinutes ?? 30,
          now
        })
        for (const conflict of recheck.newConflicts || []) {
          if (!newConflicts.some(item => item.fingerprint === conflict.fingerprint)) newConflicts.push(conflict)
        }
      } catch (recheckError) {
        errors.push(errorResult(recheckError, 'conflict_recheck_failed'))
      }
    }

    const firstError = errors[0] || null
    const progress = imported + updated + exported + deleted
    const status = firstError ? (progress > 0 ? 'partial' : 'error') : 'success'
    const finished = await finishSyncHistory(
      adapter,
      history.id,
      {
        status,
        imported_count: imported,
        updated_count: updated,
        exported_count: exported,
        deleted_count: deleted,
        conflicts_count: syncConflictCount + newConflicts.length,
        error_code: firstError?.code || '',
        error_message: firstError?.message || ''
      },
      { now }
    )
    await updateAccount(
      adapter,
      accountId,
      {
        last_sync_at: nowISO,
        last_success_at: status === 'success' ? nowISO : account.last_success_at || null,
        last_sync_status: status,
        last_sync_error: firstError?.message || '',
        auth_status: 'connected'
      },
      { now }
    )
    if (typeof options.onNewConflicts === 'function' && newConflicts.length) {
      try {
        await options.onNewConflicts(newConflicts)
      } catch {
        // Notification failures never roll back a completed sync.
      }
    }
    return {
      accountId: Number(accountId),
      provider: account.provider,
      status,
      count: syncCalendars.length,
      imported_count: imported,
      updated_count: updated,
      exported_count: exported,
      deleted_count: deleted,
      conflicts_count: syncConflictCount + newConflicts.length,
      newConflicts,
      error_code: firstError?.code || '',
      error_message: firstError?.message || '',
      history: finished
    }
  } catch (error) {
    const info = errorResult(error, 'sync_failed')
    if (info.kind === 'auth') {
      await updateAccount(
        adapter,
        accountId,
        {
          auth_status: 'needs_reauth',
          last_sync_status: 'error',
          last_sync_error: 'Your calendar permission expired or was revoked. Reconnect this account.',
          last_sync_at: nowISO
        },
        { now }
      )
      info.code = 'auth_expired'
      info.message = 'Your calendar permission expired or was revoked. Reconnect this account.'
    } else {
      await updateAccount(
        adapter,
        accountId,
        { last_sync_status: 'error', last_sync_error: info.message, last_sync_at: nowISO },
        { now }
      )
    }
    if (history?.id) {
      try {
        await finishSyncHistory(
          adapter,
          history.id,
          {
            status: 'error',
            imported_count: imported,
            updated_count: updated,
            exported_count: exported,
            deleted_count: deleted,
            conflicts_count: syncConflictCount + newConflicts.length,
            error_code: info.code,
            error_message: info.message
          },
          { now }
        )
      } catch {
        // History recording is best-effort on fatal failures.
      }
    }
    return {
      accountId: Number(accountId),
      provider: account.provider,
      status: 'error',
      imported_count: imported,
      updated_count: updated,
      exported_count: exported,
      deleted_count: deleted,
      conflicts_count: syncConflictCount + newConflicts.length,
      newConflicts,
      error_code: info.code,
      error_message: info.message
    }
  }
}

export async function syncAllAccounts(adapter, getProvider, options = {}) {
  const accounts = await listAccounts(adapter)
  const results = []
  for (const account of accounts) {
    if (!Number(account.sync_enabled)) continue
    if (account.auth_status !== 'connected') continue
    const provider = typeof getProvider === 'function' ? await getProvider(account) : getProvider
    if (!provider) continue
    try {
      results.push(await runAccountSync(adapter, account.id, provider, { ...options, trigger: options.trigger || 'auto' }))
    } catch (error) {
      results.push({
        accountId: Number(account.id),
        provider: account.provider,
        status: 'error',
        error_code: String(error?.code || 'sync_failed'),
        error_message: String(error?.message || 'Sync failed.'),
        newConflicts: []
      })
    }
  }
  return {
    offline: options.isOnline === false,
    accounts: results,
    synced: results.filter(result => result.status === 'success').length,
    failed: results.filter(result => result.status === 'error').length,
    newConflicts: results.flatMap(result => result.newConflicts || [])
  }
}

// Applies the user's choice for a local-vs-remote sync conflict.
export async function resolveSyncConflictChoice(adapter, conflictId, choice, options = {}) {
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date())
  const nowISO = isoNow(now)
  const rows = await adapter.query('SELECT * FROM calendar_sync_conflicts WHERE id = ?', [conflictId])
  if (!rows.length) throw new Error('Sync conflict not found.')
  const conflict = rows[0]
  if (conflict.status !== 'open') return conflict
  let localSnapshot = {}
  let remoteSnapshot = {}
  try {
    localSnapshot = JSON.parse(conflict.local_snapshot || '{}')
  } catch {
    localSnapshot = {}
  }
  try {
    remoteSnapshot = JSON.parse(conflict.remote_snapshot || '{}')
  } catch {
    remoteSnapshot = {}
  }
  const local = conflict.local_event_id ? await getEventById(adapter, conflict.local_event_id) : null
  const calendar = await adapter.query('SELECT * FROM external_calendars WHERE id = ?', [conflict.calendar_id])
  const calendarRow = calendar[0] || null

  if (choice === 'local') {
    if (local && calendarRow && Number(calendarRow.sync_direction) !== 0) {
      await updateEvent(
        adapter,
        local.id,
        {
          external_calendar_id: Number(calendarRow.id),
          external_event_id: conflict.external_event_id,
          sync_status: 'pending_update'
        },
        { now }
      )
      if (['two_way', 'write'].includes(String(calendarRow.sync_direction))) {
        await enqueueSyncOperation(
          adapter,
          {
            account_id: conflict.account_id,
            calendar_id: calendarRow.id,
            event_id: local.id,
            action: 'update',
            external_event_id: conflict.external_event_id
          },
          { now }
        )
      }
    }
    await markSyncConflictResolved(
      adapter,
      Number(conflictId),
      { resolution: 'Kept local changes', status: 'resolved_local' },
      { now }
    )
  } else if (choice === 'remote') {
    if (remoteSnapshot.deleted) {
      if (local) await deleteEventRow(adapter, local.id)
    } else if (local && calendarRow) {
      await updateEvent(
        adapter,
        local.id,
        {
          title: remoteSnapshot.title || 'Untitled event',
          description: remoteSnapshot.description || '',
          start_at: remoteSnapshot.start_at,
          end_at: remoteSnapshot.end_at,
          all_day: remoteSnapshot.all_day ? 1 : 0,
          location: remoteSnapshot.location || '',
          recurrence: remoteSnapshot.recurrence || 'none',
          external_rrule: remoteSnapshot.external_rrule || '',
          external_uid: remoteSnapshot.external_uid || conflict.external_event_id,
          external_etag: remoteSnapshot.external_etag || '',
          external_updated_at: remoteSnapshot.external_updated_at || null,
          timezone: remoteSnapshot.timezone || '',
          sync_status: 'synced',
          last_synced_at: nowISO
        },
        { now }
      )
      await replaceEventOverrides(adapter, local.id, remoteSnapshot.overrides || [], { now })
    } else if (calendarRow) {
      const provider = await adapter.query('SELECT * FROM external_calendar_accounts WHERE id = ?', [conflict.account_id])
      const account = provider[0]
      if (account) {
        const inserted = await insertEvent(
          adapter,
          remoteFieldsFromEvent(
            {
              ...remoteSnapshot,
              external_event_id: conflict.external_event_id
            },
            account,
            calendarRow,
            nowISO
          ),
          { now }
        )
        await replaceEventOverrides(adapter, inserted.id, remoteSnapshot.overrides || [], { now })
      }
    }
    await markSyncConflictResolved(
      adapter,
      Number(conflictId),
      { resolution: 'Kept external calendar version', status: 'resolved_remote' },
      { now }
    )
  } else {
    throw new Error('Choose whether to keep the local or external version.')
  }
  const updated = await adapter.query('SELECT * FROM calendar_sync_conflicts WHERE id = ?', [conflictId])
  return updated[0] || null
}

export { classifyError }
