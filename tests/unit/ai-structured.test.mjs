import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AI_PROMPT_VERSION,
  hasDiagnosticClaim,
  parseJsonResponse,
  validateAnswerOutput,
  validateDailyPlanOutput,
  validateInsightOutput,
  validateTaskClassificationOutput
} from '../../src/utils/ai/structured.js'

const day = '2026-01-10'

function validContext() {
  return {
    date: day,
    tasks: [{ id: 1, title: 'Write report' }, { id: 2, title: 'Pay rent' }],
    habits: [{ id: 5, name: 'Meditate' }],
    goals: [{ id: 9, title: 'Get fit' }],
    events: [{ id: 77, title: 'Standup', start_at: `${day}T09:00`, end_at: `${day}T09:30` }],
    busyIntervals: [{ id: 77, title: 'Standup', start_at: `${day}T09:00`, end_at: `${day}T09:30` }]
  }
}

test('parseJsonResponse handles raw JSON, fenced JSON, prose-wrapped JSON and invalid text', () => {
  assert.deepEqual(parseJsonResponse('{"a":1}'), { a: 1 })
  assert.deepEqual(parseJsonResponse('```json\n{"a":2}\n```'), { a: 2 })
  assert.deepEqual(parseJsonResponse('Here is the result:\n{"a":3}\nThanks'), { a: 3 })
  assert.equal(parseJsonResponse('not json at all'), null)
  assert.equal(parseJsonResponse(''), null)
  assert.deepEqual(parseJsonResponse({ already: true }), { already: true })
})

test('diagnostic claims are detected and blocked in answer and insight output', () => {
  assert.equal(hasDiagnosticClaim('You have depression and should seek help.'), true)
  assert.equal(hasDiagnosticClaim('This indicates anxiety disorder.'), true)
  assert.equal(hasDiagnosticClaim('You wrote that you felt tired after work.'), false)
  assert.equal(hasDiagnosticClaim('Consider talking to a qualified professional.'), false)

  const insight = validateInsightOutput({ summary: 'You likely have ADHD.', points: [], recommendations: [] })
  assert.equal(insight.ok, false)
  const answer = validateAnswerOutput({ answer: 'You are diagnosed with PTSD.', basis: 'journal' })
  assert.equal(answer.ok, false)
})

test('validateAnswerOutput keeps estimate flag and basis with defaults', () => {
  const result = validateAnswerOutput({ answer: 'You spent 1000 this month.', basis: 'recorded transactions', is_estimate: false, points: ['Food: 400'] })
  assert.equal(result.ok, true)
  assert.equal(result.value.isEstimate, false)
  assert.equal(result.value.basis, 'recorded transactions')
  assert.deepEqual(result.value.points, ['Food: 400'])
  const empty = validateAnswerOutput({ basis: 'none' })
  assert.equal(empty.ok, false)
  const forecast = validateAnswerOutput({ answer: 'Projected to spend 2500.', isEstimate: true })
  assert.equal(forecast.value.isEstimate, true)
  assert.equal(forecast.value.basis, 'provided app context')
})

test('validateDailyPlanOutput accepts a valid grounded plan', () => {
  const context = validContext()
  const result = validateDailyPlanOutput({
    summary: 'Focus on the report first.',
    priorities: [
      { task_id: '1', bucket: 'must', rationale: 'Due today and high priority.' },
      { task_id: '2', bucket: 'should', rationale: 'Important but flexible.' }
    ],
    schedule: [
      { item_type: 'task', source_id: '1', title: 'Write report', start_at: `${day}T10:00`, end_at: `${day}T11:00`, rationale: 'Deep work' },
      { item_type: 'habit', source_id: '5', title: 'Meditate', start_at: `${day}T11:15`, end_at: `${day}T11:30`, rationale: 'Routine' },
      { item_type: 'break', source_id: '', title: 'Stretch', start_at: `${day}T11:30`, end_at: `${day}T11:45`, rationale: 'Reset' }
    ],
    postponed: [{ task_id: '2', reason: 'No time left' }],
    warnings: ['Keep the afternoon flexible.']
  }, context)
  assert.equal(result.ok, true, result.errors.join('; '))
  assert.equal(result.value.priorities.length, 2)
  assert.equal(result.value.schedule.length, 3)
  assert.equal(result.value.schedule[0].source_id, '1')
  assert.equal(result.value.postponed.length, 1)
})

