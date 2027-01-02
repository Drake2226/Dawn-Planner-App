import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA_STATEMENTS } from '../../src/database/schema/schema.js'
import { CALENDAR_BATCH7_ALTERS } from '../../src/database/schema/calendarBatch7Schema.js'
import { TASK_FOUNDATION_BATCH1_ALTERS } from '../../src/database/schema/taskSchema.js'
import {
  createAccount,
  getAccount,
  updateAccount,
  deleteAccount,
  listAccounts,
  upsertExternalCalendar,
  listExternalCalendars,
  updateExternalCalendar,
  setCalendarVisibility,
  listSyncHistory,
  startSyncHistory,
  finishSyncHistory,
  createSyncConflict,
  listSyncConflicts,
  resolveSyncConflict,
  enqueueSyncOperation,
  listSyncQueue,
  markSyncQueueError,
  removeSyncQueueItem,
  insertEvent,
  getEventById,
  updateEvent,
  findExternalEvent,
  replaceEventOverrides,
  listEventOverrides,
  importIcsEvents,
  createSavedLocation,
  listSavedLocations,
  getSavedLocation,
  updateSavedLocation,
  deleteSavedLocation,
  createLocationReminder,
  getLocationReminder,
  listLocationReminders,
  updateLocationReminder,
  setLocationReminderEnabled,
  deleteLocationReminder,
  listLocationTriggerLog,
  applyLocationEvent,
  snoozeLocationReminder,
  dismissLocationReminder,
  completeLocationReminder,
  logGeofenceRegistration,
  setLocationNotificationId
} from '../../src/services/calendarEngine.js'
import {
  collectCalendarItems,
  previewCandidateConflicts,
  recheckRangeConflicts,
  persistConflictList,
  listScheduleConflicts,
  getScheduleConflict,
  scheduleConflictStats,
  resolveScheduleConflict,
  reopenScheduleConflict,
  acknowledgeConflicts,
  listConflictHistory
} from '../../src/services/calendarConflictEngine.js'
import { parseIcs } from '../../src/utils/calendar/ics.js'
import {
  NOW,
  NOW_ISO,
  localDT,
  createCalendarAdapter,
  createCalendarTestDb,
  insertLocalEvent,
  insertTask,
  insertBlock,
  all,
  get,
  count
} from './helpers/calendarTestUtils.mjs'

