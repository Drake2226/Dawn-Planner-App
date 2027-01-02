import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_TASK_TAG_LENGTH,
  MAX_TASK_TAGS,
  buildTaskPayload,
  formatTaskTags,
  isValidTaskReminder,
  nextRecurringDueDate,
  normalizeTaskSubtasks,
  normalizeTaskTags,
  parseTaskTags,
  validateTaskReminder
} from '../../src/utils/taskRules.js'

const NOW = '2026-01-02T10:00:00.000Z'

test('buildTaskPayload validates title and due date', () => {
  assert.throws(() => buildTaskPayload({ title: '   ', due_date: '2026-01-02' }), /title is required/)
  assert.throws(() => buildTaskPayload({ title: 'Plan day', due_date: 'not-a-date' }), /valid due date/)
  assert.throws(() => buildTaskPayload({ title: 'Plan day' }), /valid due date/)
})

test('buildTaskPayload fills defaults for a new task', () => {
  const payload = buildTaskPayload({ title: 'Plan day', due_date: '2026-01-02' }, null, { now: NOW })
  assert.equal(payload.title, 'Plan day')
  assert.equal(payload.due_date, '2026-01-02')
  assert.equal(payload.priority, 'medium')
  assert.equal(payload.status, 'pending')
  assert.equal(payload.category, 'Personal')
  assert.equal(payload.color, '#FFC9B5')
  assert.equal(payload.is_recurring, 0)
  assert.equal(payload.recurrence, 'none')
  assert.equal(payload.is_urgent, 0)
  assert.equal(payload.is_important, 0)
  assert.equal(payload.start_time, null)
  assert.equal(payload.end_time, null)
  assert.equal(payload.reminder_at, null)
  assert.equal(payload.tags, '')
  assert.equal(payload.completed_at, null)
  assert.equal(payload.goal_id, null)
  assert.equal(payload.goal_milestone_id, null)
})

test('buildTaskPayload keeps omitted fields during a partial update', () => {
  const existing = {
    id: 4,
    title: 'Old title',
    description: 'Old detail',
    due_date: '2026-01-02',
    start_time: '09:00',
    end_time: '10:00',
    priority: 'high',
    category: 'Work',
    color: '#C9E1FA',
    status: 'pending',
    is_recurring: 1,
    recurrence: 'weekly',
    reminder_at: '2026-01-02T08:30',
    notes: 'Old note',
    sort_order: 3,
    completed_at: null,
    is_urgent: 1,
    is_important: 1,
    goal_id: 7,
    goal_milestone_id: 9
  }
  const payload = buildTaskPayload({ title: 'New title' }, existing, { now: NOW })
  assert.equal(payload.title, 'New title')
  assert.equal(payload.description, 'Old detail')
  assert.equal(payload.due_date, '2026-01-02')
  assert.equal(payload.start_time, '09:00')
  assert.equal(payload.end_time, '10:00')
  assert.equal(payload.reminder_at, '2026-01-02T08:30')
  assert.equal(payload.priority, 'high')
  assert.equal(payload.category, 'Work')
  assert.equal(payload.color, '#C9E1FA')
  assert.equal(payload.is_recurring, 1)
  assert.equal(payload.recurrence, 'weekly')
  assert.equal(payload.notes, 'Old note')
  assert.equal(payload.sort_order, 3)
  assert.equal(payload.is_urgent, 1)
  assert.equal(payload.is_important, 1)
  assert.equal(payload.goal_id, 7)
  assert.equal(payload.goal_milestone_id, 9)
})

test('buildTaskPayload clears optional fields only when passed empty values', () => {
  const existing = {
    title: 'Task',
    due_date: '2026-01-02',
    start_time: '09:00',
    end_time: '10:00',
    reminder_at: '2026-01-02T08:30',
    description: 'Detail',
    notes: 'Note',
    is_urgent: 1,
    is_important: 1,
    goal_id: 3,
    goal_milestone_id: 5
  }
  const payload = buildTaskPayload(
    {
      title: 'Task',
      start_time: '',
      end_time: null,
      reminder_at: '',
      description: '',
      notes: '',
      is_urgent: false,
      is_important: 0,
      goal_id: null,
      goal_milestone_id: ''
    },
    existing,
    { now: NOW }
  )
  assert.equal(payload.start_time, null)
  assert.equal(payload.end_time, null)
  assert.equal(payload.reminder_at, null)
  assert.equal(payload.description, '')
  assert.equal(payload.notes, '')
  assert.equal(payload.is_urgent, 0)
  assert.equal(payload.is_important, 0)
  assert.equal(payload.goal_id, null)
  assert.equal(payload.goal_milestone_id, null)
})

