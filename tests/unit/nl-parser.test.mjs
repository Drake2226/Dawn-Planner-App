import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTaskInput } from '../../src/utils/nlTaskParser.js'

test('parses title, date, time and priority', () => {
  const r = parseTaskInput('Pay electricity bill tomorrow at 9 AM, high priority.')
  assert.ok(r.title.toLowerCase().includes('pay electricity bill'))
  assert.ok(r.due_date)
  assert.equal(r.due_time, '09:00')
  assert.equal(r.priority, 'high')
})

test('parses recurrence weekly', () => {
  const r = parseTaskInput('Study Vue.js every weekday at 7 PM.')
  assert.equal(r.recurrence, 'weekdays')
})

test('parses relative date', () => {
  const r = parseTaskInput('Submit my project on January 15.')
  assert.ok(r.due_date)
})

test('empty input requires clarification', () => {
  const r = parseTaskInput('')
  assert.equal(r.requires_clarification, true)
})

test('parses urgent keyword', () => {
  const r = parseTaskInput('Finish my report before Friday, urgent.')
  assert.equal(r.priority, 'urgent')
})

test('uses the supplied now instead of the system date for relative dates', () => {
  const now = '2026-03-10T23:30:00'
  assert.equal(parseTaskInput('Plan tomorrow', { now }).due_date, '2026-03-11')
  assert.equal(parseTaskInput('Plan today', { now }).due_date, '2026-03-10')
  assert.equal(parseTaskInput('Plan in 3 days', { now }).due_date, '2026-03-13')
  assert.equal(parseTaskInput('Plan next week', { now }).due_date, '2026-03-17')
  assert.equal(
    parseTaskInput('Plan tomorrow', { now: new Date(2026, 2, 10, 12) }).due_date,
    '2026-03-11'
  )
})

test('computes weekdays in local time from the supplied now', () => {
  // 2026-03-10 is a Tuesday.
  const now = '2026-03-10T09:00:00'
  assert.equal(parseTaskInput('Call mom Friday', { now }).due_date, '2026-03-13')
  assert.equal(parseTaskInput('Call mom Monday', { now }).due_date, '2026-03-16')
  assert.equal(parseTaskInput('Call mom this Wednesday', { now }).due_date, '2026-03-11')
  assert.equal(parseTaskInput('Call mom Tuesday', { now }).due_date, '2026-03-17')
})

test('resolves month names to local dates and rolls past dates to next year', () => {
  const now = '2026-03-10T09:00:00'
  assert.equal(parseTaskInput('Submit report on March 15', { now }).due_date, '2026-03-15')
  assert.equal(parseTaskInput('Submit report on 15 March', { now }).due_date, '2026-03-15')
  assert.equal(parseTaskInput('Submit report on January 15', { now }).due_date, '2027-01-15')
  assert.equal(parseTaskInput('Submit report on February 30', { now }).due_date, null)
  // Same-year month/day in the future stays in the current year.
  assert.equal(parseTaskInput('Submit report on December 1', { now }).due_date, '2026-12-01')
})

test('extracts and normalizes hashtag tags while stripping them from the title', () => {
  const now = '2026-03-10T09:00:00'
  const r = parseTaskInput('Finish report tomorrow #work #urgent #Work', { now })
  assert.equal(r.title, 'Finish report')
  assert.equal(r.due_date, '2026-03-11')
  assert.deepEqual(r.tags, ['work', 'urgent'])
  assert.equal(r.requires_clarification, false)

  const onlyTags = parseTaskInput('Review PR #code-review', { now })
  assert.equal(onlyTags.title, 'Review PR')
  assert.deepEqual(onlyTags.tags, ['code-review'])
  assert.equal(onlyTags.requires_clarification, false)
})

test('needs clarification when there is no title', () => {
  const r = parseTaskInput('   ', { now: '2026-03-10T09:00:00' })
  assert.equal(r.requires_clarification, true)
  assert.equal(r.title, '')
  assert.deepEqual(r.tags, [])
})