test('external accounts and calendars manage lifecycle, cascades and event conversion', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)

  assert.deepEqual(await listAccounts(adapter), [])
  await assert.rejects(() => createAccount(adapter, { provider: 'yahoo' }), /supported calendar provider/)
  await assert.rejects(() => createAccount(adapter, { provider: 'ics', feed_url: 'ftp://example.com/a.ics' }), /valid ICS feed URL/)

  const google = await createAccount(
    adapter,
    {
      provider: 'google',
      email: 'me@example.com',
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      token_expires_at: new Date(NOW.getTime() + 3600000).toISOString(),
      scopes: 'calendar'
    },
    { now: NOW }
  )
  assert.equal(google.provider, 'google')
  assert.equal(google.email, 'me@example.com')
  assert.equal(google.display_name, 'me@example.com')
  assert.equal(google.auth_status, 'connected')
  assert.equal(google.sync_enabled, 1)
  assert.equal(google.last_sync_status, 'never')
  assert.equal(google.created_at, NOW_ISO)

  const icsAccount = await createAccount(
    adapter,
    { provider: 'ics', feed_url: 'https://example.com/team.ics', display_name: 'Team feed', sync_enabled: false },
    { now: NOW }
  )
  assert.equal(icsAccount.provider, 'ics')
  assert.equal(icsAccount.sync_enabled, 0)
  assert.equal(icsAccount.display_name, 'Team feed')
  assert.equal((await listAccounts(adapter)).length, 2)

  await assert.rejects(() => updateAccount(adapter, 999, { email: 'x' }), /not found/)
  await assert.rejects(() => updateAccount(adapter, google.id, { auth_status: 'weird' }), /authentication status/)
  await assert.rejects(() => updateAccount(adapter, google.id, { sync_enabled: true, last_sync_status: 'weird' }), /sync status/)
  const updatedAccount = await updateAccount(
    adapter,
    google.id,
    {
      email: 'new@example.com',
      auth_status: 'needs_reauth',
      last_sync_status: 'error',
      last_sync_error: 'Expired',
      sync_enabled: 0
    },
    { now: NOW }
  )
  assert.equal(updatedAccount.email, 'new@example.com')
  assert.equal(updatedAccount.auth_status, 'needs_reauth')
  assert.equal(updatedAccount.last_sync_status, 'error')
  assert.equal(updatedAccount.sync_enabled, 0)

  await assert.rejects(() => upsertExternalCalendar(adapter, 999, { provider_calendar_id: 'x' }), /account not found/)
  await assert.rejects(() => upsertExternalCalendar(adapter, google.id, {}), /Calendar id is required/)

  const primary = await upsertExternalCalendar(
    adapter,
    google.id,
    { provider_calendar_id: 'primary', name: 'Primary', color: '#ff0000', timezone: 'Asia/Manila', is_primary: true, can_write: true },
    { now: NOW }
  )
  assert.equal(primary.name, 'Primary')
  assert.equal(primary.is_primary, 1)
  assert.equal(primary.can_write, 1)
  assert.equal(primary.visible, 1)
  assert.equal(primary.sync_direction, 'read')

  // Upserting the same provider id updates instead of duplicating.
  const renamed = await upsertExternalCalendar(
    adapter,
    google.id,
    { provider_calendar_id: 'primary', name: 'Main calendar', can_write: true },
    { now: NOW }
  )
  assert.equal(renamed.id, primary.id)
  assert.equal(renamed.name, 'Main calendar')
  const work = await upsertExternalCalendar(
    adapter,
    google.id,
    { provider_calendar_id: 'work', name: 'Work', sync_direction: 'two_way', can_write: true },
    { now: NOW }
  )
  const hidden = await upsertExternalCalendar(
    adapter,
    google.id,
    { provider_calendar_id: 'holidays', name: 'Holidays', visible: false, can_write: false },
    { now: NOW }
  )
  assert.equal(hidden.can_write, 0)
  const list = await listExternalCalendars(adapter, { accountId: google.id })
  assert.equal(list.length, 3)
  assert.equal(list[0].account_provider, 'google')
  assert.equal(list[0].account_email, 'new@example.com')
  assert.equal((await listExternalCalendars(adapter, { visibleOnly: true })).some(row => row.id === hidden.id), false)
  await assert.rejects(() => updateExternalCalendar(adapter, primary.id, { sync_direction: 'sideways' }), /sync direction/)
  await assert.rejects(() => updateExternalCalendar(adapter, 999, { name: 'x' }), /not found/)
  const updatedCal = await updateExternalCalendar(adapter, work.id, { name: 'Work sync', sync_token: 'tok-1' }, { now: NOW })
  assert.equal(updatedCal.name, 'Work sync')
  assert.equal(updatedCal.sync_token, 'tok-1')
  const hiddenOff = await setCalendarVisibility(adapter, work.id, false, { now: NOW })
  assert.equal(hiddenOff.visible, 0)

  // Imported event with override, queue entry and sync conflict.
  const imported = await insertEvent(
    adapter,
    {
      title: 'Synced meeting',
      start_at: localDT(2, 10, 9),
      end_at: localDT(2, 10, 10),
      source: 'google',
      external_calendar_id: work.id,
      external_event_id: 'g-1',
      external_uid: 'g-1',
      external_etag: 'etag-1',
      sync_status: 'synced',
      is_read_only: 1,
      last_synced_at: NOW_ISO
    },
    { now: NOW }
  )
  assert.equal(imported.source, 'google')
  assert.equal(imported.is_read_only, 1)
  assert.equal((await findExternalEvent(adapter, work.id, 'g-1')).id, imported.id)
  await replaceEventOverrides(adapter, imported.id, [
    { occurrence_date: '2025-02-17', is_cancelled: 1 },
    { occurrence_date: '2025-02-24', override_start_at: localDT(2, 24, 11), override_end_at: localDT(2, 24, 12), override_title: 'Moved' }
  ], { now: NOW })
  assert.equal((await listEventOverrides(adapter, imported.id)).length, 2)
  assert.equal((await listEventOverrides(adapter, [imported.id])).length, 2)
  assert.equal((await listEventOverrides(adapter, [])).length, 0)
  await enqueueSyncOperation(adapter, { account_id: google.id, calendar_id: work.id, event_id: imported.id, action: 'create' }, { now: NOW })
  await createSyncConflict(
    adapter,
    {
      account_id: google.id,
      calendar_id: work.id,
      local_event_id: imported.id,
      external_event_id: 'g-1',
      local_snapshot: { title: 'Local edit' },
      remote_snapshot: { title: 'Remote edit' }
    },
    { now: NOW }
  )
  await startSyncHistory(adapter, { account_id: google.id, trigger: 'manual' }, { now: NOW })

  // Disconnect while keeping events: events become local, account data cascades.
  await assert.rejects(() => deleteAccount(adapter, 999), /not found/)
  const disconnected = await deleteAccount(adapter, google.id, { keepEvents: true })
  assert.equal(disconnected.deleted, true)
  assert.equal(disconnected.calendarIds.length, 3)
  assert.equal(await getAccount(adapter, google.id), null)
  assert.equal(count(db, 'external_calendars'), 0)
  assert.equal(count(db, 'calendar_sync_history'), 0)
  assert.equal(count(db, 'calendar_sync_conflicts'), 0)
  assert.equal(count(db, 'calendar_sync_queue'), 0)
  const converted = get(db, 'SELECT * FROM events WHERE id = ?', [imported.id])
  assert.equal(converted.source, 'local')
  assert.equal(converted.external_calendar_id, null)
  assert.equal(converted.external_event_id, null)
  assert.equal(converted.external_etag, '')
  assert.equal(converted.sync_status, 'local')
  assert.equal(converted.is_read_only, 0)
  assert.equal(converted.last_synced_at, null)
  assert.equal(count(db, 'event_recurrence_overrides'), 2)

  // Disconnect while removing imported events.
  await updateAccount(adapter, icsAccount.id, { sync_enabled: 1 }, { now: NOW })
  const feedCal = await upsertExternalCalendar(adapter, icsAccount.id, { provider_calendar_id: 'ics-feed', name: 'Feed', can_write: false })
  const feedEvent = await insertEvent(
    adapter,
    {
      title: 'Feed event',
      start_at: localDT(2, 11, 9),
      end_at: localDT(2, 11, 10),
      source: 'ics',
      external_calendar_id: feedCal.id,
      external_event_id: 'feed-1',
      sync_status: 'synced',
      is_read_only: 1
    },
    { now: NOW }
  )
  await replaceEventOverrides(adapter, feedEvent.id, [{ occurrence_date: '2025-02-11', is_cancelled: 1 }], { now: NOW })
  await deleteAccount(adapter, icsAccount.id, { keepEvents: false })
  assert.equal(count(db, 'events'), 1, 'only the converted local event remains')
  assert.equal(get(db, 'SELECT id FROM events WHERE id = ?', [feedEvent.id]), undefined)
  assert.equal(count(db, 'event_recurrence_overrides'), 2, 'deleted event overrides were removed')
  db.close()
})

