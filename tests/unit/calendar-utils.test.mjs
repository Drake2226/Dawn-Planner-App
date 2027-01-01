import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseDateTime,
  formatLocalDateTime,
  formatTimeLabel,
  addMinutes,
  minutesBetween,
  overlapMinutes,
  isValidRange,
  timeToMinutes,
  minutesToTime
} from '../../src/utils/calendar/time.js'
import {
  parseRRule,
  rruleToRecurrence,
  recurrenceToRRule,
  expandOccurrences
} from '../../src/utils/calendar/recurrence.js'
import {
  normalizeCalendarItem,
  classifySeverity,
  detectConflicts,
  detectAllConflicts,
  conflictSummary,
  conflictFingerprint
} from '../../src/utils/calendar/conflicts.js'
import {
  findAvailableSlots,
  suggestSlotsForItem,
  toBusyIntervals
} from '../../src/utils/calendar/availability.js'
import {
  haversineMeters,
  clampRadius,
  validateCoordinates,
  evaluateGeofence,
  buildLocationNotification,
  validateLocationReminderInput
} from '../../src/utils/calendar/geofence.js'
import {
  parseIcs,
  buildIcs,
  parseIcsDate,
  parseIcsDuration,
  unfoldIcs,
  escapeIcsText,
  unescapeIcsText,
  summarizeIcs
} from '../../src/utils/calendar/ics.js'

const local = (month, day, hour, minute = 0, year = 2025) =>
  formatLocalDateTime(new Date(year, month - 1, day, hour, minute, 0))

test('calendar time helpers parse local wall time and UTC offsets consistently', () => {
  assert.equal(formatLocalDateTime(parseDateTime('2025-02-10T09:30')), '2025-02-10T09:30')
  assert.equal(formatLocalDateTime(parseDateTime('2025-02-10')), '2025-02-10T00:00')
  assert.equal(formatLocalDateTime(parseDateTime('bad')), '')
  assert.equal(parseDateTime(''), null)

  // UTC instants are converted into the device's local wall-clock time.
  const instant = new Date(2025, 1, 10, 9, 30, 0)
  assert.equal(formatLocalDateTime(parseDateTime(instant.toISOString())), '2025-02-10T09:30')
  assert.equal(formatLocalDateTime(parseDateTime(instant)), '2025-02-10T09:30')

  assert.equal(formatLocalDateTime(addMinutes('2025-02-10T23:45', 30)), '2025-02-11T00:15')
  assert.equal(minutesBetween('2025-02-10T09:00', '2025-02-10T10:30'), 90)
  assert.equal(overlapMinutes('2025-02-10T09:00', '2025-02-10T10:30', '2025-02-10T10:00', '2025-02-10T11:00'), 30)
  assert.equal(overlapMinutes('2025-02-10T09:00', '2025-02-10T10:00', '2025-02-10T10:00', '2025-02-10T11:00'), 0)
  assert.equal(isValidRange('2025-02-10T09:00', '2025-02-10T10:00'), true)
  assert.equal(isValidRange('2025-02-10T10:00', '2025-02-10T10:00'), false)
  assert.equal(isValidRange('bad', '2025-02-10T10:00'), false)
  assert.equal(timeToMinutes('09:30'), 570)
  assert.equal(timeToMinutes('24:00'), null)
  assert.equal(minutesToTime(570), '09:30')
  assert.equal(minutesToTime(0), '00:00')
  assert.equal(formatTimeLabel('2025-02-10T14:05'), '2:05 PM')
  assert.equal(formatTimeLabel('2025-02-10T14:05', true), '14:05')
})

