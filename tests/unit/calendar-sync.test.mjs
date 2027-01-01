import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createAccount,
  getAccount,
  updateAccount,
  upsertExternalCalendar,
  listExternalCalendars,
  listSyncHistory,
  listSyncConflicts,
  enqueueSyncOperation,
  listSyncQueue,
  insertEvent,
  getEventById,
  updateEvent,
  deleteEventRow,
  findExternalEvent,
  listEvents
} from '../../src/services/calendarEngine.js'
import {
  runAccountSync,
  syncAllAccounts,
  resolveSyncConflictChoice,
  classifyError
} from '../../src/services/calendar/calendarSync.js'
import {
  listScheduleConflicts,
  scheduleConflictStats
} from '../../src/services/calendarConflictEngine.js'
import {
  NOW,
  NOW_ISO,
  localDT,
  createCalendarAdapter,
  createCalendarTestDb,
  insertLocalEvent,
  get,
  count
} from './helpers/calendarTestUtils.mjs'

function remoteEvent(overrides = {}) {
  return {
    external_event_id: 'g-1',
    external_uid: 'g-1',
    title: 'Google meeting',
    description: 'Quarterly planning',
    location: 'Room 4',
    start_at: localDT(2, 10, 9),
    end_at: localDT(2, 10, 10),
    all_day: 0,
    recurrence: 'none',
    external_rrule: '',
    timezone: 'UTC',
    external_etag: 'etag-1',
    external_updated_at: '2025-02-09T00:00:00.000Z',
    status: 'active',
    overrides: [],
    ...overrides
  }
}

function createFakeProvider(state) {
  const calls = { calendars: 0, fetch: [], create: [], update: [], delete: [], refresh: 0 }
  const provider = {
    provider: 'google',
    calls,
    fetchCalendars: async () => {
      calls.calendars += 1
      if (state.calendarError) throw state.calendarError
      return state.calendars || [
        { provider_calendar_id: 'primary', name: 'Primary', color: '#abc', timezone: 'UTC', is_primary: 1, can_write: true }
      ]
    },
    fetchEvents: async (account, calendar, options) => {
      calls.fetch.push({ account, calendar, options })
      if (state.fetchError) throw state.fetchError
      return typeof state.fetchResult === 'function'
        ? state.fetchResult(calendar, options)
        : { events: state.remoteEvents || [], nextSyncToken: state.nextSyncToken ?? 'token-1', fullSnapshot: Boolean(state.fullSnapshot) }
    },
    createEvent: async (account, calendar, local) => {
      calls.create.push({ account, calendar, local })
      if (state.createError) throw state.createError
      return { external_event_id: state.createdId || 'new-1', external_etag: 'etag-new', external_updated_at: NOW_ISO }
    },
    updateEvent: async (account, calendar, externalId, local) => {
      calls.update.push({ account, calendar, externalId, local })
      if (state.updateError) throw state.updateError
      return { external_event_id: externalId, external_etag: 'etag-updated', external_updated_at: NOW_ISO }
    },
    deleteEvent: async (account, calendar, externalId) => {
      calls.delete.push({ externalId })
      if (state.deleteError) throw state.deleteError
      return true
    },
    refreshToken: async account => {
      calls.refresh += 1
      if (state.refreshError) throw state.refreshError
      return { access_token: 'refreshed-token', refresh_token: 'refreshed-refresh', token_expires_at: new Date(NOW.getTime() + 7200000).toISOString() }
    }
  }
  return provider
}