test('validateDailyPlanOutput rejects fabricated IDs, overlaps, out-of-hours and long blocks', () => {
  const context = validContext()
  const unknownTask = validateDailyPlanOutput({
    summary: 'Plan',
    priorities: [{ task_id: '999', bucket: 'must', rationale: 'Invented' }],
    schedule: [],
    postponed: []
  }, context)
  assert.equal(unknownTask.ok, false)
  assert.match(unknownTask.errors.join(' '), /Unknown task id/)

  const overlapBusy = validateDailyPlanOutput({
    summary: 'Plan',
    priorities: [],
    schedule: [{ item_type: 'task', source_id: '1', title: 'Write report', start_at: `${day}T09:10`, end_at: `${day}T10:00`, rationale: 'Overlaps standup' }]
  }, context)
  assert.equal(overlapBusy.ok, false)
  assert.match(overlapBusy.errors.join(' '), /overlaps an existing commitment/)

  const outOfHours = validateDailyPlanOutput({
    summary: 'Plan',
    priorities: [],
    schedule: [{ item_type: 'task', source_id: '1', title: 'Too early', start_at: `${day}T04:00`, end_at: `${day}T05:00`, rationale: 'No' }]
  }, context)
  assert.equal(outOfHours.ok, false)
  assert.match(outOfHours.errors.join(' '), /05:00 and 23:59/)

  const tooLong = validateDailyPlanOutput({
    summary: 'Plan',
    priorities: [],
    schedule: [{ item_type: 'task', source_id: '1', title: 'Marathon', start_at: `${day}T12:00`, end_at: `${day}T18:30`, rationale: 'Too long' }]
  }, context)
  assert.equal(tooLong.ok, false)
  assert.match(tooLong.errors.join(' '), /longer than 6 hours/)

  const overlapProposal = validateDailyPlanOutput({
    summary: 'Plan',
    priorities: [],
    schedule: [
      { item_type: 'task', source_id: '1', title: 'A', start_at: `${day}T12:00`, end_at: `${day}T13:00`, rationale: 'A' },
      { item_type: 'task', source_id: '2', title: 'B', start_at: `${day}T12:30`, end_at: `${day}T13:30`, rationale: 'B' }
    ]
  }, context)
  assert.equal(overlapProposal.ok, false)
  assert.match(overlapProposal.errors.join(' '), /overlaps another proposed item/)

  const wrongDay = validateDailyPlanOutput({
    summary: 'Plan',
    priorities: [],
    schedule: [{ item_type: 'task', source_id: '1', title: 'Tomorrow', start_at: '2026-01-11T12:00', end_at: '2026-01-11T13:00', rationale: 'Wrong day' }]
  }, context)
  assert.equal(wrongDay.ok, false)
  assert.match(wrongDay.errors.join(' '), /selected day/)

  const unknownEvent = validateDailyPlanOutput({
    summary: 'Plan',
    priorities: [],
    schedule: [{ item_type: 'event', source_id: '1234', title: 'Mystery', start_at: `${day}T12:00`, end_at: `${day}T13:00`, rationale: 'x' }]
  }, context)
  assert.equal(unknownEvent.ok, false)
  assert.match(unknownEvent.errors.join(' '), /Unknown event id/)

  const missingSummary = validateDailyPlanOutput({ summary: '', priorities: [], schedule: [], postponed: [] }, context)
  assert.equal(missingSummary.ok, false)
})

test('validateInsightOutput normalizes suggestions and clamps lists', () => {
  const result = validateInsightOutput({
    summary: 'Spending rose in Food.',
    points: ['Point one', '', 'Point two'],
    recommendations: [{ title: 'Cook at home', explanation: 'Saves money', priority: 'high' }, { title: 'Invalid priority', priority: 'extreme' }, 'Pack lunch']
  })
  assert.equal(result.ok, true)
  assert.equal(result.value.points.length, 2)
  assert.equal(result.value.recommendations.length, 3)
  assert.equal(result.value.recommendations[0].priority, 'high')
  assert.equal(result.value.recommendations[1].priority, 'medium')
  assert.equal(result.value.recommendations[2].title, 'Pack lunch')
})

test('validateTaskClassificationOutput only accepts real task ids and valid priorities', () => {
  const context = { tasks: [{ id: 1 }, { id: 2 }] }
  const ok = validateTaskClassificationOutput({ items: [{ task_id: '1', priority: 'high', urgent: true, reason: 'Due soon' }] }, context)
  assert.equal(ok.ok, true)
  const badId = validateTaskClassificationOutput({ items: [{ task_id: '99', priority: 'high' }] }, context)
  assert.equal(badId.ok, false)
  const badPriority = validateTaskClassificationOutput({ items: [{ task_id: '1', priority: 'critical' }] }, context)
  assert.equal(badPriority.ok, false)
  assert.equal(AI_PROMPT_VERSION, 'dawn-ai-v1')
})