test('sync history, conflicts, queue operations and ICS import deduplicate correctly', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)
  const account = await createAccount(adapter, { provider: 'google', email: 'sync@example.com' }, { now: NOW })
  const calendar = await upsertExternalCalendar(adapter, account.id, { provider_calendar_id: 'primary', name: 'Primary', can_write: true, sync_direction: 'two_way' }, { now: NOW })

  const history = await startSyncHistory(adapter, { account_id: account.id, trigger: 'manual', direction: 'two_way' }, { now: NOW })
  assert.equal(history.status, 'running')
  assert.equal(history.trigger, 'manual')
  const finished = await finishSyncHistory(
    adapter,
    history.id,
    { status: 'partial', imported_count: 2, updated_count: 1, exported_count: 1, deleted_count: 1, conflicts_count: 2, error_code: 'rate_limited', error_message: 'Slow down' },
    { now: NOW }
  )
  assert.equal(finished.status, 'partial')
  assert.equal(finished.imported_count, 2)
  assert.equal(finished.finished_at, NOW_ISO)
  assert.equal((await listSyncHistory(adapter, null, 5)).length, 1)
  assert.equal((await listSyncHistory(adapter)).length, 1)

  await createSyncConflict(adapter, { account_id: account.id, external_event_id: 'evt-1', local_snapshot: { title: 'L' }, remote_snapshot: { title: 'R' } }, { now: NOW })
  await createSyncConflict(adapter, { account_id: account.id, external_event_id: 'evt-1', local_snapshot: { title: 'L2' } }, { now: NOW })
  const syncConflicts = await listSyncConflicts(adapter, { status: 'open' })
  assert.equal(syncConflicts.length, 1, 'open sync conflict for the same event is updated in place')
  assert.equal(JSON.parse(syncConflicts[0].local_snapshot).title, 'L2')
  assert.equal((await resolveSyncConflict(adapter, syncConflicts[0].id, { resolution: 'keep local', status: 'resolved_local' }, { now: NOW })).status, 'resolved_local')
  assert.equal((await listSyncConflicts(adapter, { status: 'open' })).length, 0)
  assert.equal((await listSyncConflicts(adapter, { accountId: account.id })).length, 1)

  // Queue collapsing: create + update => one create; create + delete => none.
  const e1 = await insertEvent(adapter, { title: 'Queue 1', start_at: localDT(2, 10, 9), end_at: localDT(2, 10, 10) }, { now: NOW })
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: e1.id, action: 'create' }, { now: NOW })
  const collapsed = await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: e1.id, action: 'update', payload: { a: 1 } }, { now: NOW })
  assert.equal(collapsed.action, 'create')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).filter(row => row.event_id === e1.id).length, 1)

  const e2 = await insertEvent(adapter, { title: 'Queue 2', start_at: localDT(2, 10, 11), end_at: localDT(2, 10, 12) }, { now: NOW })
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: e2.id, action: 'create' }, { now: NOW })
  const skipped = await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: e2.id, action: 'delete' }, { now: NOW })
  assert.equal(skipped.skipped, true)
  assert.equal(skipped.reason, 'never_pushed')
  assert.equal((await listSyncQueue(adapter, account.id, calendar.id)).filter(row => row.event_id === e2.id).length, 0)

  const e3 = await insertEvent(
    adapter,
    { title: 'Queue 3', start_at: localDT(2, 10, 13), end_at: localDT(2, 10, 14), external_calendar_id: calendar.id, external_event_id: 'ext-3', sync_status: 'synced' },
    { now: NOW }
  )
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: e3.id, action: 'update', external_event_id: 'ext-3' }, { now: NOW })
  await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: e3.id, action: 'update', external_event_id: 'ext-3', payload: { b: 2 } }, { now: NOW })
  assert.equal((await listSyncQueue(adapter, null, calendar.id)).filter(row => row.event_id === e3.id).length, 1)
  const deleteQueued = await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: e3.id, action: 'delete', external_event_id: 'ext-3' }, { now: NOW })
  assert.equal(deleteQueued.action, 'delete')
  const afterDelete = (await listSyncQueue(adapter, null, calendar.id)).filter(row => row.event_id === e3.id)
  assert.equal(afterDelete.length, 1)
  assert.equal(afterDelete[0].action, 'delete')
  assert.equal(afterDelete[0].external_event_id, 'ext-3')
  await assert.rejects(() => enqueueSyncOperation(adapter, { action: 'explode' }), /Unsupported sync action/)
  const failed = await markSyncQueueError(adapter, afterDelete[0].id, 'Server unavailable', { now: NOW })
  assert.equal(failed.attempts, 1)
  assert.equal(failed.last_error, 'Server unavailable')
  await removeSyncQueueItem(adapter, afterDelete[0].id)
  assert.equal((await listSyncQueue(adapter)).filter(row => row.event_id === e3.id).length, 0)

  // ICS file import dedupes by UID and updates on re-import.
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:import-1@example.com',
    'SUMMARY:Imported meeting',
    'DTSTART:20250212T090000',
    'DTEND:20250212T100000',
    'RRULE:FREQ=DAILY;COUNT=3',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:import-1@example.com',
    'RECURRENCE-ID:20250213T090000',
    'SUMMARY:Imported meeting (moved)',
    'DTSTART:20250213T110000',
    'DTEND:20250213T120000',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')
  const parsed = parseIcs(ics)
  const firstImport = await importIcsEvents(adapter, { events: parsed.events, source: 'ics' }, { now: NOW })
  assert.equal(firstImport.created, 1)
  assert.equal(firstImport.updated, 0)
  const importedRow = get(db, 'SELECT * FROM events WHERE external_uid = ?', ['import-1@example.com'])
  assert.equal(importedRow.source, 'ics')
  assert.equal(importedRow.sync_status, 'local')
  assert.equal(importedRow.external_event_id, null)
  assert.equal(importedRow.title, 'Imported meeting')
  assert.equal(importedRow.recurrence, 'daily')
  assert.equal(importedRow.external_rrule, 'FREQ=DAILY;COUNT=3')
  const importedOverrides = all(db, 'SELECT * FROM event_recurrence_overrides WHERE event_id = ?', [importedRow.id])
  assert.equal(importedOverrides.length, 1)
  assert.equal(importedOverrides[0].occurrence_date, '2025-02-13')
  assert.equal(importedOverrides[0].override_start_at, '2025-02-13T11:00')

  const secondImport = await importIcsEvents(
    adapter,
    { events: [{ ...parsed.events[0], title: 'Imported meeting v2', overrides: [] }], source: 'ics' },
    { now: NOW }
  )
  assert.equal(secondImport.created, 0)
  assert.equal(secondImport.updated, 1)
  assert.equal(count(db, 'events', 'WHERE external_uid = ?', ['import-1@example.com']), 1)
  assert.equal(get(db, 'SELECT title FROM events WHERE external_uid = ?', ['import-1@example.com']).title, 'Imported meeting v2')
  assert.equal(count(db, 'event_recurrence_overrides', 'WHERE event_id = ?', [importedRow.id]), 0)

  // Feed imports scope dedupe to the external calendar id.
  const feedAccount = await createAccount(adapter, { provider: 'ics', feed_url: 'https://example.com/feed.ics' }, { now: NOW })
  const cal = await upsertExternalCalendar(adapter, feedAccount.id, { provider_calendar_id: 'ics-feed', name: 'Feed', can_write: false, sync_direction: 'read' }, { now: NOW })
  const feedImport = await importIcsEvents(adapter, { events: parsed.events, source: 'ics', calendarId: cal.id }, { now: NOW })
  assert.equal(feedImport.created, 1)
  const feedRow = get(db, 'SELECT * FROM events WHERE external_calendar_id = ?', [cal.id])
  assert.equal(feedRow.source, 'ics')
  assert.equal(feedRow.sync_status, 'synced')
  assert.equal(feedRow.is_read_only, 1)
  assert.equal(feedRow.external_event_id, 'import-1@example.com')
  assert.equal(feedRow.last_synced_at, NOW_ISO)
  const feedAgain = await importIcsEvents(adapter, { events: parsed.events, source: 'ics', calendarId: cal.id }, { now: NOW })
  assert.equal(feedAgain.updated, 1)
  assert.equal(count(db, 'events', 'WHERE external_calendar_id = ?', [cal.id]), 1)
  await assert.rejects(() => importIcsEvents(adapter, { events: parsed.events, calendarId: 999 }), /External calendar not found/)
  await assert.rejects(() => updateEvent(adapter, 999, { title: 'x' }), /Event not found/)
  const patched = await updateEvent(adapter, importedRow.id, { title: 'Patched', all_day: true, reminder_minutes: '30' }, { now: NOW })
  assert.equal(patched.title, 'Patched')
  assert.equal(patched.all_day, 1)
  assert.equal(patched.reminder_minutes, 30)
  db.close()
})