test('runAccountSync imports incrementally, prevents duplicates, updates, deletes and detects new conflicts', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)
  const account = await createAccount(
    adapter,
    {
      provider: 'google',
      email: 'me@example.com',
      access_token: 'old-token',
      refresh_token: 'refresh-1',
      token_expires_at: new Date(NOW.getTime() + 60000).toISOString()
    },
    { now: NOW }
  )
  // Local appointment overlapping the imported Google meeting at 09:30.
  const dentist = insertLocalEvent(db, { title: 'Dentist', start_at: localDT(2, 10, 9, 30), end_at: localDT(2, 10, 10, 30) })

  const state = { remoteEvents: [remoteEvent()], nextSyncToken: 'token-1' }
  const provider = createFakeProvider(state)
  const notified = []
  const result = await runAccountSync(adapter, account.id, provider, {
    now: NOW,
    trigger: 'manual',
    bufferMinutes: 0,
    onNewConflicts: conflicts => notified.push(...conflicts)
  })
  assert.equal(result.status, 'success')
  assert.equal(result.imported_count, 1)
  assert.equal(result.updated_count, 0)
  assert.equal(result.deleted_count, 0)
  assert.equal(result.exported_count, 0)
  assert.equal(result.error_code, '')
  assert.ok(result.history)
  assert.equal(result.history.status, 'success')
  assert.equal(result.history.imported_count, 1)

  // Expiring token was refreshed before syncing.
  assert.equal(provider.calls.refresh, 1)
  assert.equal(provider.calls.calendars, 1)
  const refreshedAccount = await getAccount(adapter, account.id)
  assert.equal(refreshedAccount.access_token, 'refreshed-token')
  assert.equal(refreshedAccount.auth_status, 'connected')
  assert.equal(provider.calls.fetch[0].account.access_token, 'refreshed-token')
  assert.equal(provider.calls.fetch[0].options.syncToken, '')

  // Calendar was discovered, stored, and its sync token saved.
  const calendars = await listExternalCalendars(adapter, { accountId: account.id })
  assert.equal(calendars.length, 1)
  const calendar = calendars[0]
  assert.equal(calendar.provider_calendar_id, 'primary')
  assert.equal(calendar.sync_token, 'token-1')
  assert.equal(calendar.sync_direction, 'two_way')
  assert.equal(calendar.last_synced_at, NOW_ISO)

  // Event imported once with provider identifiers and synced status.
  const imported = await findExternalEvent(adapter, calendar.id, 'g-1')
  assert.ok(imported)
  assert.equal(imported.title, 'Google meeting')
  assert.equal(imported.source, 'google')
  assert.equal(imported.sync_status, 'synced')
  assert.equal(imported.external_etag, 'etag-1')
  assert.equal(imported.is_read_only, 0)
  assert.equal(imported.last_synced_at, NOW_ISO)
  assert.equal(count(db, 'events'), 2)

  // Account sync status and history.
  const syncedAccount = await getAccount(adapter, account.id)
  assert.equal(syncedAccount.last_sync_status, 'success')
  assert.equal(syncedAccount.last_success_at, NOW_ISO)
  assert.equal(syncedAccount.last_sync_at, NOW_ISO)
  assert.equal((await listSyncHistory(adapter, account.id)).length, 1)

  // New external conflict was detected against the local appointment and notified.
  assert.ok(result.newConflicts.length >= 1)
  assert.equal(notified.length, result.newConflicts.length)
  assert.ok(notified.some(conflict => conflict.reason === 'external_overlap' && conflict.secondary_title === 'Dentist'))
  const conflictsAfterFirst = await listScheduleConflicts(adapter, { status: 'open' })
  assert.ok(conflictsAfterFirst.length >= 1)
  assert.ok(conflictsAfterFirst.some(row => row.primary_source === 'google' || row.secondary_source === 'google'))

  // Second sync uses the stored syncToken, keeps duplicates out and stays quiet.
  const second = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 60000), trigger: 'auto' })
  assert.equal(second.status, 'success')
  assert.equal(second.imported_count, 0)
  assert.equal(second.updated_count, 0)
  assert.equal(provider.calls.fetch[1].options.syncToken, 'token-1')
  assert.equal(count(db, 'events'), 2)
  assert.equal((await listEvents(adapter)).filter(row => row.external_event_id === 'g-1').length, 1)
  assert.equal(count(db, 'schedule_conflicts'), conflictsAfterFirst.length)
  assert.equal(second.newConflicts.length, 0)

  // Remote update refreshes the local row and sync token.
  state.remoteEvents = [remoteEvent({ title: 'Google meeting (updated)', start_at: localDT(2, 10, 15), end_at: localDT(2, 10, 16), external_etag: 'etag-2', external_updated_at: '2025-02-10T01:00:00.000Z' })]
  state.nextSyncToken = 'token-2'
  const third = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 120000) })
  assert.equal(third.status, 'success')
  assert.equal(third.updated_count, 1)
  assert.equal(third.imported_count, 0)
  const updated = await getEventById(adapter, imported.id)
  assert.equal(updated.title, 'Google meeting (updated)')
  assert.equal(updated.start_at, localDT(2, 10, 15))
  assert.equal(updated.external_etag, 'etag-2')
  assert.equal(updated.sync_status, 'synced')
  assert.equal((await listExternalCalendars(adapter, { accountId: account.id }))[0].sync_token, 'token-2')
  // Moving the meeting away resolved the original overlap automatically.
  const openAfterMove = await listScheduleConflicts(adapter, { status: 'open' })
  assert.equal(openAfterMove.some(row => row.secondary_title === 'Dentist'), false)
  const statsAfterMove = await scheduleConflictStats(adapter, { now: NOW })
  assert.ok(statsAfterMove.resolved >= 1)

  // Remote deletion removes the unmodified local copy.
  state.remoteEvents = [remoteEvent({ status: 'cancelled', external_etag: 'etag-3' })]
  const fourth = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 180000) })
  assert.equal(fourth.status, 'success')
  assert.equal(fourth.deleted_count, 1)
  assert.equal(await getEventById(adapter, imported.id), null)
  assert.equal(count(db, 'events'), 1, 'only the local appointment remains')
  db.close()
})

