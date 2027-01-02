import test from 'node:test'
import assert from 'node:assert/strict'
import { capturePreviewRows, parseCaptureInput } from '../../src/utils/captureParser.js'

const NOW = '2026-03-10T09:00:00'

test('capture parser uses the supplied now for local today and relative dates', () => {
  const habit = parseCaptureInput('Habit: meditate #morning', { now: NOW })
  assert.equal(habit.intent, 'habit')
  assert.equal(habit.title, 'meditate')
  assert.equal(habit.date, '2026-03-10')
  assert.deepEqual(habit.tags, ['morning'])

  const task = parseCaptureInput('Add task pay rent tomorrow #bills #Urgent #bills', { now: NOW })
  assert.equal(task.intent, 'task')
  assert.equal(task.title, 'pay rent')
  assert.equal(task.date, '2026-03-11')
  assert.deepEqual(task.tags, ['bills', 'Urgent'])
  assert.equal(task.requires_clarification, false)
})

test('capture parser extracts reminders with time and tags', () => {
  const reminder = parseCaptureInput('Remind me to call mom tomorrow at 5pm #family', { now: NOW })
  assert.equal(reminder.intent, 'reminder')
  assert.equal(reminder.title, 'call mom')
  assert.equal(reminder.date, '2026-03-11')
  assert.equal(reminder.time, '17:00')
  assert.deepEqual(reminder.tags, ['family'])
})

test('capture parser keeps tags on notes, expenses and events', () => {
  const note = parseCaptureInput('Note: remember the milk #errand', { now: NOW })
  assert.equal(note.intent, 'note')
  assert.equal(note.content, 'remember the milk')
  assert.deepEqual(note.tags, ['errand'])

  const expense = parseCaptureInput('Spent ₱250 on lunch tomorrow #food', { now: NOW })
  assert.equal(expense.intent, 'expense')
  assert.equal(expense.amount, 250)
  assert.equal(expense.date, '2026-03-11')
  assert.deepEqual(expense.tags, ['food'])

  const event = parseCaptureInput('Schedule a meeting every Friday #work', { now: NOW })
  assert.equal(event.intent, 'event')
  assert.equal(event.recurrence, 'weekly')
  assert.equal(event.date, '2026-03-13')
  assert.deepEqual(event.tags, ['work'])
})

test('capture preview renders parsed tags', () => {
  const parsed = parseCaptureInput('Buy milk tomorrow #groceries #errands', { now: NOW })
  assert.equal(parsed.intent, 'task')
  assert.equal(parsed.title, 'Buy milk')
  assert.deepEqual(parsed.tags, ['groceries', 'errands'])
  const rows = capturePreviewRows(parsed)
  const tagRow = rows.find(row => row.label === 'Tags')
  assert.ok(tagRow)
  assert.equal(tagRow.value, 'groceries, errands')
})