test('recurrence expansion handles simple rules, overrides and cancellations', () => {
  const base = {
    id: 1,
    title: 'Standup',
    start_at: '2025-02-03T09:00',
    end_at: '2025-02-03T09:30',
    all_day: 0,
    recurrence: 'daily'
  }
  const range = ['2025-02-03', '2025-02-06']
  const occurrences = expandOccurrences([base], [], ...range)
  assert.equal(occurrences.length, 4)
  assert.deepEqual(occurrences.map(item => item.occurrence_date), ['2025-02-03', '2025-02-04', '2025-02-05', '2025-02-06'])
  assert.equal(occurrences[0].is_recurrence_instance, false)
  assert.equal(occurrences[1].is_recurrence_instance, true)
  assert.equal(occurrences[1].occurrence_key, '1::2025-02-04')

  // An override changes the time/title and a cancellation removes one day.
  const overrides = [
    { event_id: 1, occurrence_date: '2025-02-04', is_cancelled: 1 },
    {
      event_id: 1,
      occurrence_date: '2025-02-05',
      override_start_at: '2025-02-05T14:00',
      override_end_at: '2025-02-05T14:45',
      override_title: 'Standup (moved)',
      override_location: 'Room B'
    }
  ]
  const changed = expandOccurrences([base], overrides, ...range)
  assert.deepEqual(changed.map(item => item.occurrence_date), ['2025-02-03', '2025-02-05', '2025-02-06'])
  const moved = changed.find(item => item.occurrence_date === '2025-02-05')
  assert.equal(moved.start_at, '2025-02-05T14:00')
  assert.equal(moved.end_at, '2025-02-05T14:45')
  assert.equal(moved.title, 'Standup (moved)')
  assert.equal(moved.location, 'Room B')
  assert.equal(moved.override_applied, true)
  assert.equal(moved.occurrence_key, '1::2025-02-05')

  // Weekly and monthly rules.
  const weekly = expandOccurrences(
    [{ ...base, id: 2, start_at: '2025-02-03T09:00', end_at: '2025-02-03T09:30', recurrence: 'weekly' }],
    [],
    '2025-02-03',
    '2025-02-24'
  )
  assert.deepEqual(weekly.map(item => item.occurrence_date), ['2025-02-03', '2025-02-10', '2025-02-17', '2025-02-24'])
  const monthly = expandOccurrences(
    [{ ...base, id: 3, start_at: '2025-01-31T09:00', end_at: '2025-01-31T10:00', recurrence: 'monthly' }],
    [],
    '2025-01-01',
    '2025-04-30'
  )
  assert.deepEqual(monthly.map(item => item.occurrence_date), ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30'])

  // All-day multi-day events keep their inclusive span.
  const allDay = expandOccurrences(
    [{ id: 4, title: 'Trip', start_at: '2025-02-10T00:00', end_at: '2025-02-11T23:59', all_day: 1, recurrence: 'none' }],
    [],
    '2025-02-09',
    '2025-02-12'
  )
  assert.equal(allDay.length, 1)
  assert.equal(allDay[0].start_at, '2025-02-10T00:00')
  assert.equal(allDay[0].end_at, '2025-02-11T23:59')

  // Non-repeating events outside the range are skipped.
  assert.equal(expandOccurrences([{ ...base, recurrence: 'none' }], [], '2025-02-10', '2025-02-12').length, 0)

  // RRULE with interval, BYDAY, COUNT and UNTIL.
  const rruleWeekly = parseRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4')
  assert.equal(rruleWeekly.freq, 'WEEKLY')
  assert.equal(rruleWeekly.interval, 2)
  assert.deepEqual(rruleWeekly.byDay, [1, 3])
  assert.equal(rruleWeekly.count, 4)
  assert.equal(rruleToRecurrence('RRULE:FREQ=MONTHLY'), 'monthly')
  assert.equal(recurrenceToRRule('yearly'), 'FREQ=YEARLY')
  assert.equal(recurrenceToRRule('none'), '')

  const rruleEvents = expandOccurrences(
    [{
      id: 5,
      title: 'Class',
      start_at: '2025-02-03T10:00',
      end_at: '2025-02-03T11:00',
      all_day: 0,
      recurrence: 'weekly',
      external_rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4'
    }],
    [],
    '2025-02-01',
    '2025-03-31'
  )
  assert.deepEqual(rruleEvents.map(item => item.occurrence_date), ['2025-02-03', '2025-02-05', '2025-02-17', '2025-02-19'])
  const untilEvents = expandOccurrences(
    [{
      id: 6,
      title: 'Daily',
      start_at: '2025-02-03T08:00',
      end_at: '2025-02-03T08:30',
      all_day: 0,
      recurrence: 'daily',
      external_rrule: 'FREQ=DAILY;UNTIL=20250205T235900Z'
    }],
    [],
    '2025-02-01',
    '2025-02-10'
  )
  assert.equal(untilEvents.length, 3)
})

test('conflict detection classifies overlaps, buffers, tasks and external events', () => {
  const candidate = {
    id: 2,
    item_type: 'event',
    title: 'Meeting B',
    start_at: '2025-02-10T10:00',
    end_at: '2025-02-10T11:00',
    all_day: 0
  }
  const items = [
    {
      id: 1,
      item_type: 'event',
      title: 'Meeting A',
      start_at: '2025-02-10T09:00',
      end_at: '2025-02-10T10:30',
      all_day: 0
    }
  ]
  const conflicts = detectConflicts(candidate, items)
  assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0].severity, 'high')
  assert.equal(conflicts[0].reason, 'direct_overlap')
  assert.equal(conflicts[0].overlap_minutes, 30)
  assert.equal(conflicts[0].primary_title, 'Meeting B')
  assert.equal(conflicts[0].secondary_title, 'Meeting A')
  assert.match(conflicts[0].explanation, /overlap by 30 minutes/)
  assert.equal(conflicts[0].fingerprint, conflictFingerprint(conflicts[0]))

  // Same item (edit) is excluded.
  assert.equal(detectConflicts({ ...candidate, id: 1 }, items).length, 0)

  // Task overlap with event is medium unless the task is high/urgent.
  const task = {
    id: 7,
    item_type: 'task',
    title: 'Study',
    due_date: '2025-02-10',
    start_time: '09:30',
    end_time: '10:30',
    priority: 'medium',
    status: 'pending'
  }
  const taskConflict = detectConflicts(task, items)
  assert.equal(taskConflict.length, 1)
  assert.equal(taskConflict[0].reason, 'task_overlap')
  assert.equal(taskConflict[0].severity, 'medium')
  assert.equal(taskConflict[0].overlap_minutes, 60)
  assert.equal(detectConflicts({ ...task, priority: 'high' }, items)[0].severity, 'high')

  // A task without end_time gets a default duration.
  const openTask = detectConflicts(
    { ...task, id: 8, start_time: '10:15', end_time: '', priority: 'low' },
    items,
    { defaultTaskMinutes: 30 }
  )
  assert.equal(openTask[0].overlap_minutes, 15)
  assert.equal(openTask[0].severity, 'medium')

  // External events are flagged and important.
  const external = {
    id: 3,
    item_type: 'event',
    title: 'Google sync',
    start_at: '2025-02-10T10:15',
    end_at: '2025-02-10T10:45',
    all_day: 0,
    source: 'google',
    external_calendar_id: 9,
    calendar_name: 'Work'
  }
  const externalConflict = detectConflicts(external, items, { calendarNames: { 9: 'Work' } })
  assert.equal(externalConflict[0].reason, 'external_overlap')
  assert.equal(externalConflict[0].primary_source, 'google')
  assert.equal(normalizeCalendarItem(external, { calendarNames: { 9: 'Work' } }).calendarName, 'Work')
  assert.equal(classifySeverity({ important: true }, { important: true }, 10), 'high')
  assert.equal(classifySeverity({ important: true }, { important: false }, 10), 'medium')
  assert.equal(classifySeverity({ important: true }, { important: true }, 0), 'low')

  // All-day events do not directly conflict; completed/cancelled tasks are ignored.
  assert.equal(
    detectConflicts({ ...candidate, all_day: 1, start_at: '2025-02-10T00:00', end_at: '2025-02-10T23:59' }, items).length,
    0
  )
  assert.equal(detectConflicts({ ...task, status: 'completed' }, items).length, 0)
  assert.equal(detectConflicts(candidate, [{ ...items[0], all_day: 1, start_at: '2025-02-10T00:00', end_at: '2025-02-10T23:59' }]).length, 0)

  // Buffer time: a 10 minute gap produces a low short-transition warning; a 15 minute buffer does not.
  const earlier = [{ ...items[0], id: 10, title: 'Earlier', start_at: '2025-02-10T08:00', end_at: '2025-02-10T09:40' }]
  assert.equal(detectConflicts(candidate, earlier, { bufferMinutes: 15 }).length, 0)
  const tight = [{ ...items[0], id: 11, title: 'Earlier', start_at: '2025-02-10T08:00', end_at: '2025-02-10T09:50' }]
  const bufferConflict = detectConflicts(candidate, tight, { bufferMinutes: 15 })
  assert.equal(bufferConflict.length, 1)
  assert.equal(bufferConflict[0].severity, 'low')
  assert.equal(bufferConflict[0].reason, 'short_transition')
  assert.equal(bufferConflict[0].gap_minutes, 10)
  assert.equal(bufferConflict[0].overlap_minutes, 0)
  assert.equal(detectConflicts(candidate, tight, { bufferMinutes: 0 }).length, 0)

  // Recurring occurrences can be labelled.
  const recurring = [{
    id: 12,
    item_type: 'event',
    title: 'Weekly sync',
    start_at: '2025-02-10T10:00',
    end_at: '2025-02-10T10:30',
    occurrence_key: '12::2025-02-10',
    is_recurrence_instance: true
  }]
  assert.equal(detectConflicts(candidate, recurring)[0].reason, 'recurring_overlap')

  // Whole-calendar scan dedupes pairs and summary counts statuses.
  const all = detectAllConflicts([...items, candidate])
  assert.equal(all.length, 1)
  const summary = conflictSummary(
    [
      { ...all[0], status: 'open' },
      { ...all[0], fingerprint: 'second', status: 'resolved', severity: 'medium' },
      { ...all[0], fingerprint: 'third', status: 'dismissed', severity: 'low', primary_source: 'google', secondary_source: 'local' }
    ],
    '2025-02-01'
  )
  assert.equal(summary.total, 3)
  assert.equal(summary.unresolved, 1)
  assert.equal(summary.resolved, 1)
  assert.equal(summary.dismissed, 1)
  assert.equal(summary.highPriority, 1)
  assert.equal(summary.upcoming, 3)
  assert.equal(summary.bySource.google, 1)
  assert.equal(summary.bySource.local, 2)
})