test('buildTaskPayload rejects an end time before the start time', () => {
  assert.throws(
    () => buildTaskPayload({ title: 'Meet', due_date: '2026-01-02', start_time: '11:00', end_time: '10:00' }),
    /End time must be after the start time/
  )
  const existing = { title: 'Meet', due_date: '2026-01-02', start_time: '11:00', end_time: '12:00' }
  assert.throws(
    () => buildTaskPayload({ title: 'Meet', end_time: '10:00' }, existing),
    /End time must be after the start time/
  )
})

test('buildTaskPayload normalizes recurrence and completion state', () => {
  const recurring = buildTaskPayload({ title: 'Daily', due_date: '2026-01-02', recurrence: 'daily' }, null, { now: NOW })
  assert.equal(recurring.is_recurring, 1)
  assert.equal(recurring.recurrence, 'daily')

  const forcedDaily = buildTaskPayload({ title: 'Daily', due_date: '2026-01-02', is_recurring: 1, recurrence: 'none' })
  assert.equal(forcedDaily.recurrence, 'daily')

  const stopped = buildTaskPayload({ title: 'Daily', due_date: '2026-01-02', is_recurring: 0, recurrence: 'weekly' })
  assert.equal(stopped.is_recurring, 0)
  assert.equal(stopped.recurrence, 'none')

  const completed = buildTaskPayload({ title: 'Done', due_date: '2026-01-02', status: 'completed' }, null, { now: NOW })
  assert.equal(completed.completed_at, NOW)

  const alreadyDone = buildTaskPayload(
    { title: 'Done', status: 'completed' },
    { title: 'Done', due_date: '2026-01-02', status: 'completed', completed_at: '2026-01-01T09:00:00.000Z' },
    { now: NOW }
  )
  assert.equal(alreadyDone.completed_at, '2026-01-01T09:00:00.000Z')

  const reopened = buildTaskPayload(
    { title: 'Done', status: 'pending' },
    { title: 'Done', due_date: '2026-01-02', status: 'completed', completed_at: NOW },
    { now: NOW }
  )
  assert.equal(reopened.completed_at, null)
})

test('buildTaskPayload accepts urgency and importance updates', () => {
  const payload = buildTaskPayload(
    { title: 'Important', due_date: '2026-01-02', is_urgent: true, is_important: 1 },
    { title: 'Important', due_date: '2026-01-02', is_urgent: 0, is_important: 0 }
  )
  assert.equal(payload.is_urgent, 1)
  assert.equal(payload.is_important, 1)
  const cleared = buildTaskPayload({ title: 'Important', is_urgent: false }, { title: 'Important', due_date: '2026-01-02', is_urgent: 1, is_important: 1 })
  assert.equal(cleared.is_urgent, 0)
  assert.equal(cleared.is_important, 1)
})

test('normalizeTaskSubtasks trims titles, keeps done flags, preserves ids and ignores non-arrays', () => {
  assert.equal(normalizeTaskSubtasks(undefined), undefined)
  assert.equal(normalizeTaskSubtasks(null), undefined)
  assert.deepEqual(
    normalizeTaskSubtasks([
      { id: 12, title: '  Step one  ', is_done: 1 },
      { id: 0, title: 'Step two', is_done: false },
      { id: -4, title: 'Step three' },
      { id: 4.5, title: 'Step four' },
      { title: '   ', is_done: true },
      { id: 9, title: 'Step five' }
    ]),
    [
      { id: 12, title: 'Step one', is_done: true },
      { title: 'Step two', is_done: false },
      { title: 'Step three', is_done: false },
      { title: 'Step four', is_done: false },
      { id: 9, title: 'Step five', is_done: false }
    ]
  )
  assert.deepEqual(normalizeTaskSubtasks([]), [])
})

test('normalizeTaskTags trims, strips hashes, dedupes case-insensitively and splits strings', () => {
  assert.deepEqual(normalizeTaskTags(' Work, #urgent,  work ,, Errands '), ['Work', 'urgent', 'Errands'])
  assert.deepEqual(normalizeTaskTags(['Focus', '#focus', '  Deep   Work  ']), ['Focus', 'Deep Work'])
  assert.deepEqual(normalizeTaskTags(null), [])
  assert.deepEqual(normalizeTaskTags(undefined), [])
  assert.deepEqual(parseTaskTags('a, b, a'), ['a', 'b'])
  assert.equal(formatTaskTags('Work, #urgent, work'), 'Work, urgent')
})

test('normalizeTaskTags enforces the tag count and length limits', () => {
  const many = Array.from({ length: MAX_TASK_TAGS + 5 }, (_, index) => `tag${index}`)
  assert.equal(normalizeTaskTags(many).length, MAX_TASK_TAGS)
  const long = normalizeTaskTags(['x'.repeat(MAX_TASK_TAG_LENGTH + 10)])[0]
  assert.equal(long.length, MAX_TASK_TAG_LENGTH)
})