test('saved locations and location reminders validate, persist geofence state and clean up logs', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)

  assert.deepEqual(await listSavedLocations(adapter), [])
  await assert.rejects(() => createSavedLocation(adapter, { name: '', latitude: 1, longitude: 1 }), /name/i)
  await assert.rejects(() => createSavedLocation(adapter, { name: 'Bad', latitude: 100, longitude: 1 }), /Latitude/)
  const home = await createSavedLocation(
    adapter,
    { name: 'Home', kind: 'home', address: '123 Main St', latitude: 14.5995, longitude: 120.9842, radius_m: 150, color: '#ffeedd' },
    { now: NOW }
  )
  assert.equal(home.kind, 'home')
  assert.equal(home.radius_m, 150)
  assert.equal(home.created_at, NOW_ISO)
  const depot = await createSavedLocation(
    adapter,
    { name: 'Supermarket', kind: 'supermarket', address: 'Market Rd', latitude: 14.61, longitude: 121.0, radius_m: 5 },
    { now: NOW }
  )
  assert.equal(depot.radius_m, 20, 'radius is clamped to the minimum')
  const listed = await listSavedLocations(adapter)
  assert.equal(listed.length, 2)
  assert.equal(listed[0].reminder_count, 0)
  await assert.rejects(() => updateSavedLocation(adapter, 999, { name: 'x' }), /not found/)
  const moved = await updateSavedLocation(adapter, depot.id, { name: 'Wet Market', radius_m: 120, touchLastUsed: true }, { now: NOW })
  assert.equal(moved.name, 'Wet Market')
  assert.equal(moved.latitude, 14.61)
  assert.equal(moved.reminder_count, undefined)
  assert.equal(moved.last_used_at, NOW_ISO)

  // Reminder validation and linking.
  await assert.rejects(() => createLocationReminder(adapter, { title: '', latitude: 1, longitude: 1 }), /title/i)
  await assert.rejects(() => createLocationReminder(adapter, { title: 'X', latitude: 14.6, longitude: 120.98, location_id: 999 }), /Saved location not found/)
  await assert.rejects(
    () => createLocationReminder(adapter, { title: 'X', latitude: 14.6, longitude: 120.98, linked_type: 'event', linked_id: 999 }),
    /linked event/i
  )
  const eventId = insertLocalEvent(db, { title: 'Grocery run', start_at: localDT(2, 10, 17), end_at: localDT(2, 10, 18) })
  const taskId = insertTask(db, { title: 'Buy milk', due_date: '2025-02-10' })
  const arrive = await createLocationReminder(
    adapter,
    {
      title: 'Remember groceries',
      body: 'Milk, eggs, bread',
      location_id: depot.id,
      latitude: 14.61,
      longitude: 121.0,
      radius_m: 120,
      trigger_type: 'arrive',
      linked_type: 'event',
      linked_id: eventId,
      cooldown_seconds: 1800
    },
    { now: NOW }
  )
  assert.equal(arrive.location_id, depot.id)
  assert.equal(arrive.location_name, 'Wet Market', 'saved location name fills the snapshot')
  assert.equal(arrive.address, 'Market Rd')
  assert.equal(arrive.trigger_type, 'arrive')
  assert.equal(arrive.enabled, 1)
  assert.equal(arrive.inside_state, -1)
  assert.equal(get(db, 'SELECT last_used_at FROM saved_locations WHERE id = ?', [depot.id]).last_used_at, NOW_ISO)
  assert.equal((await listSavedLocations(adapter)).find(row => row.id === depot.id).reminder_count, 1)

  const depart = await createLocationReminder(
    adapter,
    { title: 'Submit report', latitude: 14.61, longitude: 121.0, radius_m: 120, trigger_type: 'depart', linked_type: 'task', linked_id: taskId, location_name: 'Market' },
    { now: NOW }
  )
  const nearby = await createLocationReminder(
    adapter,
    { title: 'Near the gym', latitude: 14.65, longitude: 121.0, radius_m: 200, trigger_type: 'nearby', location_name: 'Gym' },
    { now: NOW }
  )
  assert.equal((await listLocationReminders(adapter)).length, 3)
  assert.equal((await listLocationReminders(adapter, { linkedType: 'event', linkedId: eventId })).length, 1)
  assert.equal((await listLocationReminders(adapter, { locationId: depot.id })).length, 1)
  assert.equal((await listLocationReminders(adapter, { enabledOnly: true })).length, 3)
  assert.equal((await getLocationReminder(adapter, arrive.id)).saved_location_name, 'Wet Market')

  // Updating validates and preserves existing fields.
  await assert.rejects(() => updateLocationReminder(adapter, 999, { title: 'x' }), /not found/)
  await assert.rejects(() => updateLocationReminder(adapter, arrive.id, { title: ' ' }), /title/i)
  const renamed = await updateLocationReminder(adapter, arrive.id, { title: 'Buy groceries', trigger_type: 'arrive' }, { now: NOW })
  assert.equal(renamed.title, 'Buy groceries')
  assert.equal(renamed.latitude, 14.61)
  assert.equal(renamed.linked_id, eventId)
  const snoozedManually = await setLocationReminderEnabled(adapter, depart.id, false, { now: NOW })
  assert.equal(snoozedManually.enabled, 0)
  await assert.rejects(() => setLocationReminderEnabled(adapter, 999, false), /not found/)

  // Arrival geofence: enter triggers once, staying inside is ignored, exit recorded.
  const positionInside = { latitude: 14.6105, longitude: 121.0, accuracy: 10 }
  const enterResult = await applyLocationEvent(adapter, arrive.id, positionInside, { now: NOW })
  assert.equal(enterResult.evaluation.transition, 'enter')
  assert.equal(enterResult.evaluation.shouldNotify, true)
  assert.equal(enterResult.reminder.inside_state, 1)
  assert.equal(enterResult.reminder.last_triggered_at, NOW_ISO)
  assert.equal(enterResult.reminder.last_entered_at, NOW_ISO)
  assert.equal(count(db, 'location_trigger_log', "WHERE reminder_id = ? AND event_type = 'enter'", [arrive.id]), 1)
  assert.equal(count(db, 'location_trigger_log', "WHERE reminder_id = ? AND event_type = 'notify'", [arrive.id]), 1)
  await setLocationNotificationId(adapter, arrive.id, 4321, { now: NOW })
  assert.equal(get(db, 'SELECT last_notification_id FROM location_reminders WHERE id = ?', [arrive.id]).last_notification_id, 4321)

  const later = new Date(NOW.getTime() + 5 * 60000)
  const stay = await applyLocationEvent(adapter, arrive.id, positionInside, { now: later })
  assert.equal(stay.evaluation.transition, null)
  assert.equal(stay.evaluation.shouldNotify, false)
  assert.equal(stay.reminder.last_triggered_at, NOW_ISO)
  assert.equal(count(db, 'location_trigger_log', "WHERE reminder_id = ? AND event_type = 'notify'", [arrive.id]), 1)

  const outside = { latitude: 14.65, longitude: 121.0, accuracy: 10 }
  const leave = await applyLocationEvent(adapter, arrive.id, outside, { now: new Date(NOW.getTime() + 10 * 60000) })
  assert.equal(leave.evaluation.transition, 'exit')
  assert.equal(leave.evaluation.shouldNotify, false)
  assert.equal(leave.reminder.inside_state, 0)

  // Cooldown suppresses re-entry within 30 minutes; snooze also suppresses.
  const tooSoon = await applyLocationEvent(adapter, arrive.id, positionInside, { now: new Date(NOW.getTime() + 11 * 60000) })
  assert.equal(tooSoon.evaluation.reason, 'cooldown')
  assert.equal(tooSoon.evaluation.shouldNotify, false)
  assert.equal(count(db, 'location_trigger_log', "WHERE reminder_id = ? AND event_type = 'cooldown_skipped'", [arrive.id]), 1)
  await applyLocationEvent(adapter, arrive.id, outside, { now: new Date(NOW.getTime() + 12 * 60000) })
  const snoozed = await snoozeLocationReminder(adapter, arrive.id, new Date(NOW.getTime() + 60 * 60000).toISOString(), { now: new Date(NOW.getTime() + 13 * 60000) })
  assert.ok(snoozed.snoozed_until)
  assert.equal(snoozed.last_triggered_at, null)
  const snoozeBlocked = await applyLocationEvent(adapter, arrive.id, positionInside, { now: new Date(NOW.getTime() + 14 * 60000) })
  assert.equal(snoozeBlocked.evaluation.reason, 'snoozed')
  assert.equal(snoozeBlocked.evaluation.shouldNotify, false)
  await assert.rejects(() => snoozeLocationReminder(adapter, 999, null), /not found/)
  await dismissLocationReminder(adapter, arrive.id, { now: NOW })
  assert.equal(count(db, 'location_trigger_log', "WHERE reminder_id = ? AND event_type = 'dismissed'", [arrive.id]), 1)

  // Departure triggers on exit only (enable it again and place user inside first).
  await setLocationReminderEnabled(adapter, depart.id, true, { now: NOW })
  const departEnter = await applyLocationEvent(adapter, depart.id, positionInside, { now: NOW })
  assert.equal(departEnter.evaluation.transition, 'enter')
  assert.equal(departEnter.evaluation.shouldNotify, false)
  const departExit = await applyLocationEvent(adapter, depart.id, outside, { now: new Date(NOW.getTime() + 5 * 60000) })
  assert.equal(departExit.evaluation.transition, 'exit')
  assert.equal(departExit.evaluation.shouldNotify, true)
  assert.equal(count(db, 'location_trigger_log', "WHERE reminder_id = ? AND event_type = 'notify'", [depart.id]), 1)

  // Nearby triggers when inside and does not repeat while staying nearby.
  const nearInside = await applyLocationEvent(adapter, nearby.id, { latitude: 14.6505, longitude: 121.0, accuracy: 5 }, { now: NOW })
  assert.equal(nearInside.evaluation.shouldNotify, true)
  const nearAgain = await applyLocationEvent(adapter, nearby.id, { latitude: 14.6505, longitude: 121.0, accuracy: 5 }, { now: new Date(NOW.getTime() + 5 * 60000) })
  assert.equal(nearAgain.evaluation.shouldNotify, false)
  assert.equal(nearAgain.evaluation.reason, 'already_inside')

  // Registration log and completion disable the reminder.
  await logGeofenceRegistration(adapter, nearby.id, 'registered', 'Registered 1 geofence', { now: NOW })
  await logGeofenceRegistration(adapter, nearby.id, 'unregistered', 'Removed 1 geofence', { now: NOW })
  const completed = await completeLocationReminder(adapter, nearAgain.reminder.id, { now: NOW })
  assert.equal(completed.enabled, 0)
  assert.equal(count(db, 'location_trigger_log', "WHERE reminder_id = ? AND event_type = 'completed'", [nearby.id]), 1)
  await assert.rejects(() => completeLocationReminder(adapter, 999), /not found/)
  await assert.rejects(() => applyLocationEvent(adapter, 999, positionInside), /not found/)
  const logs = await listLocationTriggerLog(adapter, nearby.id, 50)
  assert.ok(logs.length >= 5)
  assert.ok((await listLocationTriggerLog(adapter, null, 100)).length >= logs.length)

  // Deleting a saved location detaches reminders but keeps their snapshot.
  await deleteSavedLocation(adapter, depot.id)
  assert.equal(get(db, 'SELECT id FROM saved_locations WHERE id = ?', [depot.id]), undefined)
  const detached = get(db, 'SELECT * FROM location_reminders WHERE id = ?', [arrive.id])
  assert.equal(detached.location_id, null)
  assert.equal(detached.location_name, 'Wet Market')
  assert.equal(detached.latitude, 14.61)

  // Deleting a reminder cascades its trigger log.
  await deleteLocationReminder(adapter, arrive.id)
  assert.equal(count(db, 'location_trigger_log', 'WHERE reminder_id = ?', [arrive.id]), 0)
  assert.equal(get(db, 'SELECT id FROM location_reminders WHERE id = ?', [arrive.id]), undefined)
  db.close()
})