test('sync conflicts protect local edits and can be resolved to local or remote versions', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)
  const account = await createAccount(adapter, { provider: 'google', email: 'me@example.com', access_token: 'token' }, { now: NOW })
  const calendar = await upsertExternalCalendar(adapter, account.id, { provider_calendar_id: 'primary', name: 'Primary', can_write: true, sync_direction: 'two_way' }, { now: NOW })
  const state = { remoteEvents: [remoteEvent()], nextSyncToken: 't-1' }
  const provider = createFakeProvider(state)

  await runAccountSync(adapter, account.id, provider, { now: NOW })
  const local = await findExternalEvent(adapter, calendar.id, 'g-1')
  assert.ok(local)

  // Local edit while remote also changes -> sync conflict, local kept.
  await updateEvent(adapter, local.id, { title: 'My local title', sync_status: 'pending_update' }, { now: NOW })
  state.remoteEvents = [remoteEvent({ title: 'Remote title', external_etag: 'etag-2', external_updated_at: '2025-02-10T02:00:00.000Z' })]
  state.nextSyncToken = 't-2'
  const conflicted = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 60000) })
  assert.equal(conflicted.status, 'success')
  assert.equal(conflicted.conflicts_count, 1)
  const openConflicts = await listSyncConflicts(adapter, { status: 'open' })
  assert.equal(openConflicts.length, 1)
  assert.equal(openConflicts[0].external_event_id, 'g-1')
  assert.equal(JSON.parse(openConflicts[0].local_snapshot).title, 'My local title')
  assert.equal(JSON.parse(openConflicts[0].remote_snapshot).title, 'Remote title')
  const protectedLocal = await getEventById(adapter, local.id)
  assert.equal(protectedLocal.title, 'My local title', 'remote data never overwrites a local edit')
  assert.equal(protectedLocal.sync_status, 'conflict')

  // Resolve keeping local: event queued for update, then pushed.
  const resolvedLocal = await resolveSyncConflictChoice(adapter, openConflicts[0].id, 'local', { now: NOW })
  assert.equal(resolvedLocal.status, 'resolved_local')
  assert.equal((await getEventById(adapter, local.id)).sync_status, 'pending_update')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 1)
  const pushed = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 120000) })
  assert.equal(pushed.status, 'success')
  assert.equal(pushed.exported_count, 1)
  assert.equal(provider.calls.update.length, 1)
  assert.equal(provider.calls.update[0].externalId, 'g-1')
  assert.equal(provider.calls.update[0].local.title, 'My local title')
  assert.equal((await getEventById(adapter, local.id)).sync_status, 'synced')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 0)

  // Another remote change + local edit, then resolve keeping the remote version.
  await updateEvent(adapter, local.id, { title: 'Local 2', sync_status: 'pending_update' }, { now: NOW })
  state.remoteEvents = [remoteEvent({ title: 'Remote 2', description: 'Remote description', external_etag: 'etag-3', external_updated_at: '2025-02-10T03:00:00.000Z' })]
  state.nextSyncToken = 't-3'
  await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 180000) })
  const secondConflict = (await listSyncConflicts(adapter, { status: 'open' }))[0]
  assert.ok(secondConflict)
  const resolvedRemote = await resolveSyncConflictChoice(adapter, secondConflict.id, 'remote', { now: NOW })
  assert.equal(resolvedRemote.status, 'resolved_remote')
  const remoteApplied = await getEventById(adapter, local.id)
  assert.equal(remoteApplied.title, 'Remote 2')
  assert.equal(remoteApplied.description, 'Remote description')
  assert.equal(remoteApplied.external_etag, 'etag-3')
  assert.equal(remoteApplied.sync_status, 'synced')
  // No queue entry is created when accepting the remote version.
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 0)
  await assert.rejects(() => resolveSyncConflictChoice(adapter, 99999, 'local'), /not found/i)
  db.close()

  // Remote deletion of a locally edited event becomes a conflict, not a silent delete.
  const db2 = createCalendarTestDb()
  const adapter2 = createCalendarAdapter(db2)
  const account2 = await createAccount(adapter2, { provider: 'microsoft', email: 'ms@example.com', access_token: 'token' }, { now: NOW })
  const calendar2 = await upsertExternalCalendar(adapter2, account2.id, { provider_calendar_id: 'cal-1', name: 'Calendar', can_write: true, sync_direction: 'two_way' }, { now: NOW })
  const state2 = { remoteEvents: [remoteEvent({ external_event_id: 'm-1', external_uid: 'm-1' })] }
  const provider2 = createFakeProvider(state2)
  await runAccountSync(adapter2, account2.id, provider2, { now: NOW })
  const msLocal = await findExternalEvent(adapter2, calendar2.id, 'm-1')
  await updateEvent(adapter2, msLocal.id, { title: 'Edited locally', sync_status: 'pending_update' }, { now: NOW })
  state2.remoteEvents = [{ external_event_id: 'm-1', title: 'Gone', start_at: localDT(2, 10, 9), end_at: localDT(2, 10, 10), status: 'cancelled' }]
  const deletionSync = await runAccountSync(adapter2, account2.id, provider2, { now: new Date(NOW.getTime() + 60000) })
  assert.equal(deletionSync.deleted_count, 0)
  assert.equal(deletionSync.conflicts_count, 1)
  const deletionConflict = (await listSyncConflicts(adapter2, { status: 'open' }))[0]
  assert.equal(JSON.parse(deletionConflict.remote_snapshot).deleted, true)
  assert.equal((await getEventById(adapter2, msLocal.id)).title, 'Edited locally')
  const resolvedDeletion = await resolveSyncConflictChoice(adapter2, deletionConflict.id, 'remote', { now: NOW })
  assert.equal(resolvedDeletion.status, 'resolved_remote')
  assert.equal(await getEventById(adapter2, msLocal.id), null, 'accepting remote deletion removes the local event')
  db2.close()
})