test('availability suggestions respect working hours, buffers, deadlines and weekend rules', () => {
  // Monday 2025-02-10 working hours 09:00-18:00.
  const busy = [
    { id: 1, item_type: 'event', start_at: '2025-02-10T10:00', end_at: '2025-02-10T11:00' }
  ]
  const slots = findAvailableSlots({
    busy,
    rangeStart: '2025-02-10T09:00',
    rangeEnd: '2025-02-10T12:00',
    durationMinutes: 30,
    stepMinutes: 30,
    maxSlots: 2
  })
  assert.deepEqual(slots.map(slot => slot.start_at), ['2025-02-10T09:00', '2025-02-10T09:30'])
  // The 10:00 and 10:30 starts are blocked; 11:00 is free.
  const later = findAvailableSlots({
    busy,
    rangeStart: '2025-02-10T09:00',
    rangeEnd: '2025-02-10T12:00',
    durationMinutes: 30,
    stepMinutes: 30,
    maxSlots: 10
  })
  assert.ok(!later.some(slot => slot.start_at === '2025-02-10T10:00'))
  assert.ok(later.some(slot => slot.start_at === '2025-02-10T11:00'))
  assert.deepEqual(Object.keys(later[0]).sort(), ['date', 'end_at', 'minutes', 'start_at'])

  // Buffer 15 minutes forces a gap before and after the busy event.
  const buffered = findAvailableSlots({
    busy,
    rangeStart: '2025-02-10T09:00',
    rangeEnd: '2025-02-10T12:00',
    durationMinutes: 30,
    stepMinutes: 15,
    bufferMinutes: 15,
    maxSlots: 10
  })
  const starts = buffered.map(slot => slot.start_at)
  assert.ok(starts.includes('2025-02-10T09:15'))
  assert.ok(!starts.includes('2025-02-10T09:30'))
  assert.ok(!starts.includes('2025-02-10T11:00'))
  assert.ok(starts.includes('2025-02-10T11:15'))

  // Weekends are skipped unless configured, and deadlines reserve work time.
  const weekendSlots = findAvailableSlots({
    busy: [],
    rangeStart: '2025-02-08T09:00',
    rangeEnd: '2025-02-10T12:00',
    durationMinutes: 30,
    maxSlots: 1
  })
  assert.equal(weekendSlots[0].date, '2025-02-10')
  const withDeadline = findAvailableSlots({
    busy: [],
    rangeStart: '2025-02-10T09:00',
    rangeEnd: '2025-02-10T12:00',
    durationMinutes: 60,
    stepMinutes: 60,
    deadlines: [{ due_at: '2025-02-10T11:00', est_minutes: 60, title: 'Report' }],
    maxSlots: 1
  })
  assert.equal(withDeadline[0].start_at, '2025-02-10T09:00')
  // 10:00-11:00 is reserved for the deadline, so 60 minute slots after 09:00 are blocked.
  const noneAfter = findAvailableSlots({
    busy: [],
    rangeStart: '2025-02-10T10:00',
    rangeEnd: '2025-02-10T12:00',
    durationMinutes: 60,
    stepMinutes: 30,
    deadlines: [{ due_at: '2025-02-10T11:00', est_minutes: 60 }],
    maxSlots: 5
  })
  assert.equal(noneAfter.some(slot => slot.start_at < '2025-02-10T11:00'), false)

  // All-day entries are ignored for timed availability; all-day blocking is opt-in.
  const allDay = [{ id: 2, item_type: 'event', all_day: 1, start_at: '2025-02-10T00:00', end_at: '2025-02-10T23:59' }]
  assert.equal(toBusyIntervals(allDay).length, 0)
  assert.equal(toBusyIntervals(allDay, { blockAllDay: true }).length, 1)

  // suggestions exclude the candidate itself and keep chronological order.
  const suggestions = suggestSlotsForItem(
    { id: 1, item_type: 'event', start_at: '2025-02-10T10:00', end_at: '2025-02-10T10:30', all_day: 0 },
    [{ id: 1, item_type: 'event', start_at: '2025-02-10T10:00', end_at: '2025-02-10T10:30' }, ...busy],
    { rangeStart: '2025-02-10T09:00', rangeEnd: '2025-02-10T12:00', stepMinutes: 30, maxSlots: 2 }
  )
  assert.equal(suggestions.length, 2)
  assert.equal(suggestions[0].start_at, '2025-02-10T09:00')
  assert.ok(suggestions[0].start_at < suggestions[1].start_at)
  assert.deepEqual(findAvailableSlots({ rangeStart: '2025-02-10T12:00', rangeEnd: '2025-02-10T09:00' }), [])
})

