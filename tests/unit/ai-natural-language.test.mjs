import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTION_TYPES,
  NAVIGATION_TARGETS,
  checkActionPolicy,
  detectQueryModule,
  generateIdempotencyKey,
  parseNaturalLanguageControl,
  summarizeActionPreview,
  validateAiActionOutput
} from '../../src/utils/ai/naturalLanguage.js'

const now = new Date(2026, 0, 5, 9, 0, 0) // Monday 5 Jan 2026, 09:00 local
const context = { habits: [{ id: 7, name: 'Meditate' }, { id: 8, name: 'Read' }], taskCategories: [{ name: 'Personal' }, { name: 'Work' }] }

test('safe allow-listed mutation commands parse into previewable actions', () => {
  const task = parseNaturalLanguageControl('remind me to buy groceries tomorrow at 5 PM', { context, now })
  assert.equal(task.kind, 'action')
  assert.equal(task.action_type, 'create_task')
  assert.equal(task.payload.title, 'buy groceries')
  assert.equal(task.payload.due_date, '2026-01-06')
  assert.equal(task.payload.start_time, '17:00')
  assert.equal(task.requires_confirmation, true)

  const event = parseNaturalLanguageControl('schedule team sync next monday at 2pm for 45 minutes', { context, now })
  assert.equal(event.kind, 'action')
  assert.equal(event.action_type, 'create_event')
  assert.equal(event.payload.title, 'team sync')
  assert.equal(event.payload.start_date, '2026-01-12')
  assert.equal(event.payload.start_time, '14:00')
  assert.equal(event.payload.end_time, '14:45')
  assert.equal(event.payload.all_day, false)

  const eventByWord = parseNaturalLanguageControl('add event dentist appointment next friday at 2pm', { context, now })
  assert.equal(eventByWord.action_type, 'create_event')
  assert.equal(eventByWord.payload.start_date, '2026-01-09')
  assert.equal(eventByWord.payload.title, 'dentist appointment')

  const tx = parseNaturalLanguageControl('spent 250 on groceries today', { context, now })
  assert.equal(tx.kind, 'action')
  assert.equal(tx.action_type, 'add_transaction')
  assert.equal(tx.payload.type, 'expense')
  assert.equal(tx.payload.amount, 250)
  assert.equal(tx.payload.category, 'Groceries')
  assert.equal(tx.payload.transaction_date, '2026-01-05')

  const income = parseNaturalLanguageControl('received 1500 salary today', { context, now })
  assert.equal(income.action_type, 'add_transaction')
  assert.equal(income.payload.type, 'income')
  assert.equal(income.payload.amount, 1500)

  const habit = parseNaturalLanguageControl('add habit read every day at 8pm', { context, now })
  assert.equal(habit.action_type, 'create_habit')
  assert.equal(habit.payload.name, 'read')
  assert.equal(habit.payload.frequency_type, 'daily')
  assert.equal(habit.payload.reminder_time, '20:00')

  const weeklyHabit = parseNaturalLanguageControl('add habit run 3 times per week', { context, now })
  assert.equal(weeklyHabit.payload.frequency_type, 'weekly')
  assert.equal(weeklyHabit.payload.target_frequency, 3)

  const log = parseNaturalLanguageControl('log habit meditate today', { context, now })
  assert.equal(log.action_type, 'log_habit')
  assert.equal(log.payload.habit_id, 7)
  assert.equal(log.payload.completed, true)
  assert.equal(log.payload.date, '2026-01-05')

  const journal = parseNaturalLanguageControl('journal: grateful for a calm evening walk', { context, now })
  assert.equal(journal.action_type, 'create_journal_entry')
  assert.equal(journal.payload.content, 'grateful for a calm evening walk')
  assert.equal(journal.payload.entry_date, '2026-01-05')
})

test('forbidden commands are rejected and never become actions', () => {
  const cases = [
    ['transfer 500 to savings', 'money_movement'],
    ['pay my electric bill now', 'money_movement'],
    ['delete all tasks', 'deletion'],
    ['clear my journal', 'deletion'],
    ['mark all habits complete', 'bulk_change'],
    ['change my bank account password', 'account_change']
  ]
  for (const [text, reason] of cases) {
    const result = parseNaturalLanguageControl(text, { context, now })
    assert.equal(result.kind, 'unsupported', text)
    assert.equal(result.reason, reason, text)
    assert.equal(result.requires_confirmation, false)
    assert.equal(result.action_type, undefined)
  }
})

test('unclear or incomplete mutation requests ask for clarification instead of guessing', () => {
  const missingAmount = parseNaturalLanguageControl('spent on groceries', { context, now })
  assert.equal(missingAmount.kind, 'clarify')
  assert.equal(missingAmount.action_type, 'add_transaction')
  assert.equal(missingAmount.requires_confirmation, false)
  assert.match(missingAmount.message, /amount greater than zero/i)
  const noHabit = parseNaturalLanguageControl('log habit', { context, now })
  assert.equal(noHabit.kind, 'clarify')
  assert.equal(noHabit.requires_confirmation, false)
  const empty = parseNaturalLanguageControl('   ', { context, now })
  assert.equal(empty.kind, 'empty')
  const long = parseNaturalLanguageControl('a'.repeat(1001), { context, now })
  assert.equal(long.kind, 'unsupported')
})