test('queued local changes push to writable calendars and survive offline/network failures', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)
  const account = await createAccount(adapter, { provider: 'google', email: 'me@example.com', access_token: 'token' }, { now: NOW })
  const calendar = await upsertExternalCalendar(adapter, account.id, { provider_calendar_id: 'primary', name: 'Primary', can_write: true, sync_direction: 'two_way' }, { now: NOW })
  const state = { remoteEvents: [], nextSyncToken: 't-1' }
  const provider = createFakeProvider(state)

  const local = insertLocalEvent(db, {
    title: 'New local event',
    start_at: localDT(2, 12, 9),
    end_at: localDT(2, 12, 10),
    source: 'google',
    external_calendar_id: calendar.id,
    sync_status: 'pending'
  })
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: local, action: 'create' }, { now: NOW })

  // Offline: nothing is pushed, the queue and pending event stay intact.
  const offline = await runAccountSync(adapter, account.id, provider, { now: NOW, isOnline: false })
  assert.equal(offline.status, 'offline')
  assert.equal(offline.error_code, 'offline')
  assert.equal(provider.calls.fetch.length, 0)
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 1)
  assert.equal((await getAccount(adapter, account.id)).last_sync_status, 'offline')
  assert.equal((await getEventById(adapter, local)).sync_status, 'pending')

  // Back online: create is pushed and identifiers are written back.
  const online = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 60000), isOnline: true })
  assert.equal(online.status, 'success')
  assert.equal(online.exported_count, 1)
  assert.equal(provider.calls.create.length, 1)
  const created = await getEventById(adapter, local)
  assert.equal(created.external_event_id, 'new-1')
  assert.equal(created.external_etag, 'etag-new')
  assert.equal(created.sync_status, 'synced')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 0)

  // Edit + queue update.
  await updateEvent(adapter, local, { title: 'Edited local event', sync_status: 'pending_update' }, { now: NOW })
  state.remoteEvents = [remoteEvent({ external_event_id: 'new-1', external_uid: 'new-1', title: 'Edited local event', start_at: localDT(2, 12, 9), end_at: localDT(2, 12, 10), external_etag: 'etag-new', external_updated_at: NOW_ISO })]
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: local, action: 'update', external_event_id: 'new-1' }, { now: NOW })
  const updatedSync = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 120000) })
  assert.equal(updatedSync.status, 'success')
  assert.equal(provider.calls.update.length, 1)
  assert.equal(provider.calls.update[0].externalId, 'new-1')
  assert.equal((await getEventById(adapter, local)).sync_status, 'synced')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 0)

  // Queue delete, remove local row, then push delete.
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: local, action: 'delete', external_event_id: 'new-1' }, { now: NOW })
  await deleteEventRow(adapter, local)
  state.remoteEvents = []
  const deletedSync = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 180000) })
  assert.equal(deletedSync.status, 'success')
  assert.equal(provider.calls.delete.length, 1)
  assert.equal(provider.calls.delete[0].externalId, 'new-1')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 0)

  // Push failure keeps the queue entry with an error for retry.
  const local2 = insertLocalEvent(db, {
    title: 'Retry me',
    start_at: localDT(2, 13, 9),
    end_at: localDT(2, 13, 10),
    source: 'google',
    external_calendar_id: calendar.id,
    sync_status: 'pending'
  })
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: local2, action: 'create' }, { now: NOW })
  state.createError = Object.assign(new Error('Server error'), { status: 500, code: 'server_error' })
  const failedPush = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 240000) })
  assert.equal(failedPush.status, 'error')
  assert.equal(failedPush.error_code, 'server_error')
  const queued = await listSyncQueue(adapter, account.id, calendar.id)
  assert.equal(queued.length, 1)
  assert.equal(queued[0].attempts, 1)
  assert.equal(queued[0].last_error, 'Server error')
  state.createError = null
  const retried = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 300000) })
  assert.equal(retried.status, 'success')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).length, 0)
  assert.equal((await getEventById(adapter, local2)).external_event_id, 'new-1')
  db.close()
})