test('geofence evaluation prevents duplicate notifications and respects cooldowns', () => {
  const home = { latitude: 14.5995, longitude: 120.9842 }
  const nearby = { latitude: 14.6005, longitude: 120.9842 }
  const far = { latitude: 14.65, longitude: 120.9842 }
  assert.ok(haversineMeters(home.latitude, home.longitude, nearby.latitude, nearby.longitude) < 200)
  assert.ok(haversineMeters(home.latitude, home.longitude, far.latitude, far.longitude) > 1000)
  assert.equal(clampRadius(5), 20)
  assert.equal(clampRadius(99999), 10000)
  assert.throws(() => validateCoordinates(91, 0), /Latitude/)
  assert.throws(() => validateCoordinates(0, 181), /Longitude/)

  const base = {
    id: 1,
    title: 'Buy groceries',
    trigger_type: 'arrive',
    latitude: home.latitude,
    longitude: home.longitude,
    radius_m: 150,
    enabled: 1,
    inside_state: -1,
    cooldown_seconds: 1800,
    linked_type: 'task',
    linked_id: 12,
    location_name: 'Supermarket'
  }
  const t0 = new Date('2025-02-10T10:00:00Z')
  const entering = evaluateGeofence(base, { ...nearby }, t0)
  assert.equal(entering.transition, 'enter')
  assert.equal(entering.shouldNotify, true)
  assert.equal(entering.inside, true)
  assert.equal(entering.updated.inside_state, 1)
  assert.equal(entering.updated.last_triggered_at, t0.toISOString())
  assert.equal(entering.updated.last_entered_at, t0.toISOString())

  // Staying inside never re-notifies for an arrival reminder.
  const staying = evaluateGeofence({ ...base, ...entering.updated }, nearby, new Date('2025-02-10T11:00:00Z'))
  assert.equal(staying.transition, null)
  assert.equal(staying.shouldNotify, false)
  assert.equal(staying.reason, 'already_inside')

  // Leaving only happens once the user crosses the hysteresis boundary.
  const edge = { latitude: home.latitude + 0.0015, longitude: home.longitude } // ~167m > radius 150 but inside hysteresis
  const stillInside = evaluateGeofence({ ...base, ...entering.updated }, edge, new Date('2025-02-10T11:05:00Z'))
  assert.equal(stillInside.inside, true)
  const exiting = evaluateGeofence({ ...base, ...entering.updated }, far, new Date('2025-02-10T11:10:00Z'))
  assert.equal(exiting.transition, 'exit')
  assert.equal(exiting.inside, false)
  assert.equal(exiting.shouldNotify, false)
  assert.equal(exiting.updated.inside_state, 0)

  // Departure triggers on exit only.
  const depart = { ...base, trigger_type: 'depart', inside_state: 1, last_triggered_at: null }
  assert.equal(evaluateGeofence(depart, nearby, t0).shouldNotify, false)
  const departed = evaluateGeofence(depart, far, t0)
  assert.equal(departed.shouldNotify, true)
  assert.equal(departed.transition, 'exit')
  assert.equal(departed.updated.last_exited_at, t0.toISOString())
  assert.equal(evaluateGeofence({ ...depart, inside_state: 0 }, far, t0).reason, 'already_outside')

  // Nearby reminders notify once while inside, not on every position update.
  const near = { ...base, trigger_type: 'nearby' }
  const nearFirst = evaluateGeofence(near, nearby, t0)
  assert.equal(nearFirst.shouldNotify, true)
  const nearSecond = evaluateGeofence({ ...near, ...nearFirst.updated }, nearby, new Date('2025-02-10T10:05:00Z'))
  assert.equal(nearSecond.shouldNotify, false)
  assert.equal(evaluateGeofence({ ...near, inside_state: 0 }, nearby, t0).shouldNotify, true)
  assert.equal(evaluateGeofence({ ...near, inside_state: 0 }, far, t0).reason, 'outside')

  // Cooldown suppresses re-entry within 30 minutes.
  const cooledDown = evaluateGeofence(
    { ...base, inside_state: 0, last_triggered_at: t0.toISOString() },
    nearby,
    new Date('2025-02-10T10:10:00Z')
  )
  assert.equal(cooledDown.shouldNotify, false)
  assert.equal(cooledDown.reason, 'cooldown')
  assert.equal(cooledDown.updated.last_triggered_at, t0.toISOString())
  const afterCooldown = evaluateGeofence(
    { ...base, inside_state: 0, last_triggered_at: t0.toISOString() },
    nearby,
    new Date('2025-02-10T10:31:00Z')
  )
  assert.equal(afterCooldown.shouldNotify, true)

  // Snooze and disabled reminders stay quiet.
  assert.equal(
    evaluateGeofence({ ...base, inside_state: 0, snoozed_until: '2025-02-10T12:00:00Z' }, nearby, new Date('2025-02-10T10:30:00Z')).reason,
    'snoozed'
  )
  assert.equal(evaluateGeofence({ ...base, enabled: 0 }, nearby, t0).reason, 'disabled')

  // Notification content and actions.
  const notification = buildLocationNotification({ ...base, body: 'Remember the list' }, { title: 'Groceries' })
  assert.equal(notification.title, 'Buy groceries')
  assert.match(notification.body, /Arriving at Supermarket/)
  assert.match(notification.body, /Remember the list/)
  assert.deepEqual(notification.actions, ['open', 'complete', 'snooze', 'dismiss'])
  assert.equal(notification.extra.locationReminderId, 1)
  assert.deepEqual(buildLocationNotification({ ...base, linked_type: '', linked_id: null }).actions, ['open', 'snooze', 'dismiss'])

  const clean = validateLocationReminderInput({
    title: '  Buy milk  ',
    latitude: '14.6',
    longitude: '120.98',
    radius_m: 5,
    trigger_type: 'weird',
    linked_type: 'task',
    linked_id: '4',
    cooldown_seconds: -5
  })
  assert.equal(clean.title, 'Buy milk')
  assert.equal(clean.latitude, 14.6)
  assert.equal(clean.longitude, 120.98)
  assert.equal(clean.radius_m, 20)
  assert.equal(clean.trigger_type, 'arrive')
  assert.equal(clean.linked_type, 'task')
  assert.equal(clean.linked_id, 4)
  assert.equal(clean.cooldown_seconds, 0)
  assert.throws(() => validateLocationReminderInput({ title: ' ', latitude: 1, longitude: 1 }), /title/i)
})