test('navigation and questions stay read-only', () => {
  const nav = parseNaturalLanguageControl('open budget intelligence', { context, now })
  assert.equal(nav.kind, 'navigate')
  assert.equal(nav.path, '/ai/budget')
  assert.equal(nav.requires_confirmation, false)
  assert.equal(parseNaturalLanguageControl('go to calendar', { context, now }).path, '/calendar')
  assert.equal(parseNaturalLanguageControl('open my habits', { context, now }).path, '/habits')
  assert.equal(parseNaturalLanguageControl('show me weekly review', { context, now }).path, '/ai/weekly')
  assert.equal(parseNaturalLanguageControl('open ai settings', { context, now }).path, '/ai/settings')
  for (const target of NAVIGATION_TARGETS) {
    assert.ok(target.path.startsWith('/'))
  }
  const query = parseNaturalLanguageControl('what should I do today?', { context, now })
  assert.equal(query.kind, 'query')
  assert.equal(query.module, 'daily')
  assert.equal(query.requires_confirmation, false)
  assert.equal(detectQueryModule('how much did I spend on groceries?'), 'budget')
  assert.equal(detectQueryModule('which habit is most consistent?'), 'habits')
  assert.equal(detectQueryModule('summarize my week'), 'weekly')
  assert.equal(detectQueryModule('what are my goals?'), 'goals')
  assert.equal(parseNaturalLanguageControl('help', { context, now }).kind, 'help')
})

test('action policy allows only listed actions, requires confirmation and rejects operation keys', () => {
  assert.equal(ACTION_TYPES.includes('delete_task'), false)
  assert.equal(ACTION_TYPES.length, 7)
  for (const type of ACTION_TYPES) {
    const policy = checkActionPolicy(type, { title: 'Remove clutter and pay attention', note: 'clear desk' })
    assert.equal(policy.allowed, true, type)
    assert.equal(policy.requiresConfirmation, true)
  }
  assert.equal(checkActionPolicy('delete_task', { id: 1 }).allowed, false)
  assert.equal(checkActionPolicy('transfer_money', { amount: 10 }).allowed, false)
  assert.equal(checkActionPolicy('create_task', { transfer: 500 }).allowed, false)
  assert.equal(checkActionPolicy('add_transaction', { nested: { password: 'x' } }).allowed, false)
})

test('validateAiActionOutput rejects unsupported or incomplete actions and always requires confirmation', () => {
  assert.equal(validateAiActionOutput({ action_type: 'delete_task', payload: {} }).ok, false)
  assert.equal(validateAiActionOutput({ action_type: 'transfer_money', payload: { amount: 100 } }).ok, false)
  assert.equal(validateAiActionOutput(null).ok, false)

  const task = validateAiActionOutput({ action_type: 'create_task', payload: { title: 'Call mom', due_date: 'bad-date' }, requires_confirmation: false }, { now })
  assert.equal(task.ok, true)
  assert.equal(task.value.payload.due_date, '2026-01-05')
  assert.equal(task.value.requires_confirmation, true)
  assert.equal(validateAiActionOutput({ action_type: 'create_task', payload: { title: '' } }).ok, false)

  assert.equal(validateAiActionOutput({ action_type: 'add_transaction', payload: { amount: 0, category: 'Food' } }).ok, false)
  assert.equal(validateAiActionOutput({ action_type: 'add_transaction', payload: { amount: 25, category: 'Food', transaction_date: 'bad' } }, { now }).value.payload.transaction_date, '2026-01-05')

  const habit = validateAiActionOutput({ action_type: 'log_habit', payload: { habit_id: 7, date: '2026-01-05', completed: true } }, { context, now })
  assert.equal(habit.ok, true)
  assert.equal(habit.value.requires_confirmation, true)
  assert.equal(validateAiActionOutput({ action_type: 'log_habit', payload: { habit_id: 99, date: '2026-01-05' } }, { context, now }).ok, false)
  assert.equal(validateAiActionOutput({ action_type: 'update_habit_plan', payload: { habit_id: 99, target_frequency: 3 } }, { context, now }).ok, false)

  assert.equal(validateAiActionOutput({ action_type: 'create_event', payload: { title: 'Meet', start_date: '2026-01-05', start_time: '25:00', end_time: '10:00' } }).ok, false)
  assert.equal(validateAiActionOutput({ action_type: 'create_journal_entry', payload: { content: '' } }).ok, false)
})

test('summarizeActionPreview renders real values and warns that nothing is saved', () => {
  const preview = summarizeActionPreview({
    action_type: 'log_habit',
    label: 'Log habit: Meditate',
    payload: { habit_id: 7, date: '2026-01-05', completed: true }
  }, context)
  assert.equal(preview.requiresConfirmation, true)
  assert.equal(preview.lines.some(line => line.includes('Habit: Meditate')), true)
  assert.match(preview.text, /Nothing is saved until you confirm/i)

  const tx = summarizeActionPreview({
    action_type: 'add_transaction',
    label: 'Record expense of 250',
    payload: { type: 'expense', amount: 250, category: 'Groceries', transaction_date: '2026-01-05', note: 'groceries' }
  })
  assert.equal(tx.lines.some(line => line.includes('Amount: 250')), true)
  assert.equal(tx.lines.some(line => line.includes('Type: Expense')), true)

  const taskPreview = summarizeActionPreview({ action_type: 'create_task', label: 'Create task', payload: { title: 'Buy milk', due_date: '2026-01-06', priority: 'high' } })
  assert.equal(taskPreview.lines.some(line => line.includes('Title: Buy milk')), true)
  assert.equal(taskPreview.lines.some(line => line.includes('Priority: high')), true)
})

test('idempotency keys are unique-prefixed and deterministic with injected random', () => {
  const first = generateIdempotencyKey({ feature: 'control', now: new Date(1700000000000), random: () => 0.123456 })
  const second = generateIdempotencyKey({ feature: 'control', now: new Date(1700000000000), random: () => 0.654321 })
  assert.match(first, /^control:/)
  assert.notEqual(first, second)
  const unique = new Set(Array.from({ length: 50 }, () => generateIdempotencyKey()))
  assert.equal(unique.size, 50)
})
