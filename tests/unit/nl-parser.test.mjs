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