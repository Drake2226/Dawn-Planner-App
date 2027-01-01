import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createAccount,
  updateAccount,
  upsertExternalCalendar,
  insertEvent,
  replaceEventOverrides,
  createSavedLocation,
  createLocationReminder,
  applyLocationEvent,
  listLocationTriggerLog,
  enqueueSyncOperation,
  importIcsEvents,
  getAccount,
  findExternalEvent,
  getLocationReminder,
  listSavedLocations,
  listSyncQueue
} from '../../src/services/calendarEngine.js'
import {
  recheckRangeConflicts,
  listScheduleConflicts,
  resolveScheduleConflict,
  scheduleConflictStats
} from '../../src/services/calendarConflictEngine.js'
import { parseIcs } from '../../src/utils/calendar/ics.js'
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

test('location reminders, geofence state, conflicts and sync queue survive an app restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawn-calendar-'))
  const file = join(dir, 'calendar.sqlite')
  try {
    const db = createCalendarTestDb({ file })
    const adapter = createCalendarAdapter(db)

    const account = await createAccount(
      adapter,
      { provider: 'google', email: 'me@example.com', access_token: 'token-1', refresh_token: 'refresh-1' },
      { now: NOW }
    )
    const calendar = await upsertExternalCalendar(
      adapter,
      account.id,
      { provider_calendar_id: 'primary', name: 'Primary', can_write: true, sync_direction: 'two_way' },
      { now: NOW }
    )
    const eventId = insertLocalEvent(db, {
      title: 'Grocery run',
      start_at: localDT(2, 10, 17),
      end_at: localDT(2, 10, 18),
      location: 'Wet Market'
    })
    const place = await createSavedLocation(
      adapter,
      { name: 'Wet Market', kind: 'supermarket', address: 'Market Rd', latitude: 14.61, longitude: 121.0, radius_m: 120 },
      { now: NOW }
    )
    const reminder = await createLocationReminder(
      adapter,
      {
        title: 'Buy groceries',
        body: 'Milk and eggs',
        location_id: place.id,
        latitude: place.latitude,
        longitude: place.longitude,
        radius_m: place.radius_m,
        trigger_type: 'arrive',
        linked_type: 'event',
        linked_id: eventId,
        cooldown_seconds: 1800
      },
      { now: NOW }
    )
    const entered = await applyLocationEvent(adapter, reminder.id, { latitude: 14.6102, longitude: 121.0, accuracy: 10 }, { now: NOW })
    assert.equal(entered.evaluation.shouldNotify, true)
    assert.equal(entered.reminder.inside_state, 1)

    // Imported external event + override + queue + conflict.
    const imported = await insertEvent(
      adapter,
      {
        title: 'External standup',
        start_at: localDT(2, 10, 17, 30),
        end_at: localDT(2, 10, 18, 30),
        source: 'google',
        external_calendar_id: calendar.id,
        external_event_id: 'ext-1',
        external_uid: 'ext-1',
        external_etag: 'etag-1',
        sync_status: 'synced',
        last_synced_at: NOW_ISO
      },
      { now: NOW }
    )
    await replaceEventOverrides(adapter, imported.id, [{ occurrence_date: '2025-02-17', is_cancelled: 1 }], { now: NOW })
    await updateAccount(adapter, account.id, { sync_cursor: '', last_sync_status: 'success', last_success_at: NOW_ISO }, { now: NOW })
    await enqueueSyncOperation(adapter, { account_id: account.id, calendar_id: calendar.id, event_id: imported.id, action: 'create' }, { now: NOW })
    // A second overlapping pair keeps another open conflict after the first is resolved.
    insertLocalEvent(db, { title: 'Call', start_at: localDT(2, 10, 10), end_at: localDT(2, 10, 11) })
    insertLocalEvent(db, { title: 'Review', start_at: localDT(2, 10, 10, 30), end_at: localDT(2, 10, 11, 30) })
    const recheck = await recheckRangeConflicts(adapter, { rangeStart: '2025-02-10', rangeEnd: '2025-02-10', now: NOW })
    assert.ok(recheck.newCount >= 1)
    const conflictCountBefore = count(db, 'schedule_conflicts')
    const resolvedTarget = (await listScheduleConflicts(adapter, { status: 'open' }))[0]
    await resolveScheduleConflict(adapter, resolvedTarget.id, { status: 'resolved', note: 'Confirmed overlap on purpose' }, { now: NOW })

    // ICS import with recurring event + exception persists too.
    const icsText = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:persist-ics@example.com',
      'SUMMARY:Recurring class',
      'DTSTART:20250211T090000',
      'DTEND:20250211T100000',
      'RRULE:FREQ=WEEKLY;COUNT=4',
      'EXDATE:20250218T090000',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n')
    const importedIcs = await importIcsEvents(adapter, { events: parseIcs(icsText).events }, { now: NOW })
    assert.equal(importedIcs.created, 1)
    db.close()

    // Reopen a fresh connection to the same file.
    const db2 = new DatabaseSync(file)
    db2.exec('PRAGMA foreign_keys = ON')
    const adapter2 = createCalendarAdapter(db2)

    const accountAfter = await getAccount(adapter2, account.id)
    assert.equal(accountAfter.email, 'me@example.com')
    assert.equal(accountAfter.access_token, 'token-1')
    assert.equal(accountAfter.last_sync_status, 'success')
    assert.equal(accountAfter.last_success_at, NOW_ISO)

    const placeAfter = await listSavedLocations(adapter2)
    assert.equal(placeAfter.length, 1)
    assert.equal(placeAfter[0].name, 'Wet Market')
    assert.equal(placeAfter[0].reminder_count, 1)

    const reminderAfter = await getLocationReminder(adapter2, reminder.id)
    assert.equal(reminderAfter.inside_state, 1)
    assert.equal(reminderAfter.last_triggered_at, NOW_ISO)
    assert.equal(reminderAfter.location_name, 'Wet Market')
    assert.equal(reminderAfter.linked_type, 'event')
    assert.equal(Number(reminderAfter.linked_id), eventId)
    assert.equal((await listLocationTriggerLog(adapter2, reminder.id)).filter(row => row.event_type === 'notify').length, 1)

    // After restart, still being inside does not repeat the arrival notification.
    const stayed = await applyLocationEvent(
      adapter2,
      reminder.id,
      { latitude: 14.6102, longitude: 121.0, accuracy: 10 },
      { now: new Date(NOW.getTime() + 10 * 60000) }
    )
    assert.equal(stayed.evaluation.shouldNotify, false)
    assert.equal(stayed.evaluation.reason, 'already_inside')
    assert.equal((await listLocationTriggerLog(adapter2, reminder.id)).filter(row => row.event_type === 'notify').length, 1)
    // Leaving and re-entering within the cooldown is still suppressed after restart.
    await applyLocationEvent(adapter2, reminder.id, { latitude: 14.7, longitude: 121.0, accuracy: 10 }, { now: new Date(NOW.getTime() + 11 * 60000) })
    const reenter = await applyLocationEvent(
      adapter2,
      reminder.id,
      { latitude: 14.6102, longitude: 121.0, accuracy: 10 },
      { now: new Date(NOW.getTime() + 12 * 60000) }
    )
    assert.equal(reenter.evaluation.shouldNotify, false)
    assert.equal(reenter.evaluation.reason, 'cooldown')

    const eventAfter = await findExternalEvent(adapter2, calendar.id, 'ext-1')
    assert.ok(eventAfter)
    assert.equal(eventAfter.title, 'External standup')
    const overrideRows = await adapter2.query('SELECT * FROM event_recurrence_overrides WHERE event_id = ?', [imported.id])
    assert.equal(overrideRows.length, 1)
    assert.equal(overrideRows[0].occurrence_date, '2025-02-17')

    const queueAfter = await listSyncQueue(adapter2, account.id, calendar.id)
    assert.equal(queueAfter.length, 1)
    assert.equal(queueAfter[0].action, 'create')
    assert.equal(queueAfter[0].event_id, imported.id)

    const stats = await scheduleConflictStats(adapter2, { now: NOW })
    assert.equal(stats.total, conflictCountBefore)
    assert.ok(stats.resolved >= 1)
    assert.ok(stats.open >= 1)

    const icsEvent = get(db2, 'SELECT * FROM events WHERE external_uid = ?', ['persist-ics@example.com'])
    assert.ok(icsEvent)
    assert.equal(icsEvent.recurrence, 'weekly')
    assert.equal(count(db2, 'event_recurrence_overrides', 'WHERE event_id = ?', [icsEvent.id]), 1)
    db2.close()
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // Cleanup is best-effort on Windows if a handle lingers after a failed assertion.
    }
  }
})