test('ICS parsing and export support events, recurrence, exceptions and escaping', () => {
  assert.equal(parseIcsDuration('PT1H30M'), 90)
  assert.equal(parseIcsDuration('P1D'), 1440)
  assert.equal(parseIcsDuration('P1W'), 10080)
  assert.equal(parseIcsDuration('bad'), 0)
  assert.equal(unescapeIcsText('Line 1\\nLine\\, 2\\; \\\\ done'), 'Line 1\nLine, 2; \\ done')
  assert.equal(escapeIcsText('Line 1\nLine, 2; \\ done'), 'Line 1\\nLine\\, 2\\; \\\\ done')
  assert.deepEqual(
    unfoldIcs('BEGIN:VCALENDAR\r\nSUMMARY:Hello\r\n  world\r\nEND:VCALENDAR'),
    ['BEGIN:VCALENDAR', 'SUMMARY:Hello world', 'END:VCALENDAR']
  )

  const allDay = parseIcsDate('20250210', { VALUE: 'DATE' })
  assert.deepEqual(allDay, { allDay: true, date: '2025-02-10', local: '2025-02-10T00:00' })
  const utcInstant = new Date(Date.UTC(2025, 1, 10, 1, 30, 0))
  const utc = parseIcsDate('20250210T013000Z', {})
  assert.equal(utc.local, formatLocalDateTime(new Date(utcInstant.getTime())))

  const sample = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Example//EN',
    'X-WR-CALNAME:Team Calendar',
    'BEGIN:VEVENT',
    'UID:meeting-1@example.com',
    'SUMMARY:Team\\, Sync',
    'DESCRIPTION:Weekly catch up\\nAgenda attached',
    'LOCATION:Room 4',
    'DTSTART:20250210T090000',
    'DTEND:20250210T100000',
    'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:meeting-1@example.com',
    'RECURRENCE-ID:20250217T090000',
    'SUMMARY:Team Sync (moved)',
    'DTSTART:20250217T110000',
    'DTEND:20250217T120000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:meeting-1@example.com',
    'RECURRENCE-ID:20250224T090000',
    'STATUS:CANCELLED',
    'DTSTART:20250224T090000',
    'DTEND:20250224T100000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:holiday@example.com',
    'SUMMARY:Holiday',
    'DTSTART;VALUE=DATE:20250214',
    'DTEND;VALUE=DATE:20250215',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:endless@example.com',
    'SUMMARY:Infinity',
    'DTSTART:20250211T120000',
    'DURATION:PT45M',
    'END:VEVENT',
    'END:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:dated@example.com',
    'SUMMARY:With EXDATE',
    'DTSTART:20250210T140000',
    'DTEND:20250210T143000',
    'RRULE:FREQ=DAILY;COUNT=3',
    'EXDATE:20250211T140000',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')

  const parsed = parseIcs(sample)
  assert.equal(parsed.calendarName, 'Team Calendar')
  const team = parsed.events.find(event => event.uid === 'meeting-1@example.com')
  assert.ok(team)
  assert.equal(team.title, 'Team, Sync')
  assert.equal(team.description, 'Weekly catch up\nAgenda attached')
  assert.equal(team.location, 'Room 4')
  assert.equal(team.start_at, '2025-02-10T09:00')
  assert.equal(team.end_at, '2025-02-10T10:00')
  assert.equal(team.recurrence, 'weekly')
  assert.equal(team.external_rrule, 'FREQ=WEEKLY;BYDAY=MO;COUNT=3')
  assert.equal(team.overrides.length, 2)
  const movedOverride = team.overrides.find(item => item.occurrence_date === '2025-02-17')
  assert.equal(movedOverride.override_start_at, '2025-02-17T11:00')
  assert.equal(movedOverride.override_title, 'Team Sync (moved)')
  assert.equal(movedOverride.is_cancelled, 0)
  const cancelledOverride = team.overrides.find(item => item.occurrence_date === '2025-02-24')
  assert.equal(cancelledOverride.is_cancelled, 1)
  // Standalone cancelled exception without a master is dropped.
  assert.equal(parsed.events.some(event => event.uid === 'meeting-1@example.com' && event.recurrence_id), false)

  const holiday = parsed.events.find(event => event.uid === 'holiday@example.com')
  assert.equal(holiday.all_day, 1)
  assert.equal(holiday.start_at, '2025-02-14T00:00')
  assert.equal(holiday.end_at, '2025-02-14T23:59')

  const durationEvent = parsed.events.find(event => event.uid === 'endless@example.com')
  assert.equal(durationEvent.end_at, '2025-02-11T12:45')

  const exdateEvent = parsed.events.find(event => event.uid === 'dated@example.com')
  assert.equal(exdateEvent.overrides.find(item => item.occurrence_date === '2025-02-11').is_cancelled, 1)

  // Overrides feed straight into occurrence expansion.
  const expanded = expandOccurrences(
    [{ id: 1, ...team }],
    team.overrides.map(override => ({ ...override, event_id: 1 })),
    '2025-02-10',
    '2025-02-28'
  )
  assert.deepEqual(expanded.map(item => item.occurrence_key), ['1::2025-02-10', '1::2025-02-17'])
  assert.equal(expanded[1].start_at, '2025-02-17T11:00')
  assert.equal(expanded[1].title, 'Team Sync (moved)')

  // Round-trip export/import.
  const ics = buildIcs(
    [
      {
        id: 10,
        title: 'Dentist, checkup',
        description: 'Bring card\nand forms',
        location: 'Clinic',
        start_at: '2025-02-12T15:00',
        end_at: '2025-02-12T16:00',
        all_day: 0,
        recurrence: 'monthly'
      },
      {
        id: 11,
        title: 'Birthday',
        start_at: '2025-02-13T00:00',
        end_at: '2025-02-13T23:59',
        all_day: 1,
        recurrence: 'yearly'
      }
    ],
    { calendarName: 'Dawn Export', now: new Date(Date.UTC(2025, 1, 1, 0, 0, 0)) }
  )
  assert.match(ics, /BEGIN:VCALENDAR/)
  assert.match(ics, /X-WR-CALNAME:Dawn Export/)
  assert.match(ics, /DTSTART;VALUE=DATE:20250213/)
  assert.match(ics, /DTEND;VALUE=DATE:20250214/)
  const roundTrip = parseIcs(ics)
  assert.equal(roundTrip.events.length, 2)
  const dentist = roundTrip.events.find(event => event.title === 'Dentist, checkup')
  assert.equal(dentist.description, 'Bring card\nand forms')
  assert.equal(dentist.recurrence, 'monthly')
  assert.equal(dentist.start_at, '2025-02-12T15:00')
  const birthday = roundTrip.events.find(event => event.title === 'Birthday')
  assert.equal(birthday.all_day, 1)
  assert.equal(birthday.start_at, '2025-02-13T00:00')
  assert.equal(birthday.end_at, '2025-02-13T23:59')
  assert.equal(birthday.recurrence, 'yearly')
  assert.equal(summarizeIcs(roundTrip).recurring, 2)
  assert.equal(summarizeIcs({ events: null, skipped: 1 }).skipped, 1)
})