test('authentication, rate limit and network errors are classified with retry guidance', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)
  const account = await createAccount(adapter, { provider: 'google', email: 'me@example.com', access_token: 'token', refresh_token: 'refresh' }, { now: NOW })
  await upsertExternalCalendar(adapter, account.id, { provider_calendar_id: 'primary', name: 'Primary', can_write: true, sync_direction: 'two_way' }, { now: NOW })

  // Expired token and failed refresh -> needs_reauth.
  const state = { remoteEvents: [], refreshError: Object.assign(new Error('Invalid grant'), { status: 400, code: 'invalid_grant' }), fetchError: Object.assign(new Error('Unauthorized'), { status: 401, code: 'auth_expired' }) }
  const provider = createFakeProvider(state)
  const authResult = await runAccountSync(adapter, account.id, provider, { now: NOW })
  assert.equal(authResult.status, 'error')
  assert.equal(authResult.error_code, 'auth_expired')
  assert.match(authResult.error_message, /Reconnect/)
  const needsReauth = await getAccount(adapter, account.id)
  assert.equal(needsReauth.auth_status, 'needs_reauth')
  assert.equal(needsReauth.last_sync_status, 'error')
  // A needs_reauth account is skipped without provider calls.
  const skipped = await runAccountSync(adapter, account.id, provider, { now: NOW })
  assert.equal(skipped.status, 'error')
  assert.equal(skipped.error_code, 'auth_required')
  assert.equal((await listSyncHistory(adapter, account.id)).length, 1)
  assert.equal((await listSyncHistory(adapter, account.id))[0].status, 'error')
  assert.equal((await listSyncHistory(adapter, account.id))[0].error_code, 'auth_expired')

  // Rate limit and network errors keep the account connected for retry.
  await updateAccount(adapter, account.id, { auth_status: 'connected' }, { now: NOW })
  const rateState = { fetchError: Object.assign(new Error('Too many requests'), { status: 429, code: 'rate_limited', retryAfter: '30' }) }
  const rateProvider = createFakeProvider(rateState)
  const rateResult = await runAccountSync(adapter, account.id, rateProvider, { now: NOW })
  assert.equal(rateResult.status, 'error')
  assert.equal(rateResult.error_code, 'rate_limited')
  const afterRate = await getAccount(adapter, account.id)
  assert.equal(afterRate.auth_status, 'connected')
  assert.equal(afterRate.last_sync_status, 'error')
  assert.match(afterRate.last_sync_error, /Too many requests/)

  const networkState = { fetchError: Object.assign(new TypeError('Failed to fetch'), { code: 'network' }) }
  const networkProvider = createFakeProvider(networkState)
  const networkResult = await runAccountSync(adapter, account.id, networkProvider, { now: NOW })
  assert.equal(networkResult.status, 'error')
  assert.equal(networkResult.error_code, 'network')
  assert.equal((await getAccount(adapter, account.id)).auth_status, 'connected')

  assert.equal(classifyError({ status: 401 }), 'auth')
  assert.equal(classifyError({ status: 403 }), 'auth')
  assert.equal(classifyError({ status: 429 }), 'rate_limit')
  assert.equal(classifyError({ status: 503 }), 'rate_limit')
  assert.equal(classifyError({ code: 'network' }), 'network')
  assert.equal(classifyError({ status: 500, message: 'oops' }), 'error')

  // syncAllAccounts skips disabled/unconnected accounts and aggregates results.
  const db2 = createCalendarTestDb()
  const adapter2 = createCalendarAdapter(db2)
  const good = await createAccount(adapter2, { provider: 'google', access_token: 't1' }, { now: NOW })
  const disabled = await createAccount(adapter2, { provider: 'google', access_token: 't2', sync_enabled: false }, { now: NOW })
  const broker = await createAccount(adapter2, { provider: 'microsoft', access_token: 't3', auth_status: 'needs_reauth' }, { now: NOW })
  const provider2 = createFakeProvider({ remoteEvents: [remoteEvent()], nextSyncToken: 's-1' })
  const all = await syncAllAccounts(adapter2, async acc => (acc.id === good.id ? provider2 : createFakeProvider({})), { now: NOW })
  assert.equal(all.synced, 1)
  assert.equal(all.failed, 0)
  assert.equal(all.accounts.length, 1)
  assert.ok(all.newConflicts.length >= 0)
  assert.equal(await getAccount(adapter2, disabled.id).then(row => row.last_sync_status), 'never')
  assert.equal(await getAccount(adapter2, broker.id).then(row => row.last_sync_status), 'never')
  db2.close()
  db.close()
})