test('conflict engine detects, persists, resolves and summarizes scheduling conflicts', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)

  // Local meeting 09:00-10:30 and recurring standup 10:00-10:30 every day with a cancelled occurrence.
  const meetingId = insertLocalEvent(db, {
    title: 'Meeting A',
    start_at: localDT(2, 10, 9),
    end_at: localDT(2, 10, 10, 30)
  })
  const standupId = insertLocalEvent(db, {
    title: 'Standup',
    start_at: localDT(2, 10, 10),
    end_at: localDT(2, 10, 10, 30),
    recurrence: 'daily'
  })
  db.prepare(
    `INSERT INTO event_recurrence_overrides (event_id, occurrence_date, is_cancelled, created_at, updated_at)
     VALUES (?, '2025-02-11', 1, ?, ?)`
  ).run(standupId, NOW_ISO, NOW_ISO)
  insertLocalEvent(db, {
    title: 'All day conference',
    start_at: localDT(2, 10, 0),
    end_at: localDT(2, 10, 23, 59),
    all_day: 1
  })
  const taskId = insertTask(db, {
    title: 'Study for exam',
    due_date: '2025-02-10',
    start_time: '09:30',
    end_time: '10:30',
    priority: 'high'
  })
  insertTask(db, {
    title: 'Cancelled task',
    due_date: '2025-02-10',
    start_time: '09:00',
    end_time: '10:00',
    status: 'cancelled'
  })
  insertBlock(db, {
    title: 'Deep work block',
    start_at: localDT(2, 10, 10, 15),
    end_at: localDT(2, 10, 11)
  })
  // External event overlapping at 10:05-10:20.
  const account = await createAccount(adapter, { provider: 'google', email: 'ext@example.com' }, { now: NOW })
  const cal = await upsertExternalCalendar(adapter, account.id, { provider_calendar_id: 'primary', name: 'Work', can_write: true }, { now: NOW })
  insertLocalEvent(db, {
    title: 'Client call',
    start_at: localDT(2, 10, 10, 5),
    end_at: localDT(2, 10, 10, 20),
    source: 'google',
    external_calendar_id: cal.id,
    external_event_id: 'ext-1',
    sync_status: 'synced'
  })

  const items = await collectCalendarItems(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-12', now: NOW })
  assert.ok(items.some(item => item.item_type === 'event' && item.id === meetingId))
  assert.ok(items.some(item => item.item_type === 'task' && item.id === taskId))
  assert.ok(items.some(item => item.item_type === 'time_block' && item.title === 'Deep work block'))
  assert.ok(items.some(item => item.title === 'Client call' && item.calendar_name === 'Work'))
  // Cancelled occurrence on Feb 11 is omitted; the Feb 12 occurrence is present when in range.
  const standupOccurrences = items.filter(item => item.id === standupId)
  assert.equal(standupOccurrences.some(item => item.start_at.startsWith('2025-02-11')), false)
  assert.ok(standupOccurrences.some(item => item.start_at.startsWith('2025-02-10')))
  assert.ok(standupOccurrences.some(item => item.start_at.startsWith('2025-02-12')))
  // Task without time or with cancelled status excluded.
  assert.equal(items.some(item => item.title === 'Cancelled task'), false)

  // Candidate preview: new event 10:00-11:00 overlaps several items.
  const preview = await previewCandidateConflicts(
    adapter,
    { id: null, item_type: 'event', title: 'Meeting B', start_at: localDT(2, 10, 10), end_at: localDT(2, 10, 11), all_day: 0 },
    { now: NOW, bufferMinutes: 0 }
  )
  assert.ok(preview.length >= 4)
  assert.ok(preview.some(conflict => conflict.secondary_title === 'Meeting A' && conflict.severity === 'high'))
  assert.ok(preview.some(conflict => conflict.secondary_item_type === 'task' && conflict.reason === 'task_overlap'))
  assert.ok(preview.some(conflict => conflict.secondary_item_type === 'time_block'))
  assert.ok(preview.some(conflict => conflict.secondary_title === 'Client call' && conflict.reason === 'external_overlap'))
  // Editing the same event does not conflict with itself.
  const selfPreview = await previewCandidateConflicts(
    adapter,
    { id: meetingId, item_type: 'event', title: 'Meeting A', start_at: localDT(2, 10, 8), end_at: localDT(2, 10, 8, 30), all_day: 0 },
    { now: NOW, bufferMinutes: 0 }
  )
  assert.equal(selfPreview.some(conflict => conflict.secondary_title === 'Meeting A'), false)
  // Buffer warning for a close but non-overlapping candidate.
  const bufferedPreview = await previewCandidateConflicts(
    adapter,
    { id: null, item_type: 'event', title: 'Buffer test', start_at: localDT(2, 10, 10, 40), end_at: localDT(2, 10, 11, 30), all_day: 0 },
    { now: NOW, bufferMinutes: 15, rangeStart: '2025-02-10', rangeEnd: '2025-02-10' }
  )
  assert.ok(bufferedPreview.some(conflict => conflict.reason === 'short_transition' && conflict.severity === 'low'))
  // All-day candidate never conflicts directly.
  const allDayPreview = await previewCandidateConflicts(
    adapter,
    { id: null, item_type: 'event', title: 'Holiday', start_at: localDT(2, 10, 0), end_at: localDT(2, 10, 23, 59), all_day: 1 },
    { now: NOW }
  )
  assert.equal(allDayPreview.length, 0)

  // Recheck whole range persists conflicts once and dedupes on rerun.
  const recheck = await recheckRangeConflicts(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-11', bufferMinutes: 0, now: NOW })
  assert.ok(recheck.detected.length > 0)
  assert.equal(recheck.newCount, recheck.detected.length)
  const totalStored = count(db, 'schedule_conflicts')
  assert.equal(totalStored, recheck.detected.length)
  const historyDetected = count(db, 'schedule_conflict_history', "WHERE action = 'detected'")
  assert.equal(historyDetected, recheck.detected.length)
  const rerun = await recheckRangeConflicts(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-11', bufferMinutes: 0, now: NOW })
  assert.equal(rerun.newCount, 0)
  assert.equal(count(db, 'schedule_conflicts'), totalStored)

  // Filters, stats and list ordering.
  const allConflicts = await listScheduleConflicts(adapter, { status: 'open', limit: 100 })
  assert.equal(allConflicts.length, totalStored)
  assert.equal(allConflicts[0].severity, 'high')
  const highOnly = await listScheduleConflicts(adapter, { severity: 'high' })
  assert.ok(highOnly.every(row => row.severity === 'high'))
  const externalOnly = await listScheduleConflicts(adapter, { source: 'google' })
  assert.ok(externalOnly.length >= 1)
  assert.ok(externalOnly.every(row => row.primary_source === 'google' || row.secondary_source === 'google'))
  const localOnly = await listScheduleConflicts(adapter, { source: 'local' })
  assert.ok(localOnly.length >= 1)
  const dateFiltered = await listScheduleConflicts(adapter, { from: '2025-02-10', to: '2025-02-10' })
  assert.ok(dateFiltered.length >= 1)
  const itemFiltered = await listScheduleConflicts(adapter, { itemType: 'task', itemId: taskId })
  assert.ok(itemFiltered.length >= 1)
  const upcoming = await listScheduleConflicts(adapter, { upcoming: true, today: '2025-02-10' })
  assert.equal(upcoming.length, totalStored)
  const stats = await scheduleConflictStats(adapter, { now: NOW })
  assert.equal(stats.total, totalStored)
  assert.equal(stats.open, totalStored)
  assert.equal(stats.unresolved, totalStored)
  assert.equal(stats.highPriority, allConflicts.filter(row => row.severity === 'high').length)
  assert.ok(stats.nextConflicts.length >= 1)

  // Resolve one conflict with history, dismiss another, reopen it.
  const target = allConflicts.find(row => row.severity === 'high')
  const resolved = await resolveScheduleConflict(
    adapter,
    target.id,
    { status: 'resolved', action: 'resolved', note: 'Moved meeting', newStartAt: localDT(2, 10, 11), newEndAt: localDT(2, 10, 12) },
    { now: NOW }
  )
  assert.equal(resolved.status, 'resolved')
  assert.equal(resolved.resolution_action, 'resolved')
  assert.equal(resolved.resolved_at, NOW_ISO)
  assert.equal(resolved.start_at, localDT(2, 10, 11))
  const resolvedHistory = await listConflictHistory(adapter, target.id)
  assert.equal(resolvedHistory[0].action, 'resolved')
  assert.equal(resolvedHistory[0].note, 'Moved meeting')
  assert.equal(resolvedHistory[0].previous_start_at, target.start_at)
  assert.equal(resolvedHistory[0].new_start_at, localDT(2, 10, 11))
  await assert.rejects(() => resolveScheduleConflict(adapter, 99999, {}), /Conflict not found/)
  await assert.rejects(() => reopenScheduleConflict(adapter, 99999), /Conflict not found/)
  const reopened = await reopenScheduleConflict(adapter, target.id, { now: NOW, note: 'Actually still blocked' })
  assert.equal(reopened.status, 'open')
  assert.equal(reopened.resolved_at, null)
  assert.equal((await listConflictHistory(adapter, target.id))[0].action, 'reopened')

  const dismissTarget = allConflicts.find(row => row.id !== target.id && row.status === 'open') || allConflicts.find(row => row.id !== target.id)
  const dismissed = await resolveScheduleConflict(adapter, dismissTarget.id, { status: 'dismissed', note: 'Not important' }, { now: NOW })
  assert.equal(dismissed.status, 'dismissed')
  assert.equal(dismissed.resolution_action, 'dismissed')
  const afterActions = await scheduleConflictStats(adapter, { now: NOW })
  assert.ok(afterActions.dismissed >= 1)
  assert.ok(afterActions.open >= 1)

  // Acknowledge (save anyway) persists and closes conflicts with history.
  const saveAnywayPreview = await previewCandidateConflicts(
    adapter,
    { id: null, item_type: 'event', title: 'Overlapping event', start_at: localDT(2, 12, 10), end_at: localDT(2, 12, 11), all_day: 0 },
    { now: NOW, rangeStart: '2025-02-12', rangeEnd: '2025-02-12' }
  )
  assert.ok(saveAnywayPreview.length >= 1)
  const acked = await acknowledgeConflicts(adapter, saveAnywayPreview, { now: NOW, note: 'Intentional double booking' })
  assert.equal(acked.length, saveAnywayPreview.length)
  assert.ok(acked.every(row => row.status === 'resolved' && row.resolution_action === 'save_anyway'))
  assert.equal((await listConflictHistory(adapter, acked[0].id))[0].action, 'save_anyway')
  assert.ok((await getScheduleConflict(adapter, acked[0].id)).resolved_at)

  // Persist list helper.
  const persisted = await persistConflictList(adapter, saveAnywayPreview, { now: NOW })
  assert.equal(persisted.conflicts.length, saveAnywayPreview.length)

  // Moving the conflicting event away auto-resolves open conflicts in range;
  // deleting a task removes its conflict from the open list.
  const openBefore = Number(get(db, "SELECT COUNT(*) AS total FROM schedule_conflicts WHERE status = 'open'").total)
  await updateEvent(adapter, meetingId, { start_at: localDT(2, 10, 14), end_at: localDT(2, 10, 15) }, { now: NOW })
  db.prepare("UPDATE tasks SET status = 'completed' WHERE id = ?").run(taskId)
  const afterMove = await recheckRangeConflicts(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-10', now: NOW })
  assert.ok(afterMove.autoResolvedCount >= 1)
  assert.ok(Number(get(db, "SELECT COUNT(*) AS total FROM schedule_conflicts WHERE status = 'open'").total) <= openBefore)
  const remaining = await listScheduleConflicts(adapter, { status: 'open' })
  assert.equal(remaining.some(row => row.primary_item_type === 'task' || row.secondary_item_type === 'task'), false)
  db.close()
})

test('preview conflicts use stable fingerprints and expand recurring candidates across occurrences', async () => {
  const db = createCalendarTestDb()
  const adapter = createCalendarAdapter(db)
  const meetingA = insertLocalEvent(db, { title: 'Meeting A', start_at: localDT(2, 10, 10), end_at: localDT(2, 10, 11) })
  insertLocalEvent(db, { title: 'Meeting B', start_at: localDT(2, 12, 10), end_at: localDT(2, 12, 11) })
  insertLocalEvent(db, { title: 'Recurring standup', start_at: localDT(2, 10, 9, 30), end_at: localDT(2, 10, 10, 30), recurrence: 'daily' })

  // Existing event preview fingerprint matches the stored recheck conflict.
  const recheck = await recheckRangeConflicts(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-10', bufferMinutes: 0, now: NOW })
  const stored = await listScheduleConflicts(adapter, { status: 'open' })
  assert.ok(stored.some(row => row.primary_item_id === String(meetingA) || row.secondary_item_id === String(meetingA)))
  const existingPreview = await previewCandidateConflicts(adapter, {
    item_type: 'event',
    id: meetingA,
    title: 'Meeting A',
    start_at: localDT(2, 10, 10),
    end_at: localDT(2, 10, 11),
    all_day: 0,
    source: 'local'
  }, { now: NOW, bufferMinutes: 0 })
  assert.ok(existingPreview.length >= 1)
  const storedFingerprints = new Set(stored.map(row => row.fingerprint))
  assert.ok(existingPreview.some(conflict => storedFingerprints.has(conflict.fingerprint)))

  // A new recurring candidate is checked for multiple upcoming occurrences.
  const recurringPreview = await previewCandidateConflicts(adapter, {
    item_type: 'event',
    id: null,
    title: 'Daily focus block',
    start_at: localDT(2, 10, 10),
    end_at: localDT(2, 10, 11),
    all_day: 0,
    source: 'local',
    recurrence: 'daily'
  }, { now: NOW, bufferMinutes: 0, rangeStart: '2025-02-10', rangeEnd: '2025-02-14' })
  const dates = new Set(recurringPreview.map(conflict => conflict.start_at.slice(0, 10)))
  assert.ok(dates.has('2025-02-10'), 'conflicts on the first occurrence')
  assert.ok(dates.has('2025-02-12'), 'conflicts on later recurring occurrences')
  assert.ok(recurringPreview.some(conflict => conflict.secondary_title === 'Meeting A'))
  assert.ok(recurringPreview.some(conflict => conflict.secondary_title === 'Meeting B'))
  // New-event previews before saving can differ in id, but re-previewing with
  // the saved id produces fingerprints that match a persisted recheck.
  const savedEventId = insertLocalEvent(db, { title: 'Daily focus block', start_at: localDT(2, 10, 10), end_at: localDT(2, 10, 11) })
  const savedPreview = await previewCandidateConflicts(adapter, {
    item_type: 'event',
    id: savedEventId,
    title: 'Daily focus block',
    start_at: localDT(2, 10, 10),
    end_at: localDT(2, 10, 11),
    all_day: 0,
    source: 'local'
  }, { now: NOW, bufferMinutes: 0, rangeStart: '2025-02-10', rangeEnd: '2025-02-10' })
  const persistedRecheck = await recheckRangeConflicts(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-10', bufferMinutes: 0, now: NOW })
  const persistedFingerprints = new Set(persistedRecheck.conflicts.map(row => row.fingerprint))
  assert.ok(persistedRecheck.newCount >= 1)
  assert.ok(savedPreview.some(conflict => persistedFingerprints.has(conflict.fingerprint)))
  // Recheck after acknowledging the saved preview stays resolved (no duplicate row).
  const ack = await acknowledgeConflicts(adapter, savedPreview, { now: NOW })
  assert.ok(ack.every(row => row.status === 'resolved' && row.resolution_action === 'save_anyway'))
  const countBefore = count(db, 'schedule_conflicts')
  const afterAckRecheck = await recheckRangeConflicts(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-10', bufferMinutes: 0, now: NOW })
  assert.equal(afterAckRecheck.newCount, 0)
  assert.equal(count(db, 'schedule_conflicts'), countBefore)
  db.close()
})

test('conflict engine reads scheduled tasks from the production schema without start_at/end_at columns', async () => {
  // Build the migrated production shape from the base schema plus additive
  // migration columns. Unlike the calendar test helper's tasks table, the real
  // tasks table stores task timing in due_date/start_time/end_time only.
  const db = new DatabaseSync(':memory:')
  for (const statement of SCHEMA_STATEMENTS) db.exec(statement)
  for (const item of [...CALENDAR_BATCH7_ALTERS, ...TASK_FOUNDATION_BATCH1_ALTERS]) {
    const columns = new Set(db.prepare(`PRAGMA table_info("${item.table}")`).all().map(row => row.name))
    if (!columns.has(item.column)) {
      db.exec(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
    }
  }
  const taskColumns = new Set(db.prepare('PRAGMA table_info(tasks)').all().map(row => row.name))
  assert.ok(taskColumns.has('due_date') && taskColumns.has('start_time') && taskColumns.has('end_time'))
  assert.equal(taskColumns.has('start_at'), false, 'production tasks table has no start_at column')
  assert.equal(taskColumns.has('end_at'), false, 'production tasks table has no end_at column')

  const now = '2025-02-10T08:00:00.000Z'
  db.prepare(
    `INSERT INTO events
      (title, description, start_at, end_at, all_day, category, color, recurrence, reminder_minutes, location, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 'Personal', '#C9E1FA', 'none', 15, '', ?, ?)`
  ).run('Morning meeting', '', '2025-02-10T09:00', '2025-02-10T10:00', now, now)
  const taskId = Number(db.prepare(
    `INSERT INTO tasks
      (title, description, due_date, start_time, end_time, priority, category, color, status, created_at, updated_at)
     VALUES (?, '', ?, ?, ?, 'high', 'Work', '#FFC9B5', 'pending', ?, ?)`
  ).run('Prepare slides', '2025-02-10', '09:30', '10:30', now, now).lastInsertRowid)

  const adapter = createCalendarAdapter(db)
  const items = await collectCalendarItems(adapter, {
    rangeStart: '2025-02-10',
    rangeEnd: '2025-02-10',
    now
  })
  const taskItem = items.find(item => item.item_type === 'task' && Number(item.id) === taskId)
  assert.ok(taskItem, 'timed task is collected despite missing start_at/end_at columns')
  assert.equal(taskItem.start_time, '09:30')
  assert.equal(taskItem.end_time, '10:30')

  const conflicts = await previewCandidateConflicts(adapter, {
    item_type: 'task',
    id: taskId,
    title: 'Prepare slides',
    due_date: '2025-02-10',
    start_time: '09:30',
    end_time: '10:30',
    priority: 'high',
    status: 'pending'
  }, {
    now,
    bufferMinutes: 0,
    rangeStart: '2025-02-10',
    rangeEnd: '2025-02-10'
  })
  const overlap = conflicts.find(conflict =>
    conflict.reason === 'task_overlap' &&
    (conflict.primary_item_type === 'task' || conflict.secondary_item_type === 'task')
  )
  assert.ok(overlap, 'candidate task detects overlap against the scheduled event')
  db.close()
})