test('buildTaskPayload normalizes tags and keeps omitted tags during a partial update', () => {
  const created = buildTaskPayload(
    { title: 'Tagged', due_date: '2026-01-02', tags: ' Work, #urgent, work ' },
    null,
    { now: NOW }
  )
  assert.equal(created.tags, 'Work, urgent')

  const existing = { title: 'Tagged', due_date: '2026-01-02', tags: 'Work, urgent' }
  const kept = buildTaskPayload({ title: 'Tagged again' }, existing, { now: NOW })
  assert.equal(kept.tags, 'Work, urgent')

  const cleared = buildTaskPayload({ title: 'Tagged', tags: '' }, existing, { now: NOW })
  assert.equal(cleared.tags, '')

  const list = buildTaskPayload({ title: 'Tagged', tags: ['a', 'b'] }, existing, { now: NOW })
  assert.equal(list.tags, 'a, b')
})

test('task reminder validation accepts date and local date-time strings', () => {
  assert.equal(validateTaskReminder(null), null)
  assert.equal(validateTaskReminder(undefined), null)
  assert.equal(validateTaskReminder('   '), null)
  assert.equal(validateTaskReminder(' 2026-01-02T09:30 '), '2026-01-02T09:30')
  assert.equal(validateTaskReminder('2026-01-02 09:30:45'), '2026-01-02 09:30:45')
  assert.equal(validateTaskReminder('2026-01-02'), '2026-01-02')
  assert.equal(isValidTaskReminder('2026-01-02T09:30'), true)
  assert.equal(isValidTaskReminder('2026-02-30T09:30'), false)
  assert.equal(isValidTaskReminder('2026-01-02T24:00'), false)
  assert.equal(isValidTaskReminder('2026-01-02T09:60'), false)
  assert.equal(isValidTaskReminder('tomorrow at 9'), false)
})

test('buildTaskPayload validates reminders and preserves omitted ones on update', () => {
  const created = buildTaskPayload(
    { title: 'Remind me', due_date: '2026-01-02', reminder_at: '2026-01-02T08:30' },
    null,
    { now: NOW }
  )
  assert.equal(created.reminder_at, '2026-01-02T08:30')
  assert.throws(
    () => buildTaskPayload({ title: 'Bad reminder', due_date: '2026-01-02', reminder_at: 'not-a-date' }),
    /valid reminder time/
  )
  const existing = { title: 'Remind me', due_date: '2026-01-02', reminder_at: '2026-01-02T08:30' }
  const kept = buildTaskPayload({ title: 'Renamed' }, existing, { now: NOW })
  assert.equal(kept.reminder_at, '2026-01-02T08:30')
  const cleared = buildTaskPayload({ title: 'Renamed', reminder_at: '' }, existing, { now: NOW })
  assert.equal(cleared.reminder_at, null)
})

test('nextRecurringDueDate returns the next date on or after the floor date', () => {
  // Non-overdue daily task advances one day.
  assert.equal(nextRecurringDueDate('2026-01-01', 'daily', { fromDate: '2026-01-02' }), '2026-01-02')
  // Overdue daily task lands on today instead of generating another past-due copy.
  assert.equal(nextRecurringDueDate('2026-01-01', 'daily', { fromDate: '2026-01-10' }), '2026-01-10')
  assert.equal(nextRecurringDueDate('2025-01-01', 'daily', { fromDate: '2026-01-01' }), '2026-01-01')
  // Weekly picks the first weekly step at or after the floor.
  assert.equal(nextRecurringDueDate('2026-01-05', 'weekly', { fromDate: '2026-01-20' }), '2026-01-26')
  assert.equal(nextRecurringDueDate('2026-01-05', 'weekly', { fromDate: '2026-01-06' }), '2026-01-12')
})

test('nextRecurringDueDate handles weekdays and month-end clamping', () => {
  // Friday -> Monday when the floor is a weekend.
  assert.equal(nextRecurringDueDate('2026-01-02', 'weekdays', { fromDate: '2026-01-03' }), '2026-01-05')
  // Floor on a weekday keeps that weekday.
  assert.equal(nextRecurringDueDate('2026-01-02', 'weekdays', { fromDate: '2026-01-05' }), '2026-01-05')
  assert.equal(nextRecurringDueDate('2026-01-02', 'weekdays', { fromDate: '2026-01-06' }), '2026-01-06')
  // Month-end clamps to the short month while staying on the original day.
  assert.equal(nextRecurringDueDate('2026-01-31', 'monthly', { fromDate: '2026-02-28' }), '2026-02-28')
  assert.equal(nextRecurringDueDate('2026-01-31', 'monthly', { fromDate: '2026-03-01' }), '2026-03-31')
  // None or invalid inputs are returned unchanged.
  assert.equal(nextRecurringDueDate('2026-01-01', 'none', { fromDate: '2026-02-01' }), '2026-01-01')
  assert.equal(nextRecurringDueDate('not-a-date', 'daily', { fromDate: '2026-02-01' }), 'not-a-date')
})