test('full-snapshot ICS feed sync removes missing events and is read-only', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)
  const account = await createAccount(
    adapter,
    { provider: 'ics', feed_url: 'https://example.com/team.ics', display_name: 'Team feed' },
    { now: NOW }
  )
  const calendar = await upsertExternalCalendar(
    adapter,
    account.id,
    { provider_calendar_id: 'ics-feed', name: 'Team feed', can_write: false, sync_direction: 'read' },
    { now: NOW }
  )
  const feedEvent = remoteEvent({
    external_event_id: 'feed-1',
    external_uid: 'feed-1',
    title: 'Feed meeting',
    external_etag: 'hash-1',
    external_updated_at: null
  })
  const state = { remoteEvents: [feedEvent], nextSyncToken: '', fullSnapshot: true }
  const provider = createFakeProvider(state)
  const first = await runAccountSync(adapter, account.id, provider, { now: NOW })
  assert.equal(first.status, 'success')
  assert.equal(first.imported_count, 1)
  const imported = await findExternalEvent(adapter, calendar.id, 'feed-1')
  assert.equal(imported.is_read_only, 1)
  assert.equal(imported.source, 'ics')

  // Unchanged full snapshot is idempotent.
  const second = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 60000) })
  assert.equal(second.imported_count, 0)
  assert.equal(second.updated_count, 0)
  assert.equal(second.deleted_count, 0)
  assert.equal(count(db, 'events'), 1)

  // Event disappears from the feed -> removed locally.
  state.remoteEvents = []
  const third = await runAccountSync(adapter, account.id, provider, { now: new Date(NOW.getTime() + 120000) })
  assert.equal(third.status, 'success')
  assert.equal(third.deleted_count, 1)
  assert.equal(count(db, 'events'), 0)
  assert.equal(provider.calls.create.length, 0, 'read-only calendars never push')
  db.close()
})
