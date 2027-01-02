import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_DUPLICATE_WINDOW_MS,
  DUPLICATE_GUARD_MS,
  buildRecurringKey,
  findRecentDuplicate,
  newTaskKey,
  normalizeIdempotencyKey,
  normalizeTitle,
  recentDuplicateCopy,
  taskFingerprint
} from '../../src/utils/taskDedupe.js'

test('idempotency keys are trimmed, nullable and length capped', () => {
  assert.equal(normalizeIdempotencyKey('  task-key-1  '), 'task-key-1')
  assert.equal(normalizeIdempotencyKey(''), null)
  assert.equal(normalizeIdempotencyKey('   '), null)
  assert.equal(normalizeIdempotencyKey(null), null)
  assert.equal(normalizeIdempotencyKey(undefined), null)
  assert.equal(normalizeIdempotencyKey('x'.repeat(200)).length, 120)
})

test('newTaskKey returns unique keys that pass normalization', () => {
  const first = newTaskKey()
  const second = newTaskKey()
  assert.ok(first && second)
  assert.notEqual(first, second)
  assert.equal(normalizeIdempotencyKey(first), first)
  assert.match(first, /^task:/)
})

test('recurring keys are stable for a task and date and ignore missing input', () => {
  assert.equal(buildRecurringKey(7, '2026-01-02'), 'recurring:7:2026-01-02')
  assert.equal(buildRecurringKey(7, '2026-01-02'), buildRecurringKey(7, '2026-01-02'))
  assert.notEqual(buildRecurringKey(7, '2026-01-02'), buildRecurringKey(7, '2026-01-03'))
  assert.equal(buildRecurringKey(null, '2026-01-02'), null)
  assert.equal(buildRecurringKey(7, ''), null)
  assert.equal(buildRecurringKey(0, '2026-01-02'), 'recurring:0:2026-01-02')
})

test('fingerprints ignore case and extra whitespace but keep schedule fields', () => {
  const base = { title: '  Pay  Bill ', description: 'Electric', due_date: '2026-01-02', start_time: '09:00', category: 'Work' }
  const same = { title: 'pay bill', description: 'electric', due_date: '2026-01-02', start_time: '09:00', category: 'work' }
  assert.equal(normalizeTitle('  Pay   Bill '), 'pay bill')
  assert.equal(taskFingerprint(base), taskFingerprint(same))
  assert.notEqual(taskFingerprint(base), taskFingerprint({ ...same, due_date: '2026-01-03' }))
  assert.notEqual(taskFingerprint(base), taskFingerprint({ ...same, start_time: '10:00' }))
})

test('recent duplicate finds a matching task only inside the window', () => {
  const now = Date.parse('2026-01-02T10:00:10.000Z')
  const candidate = { title: 'Pay bill', description: '', due_date: '2026-01-02', start_time: null, category: 'Personal' }
  const fresh = {
    id: 1, title: 'pay bill', description: '', due_date: '2026-01-02', start_time: null,
    category: 'personal', status: 'pending', created_at: '2026-01-02T10:00:08.000Z'
  }
  const old = { ...fresh, id: 2, created_at: '2026-01-02T09:59:00.000Z' }
  const done = { ...fresh, id: 3, status: 'completed' }
  const other = { ...fresh, id: 4, due_date: '2026-01-03' }

  assert.equal(findRecentDuplicate([fresh], candidate, { now }).id, 1)
  assert.equal(findRecentDuplicate([old], candidate, { now }), null)
  assert.equal(findRecentDuplicate([done], candidate, { now }), null)
  assert.equal(findRecentDuplicate([other], candidate, { now }), null)
  assert.equal(findRecentDuplicate([fresh], candidate, { now, excludeId: 1 }), null)
  assert.equal(findRecentDuplicate([fresh], { ...candidate, title: 'Other' }, { now }), null)
  assert.equal(findRecentDuplicate([], candidate, { now }), null)
  assert.equal(findRecentDuplicate(null, candidate, { now }), null)
  assert.equal(findRecentDuplicate([fresh], { ...candidate, title: '   ' }, { now }), null)
})

test('recent duplicate copy guards a double tap for two seconds', () => {
  assert.equal(DUPLICATE_GUARD_MS, 2000)
  const now = 10_000
  assert.equal(recentDuplicateCopy({ at: now - 500, copyId: 22 }, now), 22)
  assert.equal(recentDuplicateCopy({ at: now, copyId: 0 }, now), 0)
  assert.equal(recentDuplicateCopy({ at: now - 2001, copyId: 22 }, now), null)
  assert.equal(recentDuplicateCopy({ at: now + 1, copyId: 22 }, now), null)
  assert.equal(recentDuplicateCopy({ at: now, copyId: null }, now), null)
  assert.equal(recentDuplicateCopy({ at: now }, now), null)
  assert.equal(recentDuplicateCopy(null, now), null)
  assert.equal(recentDuplicateCopy(undefined, now), null)
})

test('duplicate window default is five seconds', () => {
  assert.equal(DEFAULT_DUPLICATE_WINDOW_MS, 5000)
  const now = Date.parse('2026-01-02T10:00:10.000Z')
  const candidate = { title: 'Call mom', description: '', due_date: '2026-01-02', start_time: null, category: 'personal' }
  const edge = {
    id: 5, title: 'Call mom', due_date: '2026-01-02', description: '', start_time: null,
    category: 'personal', status: 'in_progress', created_at: '2026-01-02T10:00:05.000Z'
  }
  const justOutside = { ...edge, id: 6, created_at: '2026-01-02T10:00:04.999Z' }
  assert.equal(findRecentDuplicate([edge], candidate, { now })?.id, 5)
  assert.equal(findRecentDuplicate([justOutside], candidate, { now }), null)
})
