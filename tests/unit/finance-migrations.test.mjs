import test from 'node:test'
import assert from 'node:assert/strict'
import initSqlJs from 'sql.js'
import {
  INDEX_STATEMENTS,
  SCHEMA_STATEMENTS,
  SCHEMA_VERSION,
  SLEEP_LOGS_V25_REBUILD,
  SLEEP_LOGS_V25_TABLE,
  TABLE_NAMES
} from '../../src/database/schema/schema.js'
import {
  DEFAULT_PROVIDER_INTEGRATIONS,
  RETAILER_SEED_ROWS,
  SHOPPING_BATCH11_ALTERS,
  SHOPPING_BATCH11_INDEX_STATEMENTS,
  SHOPPING_BATCH11_STATEMENTS,
  SHOPPING_BATCH11_TABLE_NAMES
} from '../../src/database/schema/shoppingBatch11Schema.js'
import {
  BUDGET_INDEX_STATEMENTS,
  BUDGET_SCHEMA_STATEMENTS,
  BUDGET_TABLE_NAMES
} from '../../src/database/schema/budgetSchema.js'
import {
  BILL_STATEMENTS,
  CORE_FINANCE_STATEMENTS,
  DEBT_STATEMENTS,
  FINANCE_TABLE_NAMES,
  NET_WORTH_STATEMENTS,
  RECEIPT_STATEMENTS,
  RECURRING_BILLS_V8_REBUILD,
  ROLLOVER_ALTERS,
  ROLLOVER_STATEMENTS,
  SIMULATOR_STATEMENTS,
  SUBSCRIPTION_STATEMENTS,
  TRANSACTIONS_V6_REBUILD
} from '../../src/database/schema/financeSchema.js'
import {
  DEFAULT_TASK_CATEGORIES,
  TASK_BATCH1_ALTERS,
  TASK_BATCH1_INDEX_STATEMENTS,
  TASK_FOUNDATION_BATCH1_ALTERS,
  TASK_FOUNDATION_BATCH1_INDEX_STATEMENTS
} from '../../src/database/schema/taskSchema.js'
import {
  EXPERIENCE_BATCH8_INDEX_STATEMENTS,
  EXPERIENCE_BATCH8_STATEMENTS,
  EXPERIENCE_BATCH8_TABLE_NAMES
} from '../../src/database/schema/experienceBatch8Schema.js'
import {
  AI_BATCH9_ALTERS,
  AI_BATCH9_INDEX_STATEMENTS,
  AI_BATCH9_STATEMENTS,
  AI_BATCH9_TABLE_NAMES
} from '../../src/database/schema/aiBatch9Schema.js'
import {
  DEFAULT_SHOPPING_CATEGORIES,
  ESTABLISHMENT_CATEGORIES,
  SHOPPING_BATCH10_INDEX_STATEMENTS,
  SHOPPING_BATCH10_STATEMENTS,
  SHOPPING_BATCH10_TABLE_NAMES
} from '../../src/database/schema/shoppingBatch10Schema.js'
import {
  JOURNAL_BATCH3_ALTERS,
  JOURNAL_BATCH3_INDEX_STATEMENTS,
  JOURNAL_BATCH3_STATEMENTS,
  JOURNAL_DEFAULT_GRATITUDE_CATEGORIES,
  JOURNAL_DEFAULT_MOODS,
  JOURNAL_DEFAULT_PROMPTS,
  JOURNAL_TABLE_NAMES
} from '../../src/database/schema/journalSchema.js'
import {
  WELLNESS_BATCH4_INDEX_STATEMENTS,
  WELLNESS_BATCH4_STATEMENTS,
  WELLNESS_DEFAULT_SELF_CARE_CATEGORIES,
  WELLNESS_DEFAULT_WORKOUT_CATEGORIES,
  WELLNESS_TABLE_NAMES
} from '../../src/database/schema/wellnessBatch4Schema.js'
import {
  GROWTH_BATCH5_ALTERS,
  GROWTH_BATCH5_INDEX_STATEMENTS,
  GROWTH_BATCH5_STATEMENTS,
  GROWTH_DEFAULT_LIFE_AREAS,
  GROWTH_TABLE_NAMES
} from '../../src/database/schema/growthBatch5Schema.js'
import {
  GAMIFICATION_BATCH6_ALTERS,
  GAMIFICATION_BATCH6_INDEX_STATEMENTS,
  GAMIFICATION_BATCH6_STATEMENTS,
  GAMIFICATION_TABLE_NAMES
} from '../../src/database/schema/gamificationBatch6Schema.js'
import {
  CALENDAR_BATCH7_ALTERS,
  CALENDAR_BATCH7_INDEX_STATEMENTS,
  CALENDAR_BATCH7_STATEMENTS,
  CALENDAR_TABLE_NAMES
} from '../../src/database/schema/calendarBatch7Schema.js'
import { REWARD_CATALOG } from '../../src/utils/gamification/catalog.js'
import { levelFromXp } from '../../src/utils/gamification/progression.js'

const NOW = '2025-01-31T00:00:00.000Z'

function rowsOf(db, sql, params = []) {
  if (params.length) {
    const statement = db.prepare(sql)
    statement.bind(params)
    const rows = []
    while (statement.step()) rows.push(statement.getAsObject())
    statement.free()
    return rows
  }
  const result = db.exec(sql)
  if (!result.length) return []
  const { columns, values } = result[0]
  return values.map(row => Object.fromEntries(columns.map((column, index) => [column, row[index]])))
}

function scalar(db, sql) {
  const rows = rowsOf(db, sql)
  const first = rows[0]
  return first ? Object.values(first)[0] : undefined
}

// Mirrors swapRebuiltTable in src/database/migrations/index.js.
function swapRebuiltTable(db, { newTable, oldTable, columns, selectSql, indexes = [] }) {
  db.run('PRAGMA foreign_keys = OFF')
  try {
    db.run(`INSERT INTO ${newTable} (${columns.join(', ')}) ${selectSql}`)
    const oldCount = Number(scalar(db, `SELECT COUNT(*) AS total FROM ${oldTable}`))
    const newCount = Number(scalar(db, `SELECT COUNT(*) AS total FROM ${newTable}`))
    assert.equal(newCount, oldCount, `row count preserved for ${oldTable}`)
    db.run(`DROP TABLE ${oldTable}`)
    db.run(`ALTER TABLE ${newTable} RENAME TO ${oldTable}`)
    for (const statement of indexes) db.run(statement)
    assert.deepEqual(rowsOf(db, 'PRAGMA foreign_key_check'), [])
  } finally {
    db.run('PRAGMA foreign_keys = ON')
  }
}

function seedLegacyV5(db) {
  for (const statement of [...SCHEMA_STATEMENTS, ...INDEX_STATEMENTS, ...BUDGET_SCHEMA_STATEMENTS, ...BUDGET_INDEX_STATEMENTS]) {
    db.run(statement)
  }
  db.run('PRAGMA user_version = 5')

  // Legacy transactions (v1 schema: REAL amount, income/expense only, no minor units).
  db.run(
    `INSERT INTO transactions
      (id, type, amount, category, note, transaction_date, is_recurring, recurrence, next_date, parent_id, created_at, updated_at)
     VALUES
      (1, 'expense', 1234.56, 'Food', 'Groceries', '2025-01-10', 0, 'none', NULL, NULL, ?, ?),
      (2, 'income', 2500, 'Income', 'Salary', '2025-01-15', 1, 'monthly', '2025-02-15', NULL, ?, ?)`,
    [NOW, NOW, NOW, NOW]
  )
  // Legacy budgets (v1 schema: REAL amount, no base_amount_minor/currency).
  db.run(
    `INSERT INTO budgets (id, category, month, amount, created_at, updated_at)
     VALUES (1, 'Food', '2025-01', 5000.25, ?, ?)`,
    [NOW, NOW]
  )
  // Legacy recurring bill (v4 schema: limited frequency CHECK and no minor units).
  db.run(
    `INSERT INTO recurring_bills
      (id, name, category, amount, provider, frequency, due_date, next_due_date, last_paid_date, active, notes, created_at, updated_at)
     VALUES
      (1, 'Electric', 'Bills', 1200.50, 'Meralco', 'monthly', '2025-01-18', '2025-02-18', '2025-01-18', 1, 'Main bill', ?, ?)`,
    [NOW, NOW]
  )
}

test('migrations 6-21 preserve legacy data and add the complete finance, journal, task, wellness, growth, gamification and calendar schema', async () => {
  const SQL = await initSqlJs()
  const db = new SQL.Database()
  try {
    seedLegacyV5(db)
    assert.equal(Number(scalar(db, 'PRAGMA user_version')), 5)
    // Before migration 6 the ledger only accepts income/expense.
    assert.throws(() => {
      db.run(`INSERT INTO transactions (type, amount, category, transaction_date, created_at, updated_at)
              VALUES ('transfer', 1, 'Transfer', '2025-01-20', ?, ?)`, [NOW, NOW])
    })

    // Migration 6: ledger foundation + transactions rebuild.
    for (const statement of CORE_FINANCE_STATEMENTS) db.run(statement)
    swapRebuiltTable(db, TRANSACTIONS_V6_REBUILD)
    db.run('PRAGMA user_version = 6')

    const transactions = rowsOf(db, 'SELECT * FROM transactions ORDER BY id')
    assert.equal(transactions.length, 2)
    assert.equal(transactions[0].type, 'expense')
    assert.equal(transactions[0].amount, 1234.56)
    assert.equal(transactions[0].amount_minor, 123456)
    assert.equal(transactions[0].currency, '')
    assert.equal(transactions[0].account_id, null)
    assert.equal(transactions[0].transfer_id, null)
    assert.equal(transactions[0].source_type, 'manual')
    assert.equal(transactions[0].source_id, null)
    assert.equal(transactions[0].category, 'Food')
    assert.equal(transactions[0].note, 'Groceries')
    assert.equal(transactions[0].transaction_date, '2025-01-10')
    assert.equal(transactions[0].is_recurring, 0)
    assert.equal(transactions[0].recurrence, 'none')
    assert.equal(transactions[0].voided_at, null)
    assert.equal(transactions[0].created_at, NOW)
    assert.equal(transactions[0].updated_at, NOW)

    assert.equal(transactions[1].type, 'income')
    assert.equal(transactions[1].amount, 2500)
    assert.equal(transactions[1].amount_minor, 250000)
    assert.equal(transactions[1].is_recurring, 1)
    assert.equal(transactions[1].recurrence, 'monthly')
    assert.equal(transactions[1].next_date, '2025-02-15')

    // The rebuilt CHECK accepts transfer rows, and still rejects unknown types.
    db.run(
      `INSERT INTO transactions
        (type, amount, amount_minor, currency, source_type, category, note, transaction_date, idempotency_key, created_at, updated_at)
       VALUES ('transfer', 10, 1000, 'PHP', 'transfer', 'Transfer', 'Move funds', '2025-01-20', 'txn-key-1', ?, ?)`,
      [NOW, NOW]
    )
    assert.equal(rowsOf(db, "SELECT * FROM transactions WHERE type = 'transfer'").length, 1)
    assert.throws(() => {
      db.run(`INSERT INTO transactions (type, amount, category, transaction_date, created_at, updated_at)
              VALUES ('refund', 1, 'Other', '2025-01-20', ?, ?)`, [NOW, NOW])
    })

    // Idempotency keys are unique when present but multiple NULL/empty keys are allowed.
    assert.throws(() => {
      db.run(`INSERT INTO transactions
        (type, amount, amount_minor, currency, source_type, category, transaction_date, idempotency_key, created_at, updated_at)
        VALUES ('expense', 1, 100, 'PHP', 'manual', 'Food', '2025-01-20', 'txn-key-1', ?, ?)`, [NOW, NOW])
    })
    db.run(`INSERT INTO transactions
      (type, amount, amount_minor, currency, source_type, category, transaction_date, created_at, updated_at)
      VALUES ('expense', 1, 100, 'PHP', 'manual', 'Food', '2025-01-20', ?, ?), ('expense', 2, 200, 'PHP', 'manual', 'Food', '2025-01-20', ?, ?)`,
    [NOW, NOW, NOW, NOW])

    // Migration 7: debts.
    for (const statement of DEBT_STATEMENTS) db.run(statement)
    db.run('PRAGMA user_version = 7')

    // Migration 8: billing occurrences + recurring_bills rebuild.
    for (const statement of BILL_STATEMENTS) db.run(statement)
    swapRebuiltTable(db, RECURRING_BILLS_V8_REBUILD)
    db.run('PRAGMA user_version = 8')

    const bills = rowsOf(db, 'SELECT * FROM recurring_bills ORDER BY id')
    assert.equal(bills.length, 1)
    assert.equal(bills[0].id, 1)
    assert.equal(bills[0].name, 'Electric')
    assert.equal(bills[0].category, 'Bills')
    assert.equal(bills[0].amount, 1200.5)
    assert.equal(bills[0].amount_minor, 120050)
    assert.equal(bills[0].amount_type, 'fixed')
    assert.equal(bills[0].currency, 'PHP')
    assert.equal(bills[0].provider, 'Meralco')
    assert.equal(bills[0].frequency, 'monthly')
    assert.equal(bills[0].interval_count, 1)
    assert.equal(bills[0].interval_unit, 'month')
    assert.equal(bills[0].due_date, '2025-01-18')
    assert.equal(bills[0].next_due_date, '2025-02-18')
    assert.equal(bills[0].last_paid_date, '2025-01-18')
    assert.equal(bills[0].end_date, null)
    assert.equal(bills[0].account_id, null)
    assert.equal(bills[0].autopay, 0)
    assert.equal(bills[0].reminder_days, 0)
    assert.equal(bills[0].reminder_enabled, 1)
    assert.equal(bills[0].active, 1)
    assert.equal(bills[0].archived, 0)
    assert.equal(bills[0].notes, 'Main bill')

    // The widened billing frequency CHECK accepts the new schedules.
    db.run(
      `INSERT INTO recurring_bills
        (name, category, amount, amount_minor, frequency, interval_count, interval_unit, next_due_date, created_at, updated_at)
       VALUES
        ('Insurance', 'Bills', 600, 60000, 'semiannual', 1, 'month', '2025-06-01', ?, ?),
        ('Water Filter', 'Bills', 75.50, 7550, 'custom', 2, 'week', '2025-02-01', ?, ?),
        ('Daily Coffee', 'Food', 120, 12000, 'daily', 1, 'day', '2025-02-01', ?, ?),
        ('Quarterly Tax', 'Bills', 900, 90000, 'quarterly', 1, 'month', '2025-04-01', ?, ?),
        ('Annual Fee', 'Bills', 1500, 150000, 'yearly', 1, 'year', '2026-01-01', ?, ?)`,
      [NOW, NOW, NOW, NOW, NOW, NOW, NOW, NOW, NOW, NOW]
    )
    assert.equal(
      rowsOf(db, "SELECT name, frequency FROM recurring_bills WHERE name <> 'Electric' ORDER BY id").map(row => row.frequency).join(','),
      'semiannual,custom,daily,quarterly,yearly'
    )
    assert.throws(() => {
      db.run(`INSERT INTO recurring_bills (name, amount, amount_minor, frequency, next_due_date, created_at, updated_at)
              VALUES ('Bad', 1, 100, 'hourly', '2025-02-01', ?, ?)`, [NOW, NOW])
    })

    // Migration 9: subscriptions.
    for (const statement of SUBSCRIPTION_STATEMENTS) db.run(statement)
    db.run('PRAGMA user_version = 9')

    // Migration 10: net worth and forecast, including the singleton assumptions row.
    for (const statement of NET_WORTH_STATEMENTS) db.run(statement)
    db.run(
      `INSERT OR IGNORE INTO forecast_assumptions (id, currency, updated_at) VALUES (1, 'PHP', ?)`,
      [NOW]
    )
    db.run('PRAGMA user_version = 10')
    assert.equal(rowsOf(db, 'SELECT * FROM forecast_assumptions WHERE id = 1').length, 1)

    // Migration 11: receipts.
    for (const statement of RECEIPT_STATEMENTS) db.run(statement)
    db.run('PRAGMA user_version = 11')

    // Migration 12: budget rollover plus additive budgets columns and backfill.
    for (const statement of ROLLOVER_STATEMENTS) db.run(statement)
    const budgetColumns = new Set(rowsOf(db, 'PRAGMA table_info(budgets)').map(row => row.name))
    for (const item of ROLLOVER_ALTERS) {
      if (!budgetColumns.has(item.column)) {
        db.run(`ALTER TABLE budgets ADD COLUMN ${item.column} ${item.definition}`)
      }
    }
    db.run(`UPDATE budgets SET base_amount_minor = CAST(ROUND(amount * 100) AS INTEGER) WHERE base_amount_minor IS NULL`)
    db.run('PRAGMA user_version = 12')

    const budgets = rowsOf(db, 'SELECT * FROM budgets WHERE id = 1')
    assert.equal(budgets.length, 1)
    assert.equal(budgets[0].amount, 5000.25)
    assert.equal(budgets[0].base_amount_minor, 500025)
    assert.equal(budgets[0].currency, 'PHP')
    const recheckColumns = new Set(rowsOf(db, 'PRAGMA table_info(budgets)').map(row => row.name))
    for (const item of ROLLOVER_ALTERS) assert.ok(recheckColumns.has(item.column))

    // Migration 13: financial simulator scenarios.
    for (const statement of SIMULATOR_STATEMENTS) db.run(statement)
    db.run('PRAGMA user_version = 13')

    // Legacy journal and mood data created before migration 14 must survive.
    db.run(
      `INSERT INTO journal_entries (id, title, content, entry_date, category, tags, mood, is_favorite, created_at, updated_at)
       VALUES (1, 'Legacy page', '<p>Old words</p>', '2024-12-31', 'Daily', 'old', 'happy', 1, ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO mood_logs (id, mood, note, log_date, created_at, updated_at)
       VALUES (1, 'calm', 'Quiet day', '2024-12-31', ?, ?)`,
      [NOW, NOW]
    )

    // Migration 14: journaling batch 3 (additive tables, columns, indexes and defaults).
    for (const statement of JOURNAL_BATCH3_STATEMENTS) db.run(statement)
    const journalColumns = new Set(rowsOf(db, 'PRAGMA table_info(journal_entries)').map(row => row.name))
    const moodColumns = new Set(rowsOf(db, 'PRAGMA table_info(mood_logs)').map(row => row.name))
    for (const item of JOURNAL_BATCH3_ALTERS) {
      const columns = item.table === 'journal_entries' ? journalColumns : moodColumns
      if (!columns.has(item.column)) {
        db.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        columns.add(item.column)
      }
    }
    for (const statement of JOURNAL_BATCH3_INDEX_STATEMENTS) db.run(statement)
    for (const mood of JOURNAL_DEFAULT_MOODS) {
      db.run(
        `INSERT OR IGNORE INTO mood_settings
          (mood_key, label, emoji, color, score, sentiment, is_custom, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [mood.key, mood.label, mood.emoji, mood.color, mood.score, mood.sentiment, mood.sort, NOW, NOW]
      )
    }
    for (const category of JOURNAL_DEFAULT_GRATITUDE_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO gratitude_categories (name, color, icon, is_default, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`,
        [category.name, category.color, category.icon, NOW, NOW]
      )
    }
    for (const prompt of JOURNAL_DEFAULT_PROMPTS) {
      db.run(
        `INSERT OR IGNORE INTO journal_prompts (category, prompt_text, is_default, is_favorite, is_active, created_at, updated_at)
         VALUES (?, ?, 1, 0, 1, ?, ?)`,
        [prompt.category, prompt.text, NOW, NOW]
      )
    }
    db.run('PRAGMA user_version = 14')

    // Legacy task data created before migration 15 must survive.
    db.run(
      `INSERT INTO tasks (id, title, due_date, created_at, updated_at)
       VALUES (1, 'Legacy task', '2025-01-15', ?, ?)`,
      [NOW, NOW]
    )

    // Migration 15: task foundation (additive idempotency key and unique index).
    const taskColumns = new Set(rowsOf(db, 'PRAGMA table_info(tasks)').map(row => row.name))
    for (const item of TASK_BATCH1_ALTERS) {
      if (!taskColumns.has(item.column)) {
        db.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        taskColumns.add(item.column)
      }
    }
    for (const statement of TASK_BATCH1_INDEX_STATEMENTS) db.run(statement)
    db.run('PRAGMA user_version = 15')

    const legacyTask = rowsOf(db, 'SELECT * FROM tasks WHERE id = 1')[0]
    assert.ok(legacyTask, 'legacy task was preserved')
    assert.equal(legacyTask.title, 'Legacy task')
    assert.equal(legacyTask.due_date, '2025-01-15')
    assert.equal(legacyTask.idempotency_key, null)

    // Idempotency keys are unique when present, but many NULL and empty keys are allowed.
    db.run(
      `INSERT INTO tasks (title, due_date, idempotency_key, created_at, updated_at)
       VALUES ('Keyed task', '2025-01-16', 'task-key-1', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(
        `INSERT INTO tasks (title, due_date, idempotency_key, created_at, updated_at)
         VALUES ('Keyed task again', '2025-01-16', 'task-key-1', ?, ?)`,
        [NOW, NOW]
      )
    })
    db.run(
      `INSERT INTO tasks (title, due_date, idempotency_key, created_at, updated_at)
       VALUES ('No key A', '2025-01-16', NULL, ?, ?), ('No key B', '2025-01-16', '', ?, ?)`,
      [NOW, NOW, NOW, NOW]
    )
    assert.equal(Number(scalar(db, "SELECT COUNT(*) AS total FROM tasks WHERE idempotency_key IS NULL")), 2)
    assert.equal(Number(scalar(db, "SELECT COUNT(*) AS total FROM tasks WHERE idempotency_key = ''")), 1)
    const taskIndexes = rowsOf(db, "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tasks'").map(row => row.name)
    assert.ok(taskIndexes.includes('idx_tasks_idempotency_key'), 'missing task idempotency index')

    // Migration 16: wellness batch 4 (additive tables, indexes and default categories).
    for (const statement of WELLNESS_BATCH4_STATEMENTS) db.run(statement)
    for (const statement of WELLNESS_BATCH4_INDEX_STATEMENTS) db.run(statement)
    for (const [name, color] of WELLNESS_DEFAULT_WORKOUT_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO workout_categories (name, color, is_default, created_at, updated_at)
         VALUES (?, ?, 1, ?, ?)`,
        [name, color, NOW, NOW]
      )
    }
    for (const [name, color] of WELLNESS_DEFAULT_SELF_CARE_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO self_care_categories (name, color, is_default, created_at, updated_at)
         VALUES (?, ?, 1, ?, ?)`,
        [name, color, NOW, NOW]
      )
    }
    db.run('PRAGMA user_version = 16')

    // Existing task data survived migration 16 too.
    assert.equal(rowsOf(db, 'SELECT * FROM tasks WHERE id = 1')[0].title, 'Legacy task')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM workout_categories WHERE is_default = 1')), WELLNESS_DEFAULT_WORKOUT_CATEGORIES.length)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM self_care_categories WHERE is_default = 1')), WELLNESS_DEFAULT_SELF_CARE_CATEGORIES.length)
    for (const [name] of WELLNESS_DEFAULT_WORKOUT_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO workout_categories (name, color, is_default, created_at, updated_at)
         VALUES (?, '#000000', 1, ?, ?)`,
        [name, NOW, NOW]
      )
    }
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM workout_categories WHERE is_default = 1')), WELLNESS_DEFAULT_WORKOUT_CATEGORIES.length)

    // Batch 4 constraints reject invalid meal slots, schedule types and intake statuses.
    assert.throws(() => {
      db.run(`INSERT INTO meal_plans (meal_name, meal_category, planned_date, created_at, updated_at)
              VALUES ('Bad brunch', 'brunch', '2025-01-20', ?, ?)`, [NOW, NOW])
    })
    assert.throws(() => {
      db.run(`INSERT INTO self_care_routines (name, schedule_type, created_at, updated_at)
              VALUES ('Bad routine', 'hourly', ?, ?)`, [NOW, NOW])
    })
    db.run(
      `INSERT INTO medications (id, name, frequency, start_date, created_at, updated_at)
       VALUES (1, 'Vitamin D', 'once_daily', '2025-01-01', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO medication_intakes (medication_id, medication_name, scheduled_date, scheduled_time, status, created_at, updated_at)
              VALUES (1, 'Vitamin D', '2025-01-20', '08:00', 'double', ?, ?)`, [NOW, NOW])
    })

    // One intake per medication, date and time; audits cascade when an intake is deleted.
    db.run(
      `INSERT INTO medication_intakes (id, medication_id, medication_name, scheduled_date, scheduled_time, status, created_at, updated_at)
       VALUES (1, 1, 'Vitamin D', '2025-01-20', '08:00', 'taken', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO medication_intakes (medication_id, medication_name, scheduled_date, scheduled_time, status, created_at, updated_at)
              VALUES (1, 'Vitamin D', '2025-01-20', '08:00', 'taken', ?, ?)`, [NOW, NOW])
    })
    db.run(`INSERT INTO medication_intake_audits (intake_id, changed_at, old_status, new_status) VALUES (1, ?, 'skipped', 'taken')`, [NOW])
    db.run('DELETE FROM medications WHERE id = 1')
    const preservedIntake = rowsOf(db, 'SELECT * FROM medication_intakes WHERE id = 1')[0]
    assert.equal(preservedIntake.medication_id, null)
    assert.equal(preservedIntake.medication_name, 'Vitamin D')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM medication_intake_audits WHERE intake_id = 1')), 1)
    db.run('DELETE FROM medication_intakes WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM medication_intake_audits')), 0)

    // Workout sessions cascade to exercises.
    db.run(`INSERT INTO workout_sessions (id, name, workout_date, created_at, updated_at) VALUES (1, 'Push day', '2025-01-20', ?, ?)`, [NOW, NOW])
    db.run(
      `INSERT INTO workout_exercises (workout_session_id, exercise_name, position, created_at, updated_at)
       VALUES (1, 'Bench press', 0, ?, ?), (1, 'Row', 1, ?, ?)`,
      [NOW, NOW, NOW, NOW]
    )
    db.run('DELETE FROM workout_sessions WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM workout_exercises')), 0)

    // Diaries: a planned meal can be recorded only once, manual entries stay unconstrained.
    db.run(
      `INSERT INTO food_diary_entries (meal_plan_id, source_key, food_name, meal_category, consumed_at, created_at, updated_at)
       VALUES (NULL, 'meal_plan:1:0', 'Oats', 'breakfast', '2025-01-20T08:00', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO food_diary_entries (meal_plan_id, source_key, food_name, meal_category, consumed_at, created_at, updated_at)
              VALUES (NULL, 'meal_plan:1:0', 'Oats', 'breakfast', '2025-01-20T08:00', ?, ?)`, [NOW, NOW])
    })
    db.run(
      `INSERT INTO food_diary_entries (source_key, food_name, meal_category, consumed_at, created_at, updated_at)
       VALUES (NULL, 'Manual A', 'lunch', '2025-01-20T12:00', ?, ?), ('', 'Manual B', 'dinner', '2025-01-20T19:00', ?, ?)`,
      [NOW, NOW, NOW, NOW]
    )
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM food_diary_entries')), 3)

    // Self-care completions are unique per routine item and day, and cascade with the routine.
    db.run(`INSERT INTO self_care_routines (id, name, created_at, updated_at) VALUES (1, 'Morning', ?, ?)`, [NOW, NOW])
    db.run(
      `INSERT INTO self_care_routine_items (id, routine_id, name, position, created_at, updated_at)
       VALUES (1, 1, 'Water', 0, ?, ?), (2, 1, 'Stretch', 1, ?, ?)`,
      [NOW, NOW, NOW, NOW]
    )
    db.run(
      `INSERT INTO self_care_completions (routine_id, routine_item_id, item_name, log_date, status, created_at, updated_at)
       VALUES (1, 1, 'Water', '2025-01-20', 'completed', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO self_care_completions (routine_id, routine_item_id, item_name, log_date, status, created_at, updated_at)
              VALUES (1, 1, 'Water', '2025-01-20', 'completed', ?, ?)`, [NOW, NOW])
    })
    db.run('DELETE FROM self_care_routines WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM self_care_routine_items')), 0)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM self_care_completions')), 0)

    // Legacy goals and milestones created before migration 17 must survive.
    db.run(
      `INSERT INTO personal_goals (id, title, description, category, goal_type, progress, status, image, color, created_at, updated_at)
       VALUES (1, 'Legacy goal', 'Old dream', 'Personal', 'short', 50, 'active', '', '#DCD2FF', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO goal_milestones (id, goal_id, title, is_done, sort_order, created_at, updated_at)
       VALUES (1, 1, 'Legacy milestone', 0, 0, ?, ?)`,
      [NOW, NOW]
    )

    // Migration 17: personal growth batch 5 (additive tables, columns, indexes and defaults).
    for (const statement of GROWTH_BATCH5_STATEMENTS) db.run(statement)
    const goalColumns = new Set(rowsOf(db, 'PRAGMA table_info(personal_goals)').map(row => row.name))
    const milestoneColumns = new Set(rowsOf(db, 'PRAGMA table_info(goal_milestones)').map(row => row.name))
    const taskColumnsGrowth = new Set(rowsOf(db, 'PRAGMA table_info(tasks)').map(row => row.name))
    for (const item of GROWTH_BATCH5_ALTERS) {
      const columns = item.table === 'personal_goals'
        ? goalColumns
        : item.table === 'goal_milestones'
          ? milestoneColumns
          : taskColumnsGrowth
      if (!columns.has(item.column)) {
        db.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        columns.add(item.column)
      }
    }
    for (const statement of GROWTH_BATCH5_INDEX_STATEMENTS) db.run(statement)
    for (const [name, icon, color] of GROWTH_DEFAULT_LIFE_AREAS) {
      db.run(
        `INSERT OR IGNORE INTO life_areas (name, description, icon, color, sort_order, is_default, is_archived, created_at, updated_at)
         VALUES (?, '', ?, ?, ?, 1, 0, ?, ?)`,
        [name, icon, color, GROWTH_DEFAULT_LIFE_AREAS.findIndex(item => item[0] === name), NOW, NOW]
      )
    }
    db.run(
      `INSERT OR IGNORE INTO goal_review_schedules (id, review_type, interval_days, reminder_time, is_enabled, created_at, updated_at)
       VALUES (1, 'monthly', 30, '09:00', 0, ?, ?)`,
      [NOW, NOW]
    )
    db.run('PRAGMA user_version = 17')

    const legacyGoal = rowsOf(db, 'SELECT * FROM personal_goals WHERE id = 1')[0]
    assert.ok(legacyGoal, 'legacy goal was preserved')
    assert.equal(legacyGoal.title, 'Legacy goal')
    assert.equal(legacyGoal.progress, 50)
    assert.equal(legacyGoal.priority, 'medium')
    assert.equal(legacyGoal.is_on_hold, 0)
    assert.equal(legacyGoal.life_area_id, null)
    assert.equal(legacyGoal.start_date, null)
    const legacyMilestone = rowsOf(db, 'SELECT * FROM goal_milestones WHERE id = 1')[0]
    assert.ok(legacyMilestone, 'legacy milestone was preserved')
    assert.equal(legacyMilestone.title, 'Legacy milestone')
    assert.equal(legacyMilestone.description, '')
    assert.equal(legacyMilestone.notes, '')
    assert.equal(legacyMilestone.completed_at, null)
    assert.equal(rowsOf(db, 'SELECT * FROM tasks WHERE id = 1')[0].goal_id, null)
    assert.equal(rowsOf(db, 'SELECT * FROM tasks WHERE id = 1')[0].goal_milestone_id, null)

    // Default life areas are seeded once and stay unique by name.
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM life_areas WHERE is_default = 1')), GROWTH_DEFAULT_LIFE_AREAS.length)
    for (const [name] of GROWTH_DEFAULT_LIFE_AREAS) {
      db.run(
        `INSERT OR IGNORE INTO life_areas (name, description, icon, color, sort_order, is_default, is_archived, created_at, updated_at)
         VALUES (?, '', 'sparkles', '#DCD2FF', 99, 1, 0, ?, ?)`,
        [name, NOW, NOW]
      )
    }
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM life_areas')), GROWTH_DEFAULT_LIFE_AREAS.length)
    assert.throws(() => {
      db.run(`INSERT INTO life_areas (name, created_at, updated_at) VALUES ('Health and Fitness', ?, ?)`, [NOW, NOW])
    })

    // Life area assessments keep full history and validate the 1-10 scale.
    const firstArea = rowsOf(db, "SELECT * FROM life_areas WHERE name = 'Finance and Money'")[0]
    db.run(
      `INSERT INTO life_area_assessments (id, life_area_id, rating, note, assessed_at, created_at, updated_at)
       VALUES (1, ?, 4, 'Starting point', '2025-01-01', ?, ?), (2, ?, 7, 'Better', '2025-01-15', ?, ?)`,
      [firstArea.id, NOW, NOW, firstArea.id, NOW, NOW]
    )
    assert.equal(rowsOf(db, 'SELECT * FROM life_area_assessments WHERE life_area_id = ?', [firstArea.id]).length, 2)
    assert.throws(() => {
      db.run(`INSERT INTO life_area_assessments (life_area_id, rating, assessed_at, created_at, updated_at)
              VALUES (?, 11, '2025-01-20', ?, ?)`, [firstArea.id, NOW, NOW])
    })
    assert.throws(() => {
      db.run(`INSERT INTO life_area_assessments (life_area_id, rating, assessed_at, created_at, updated_at)
              VALUES (?, 0, '2025-01-20', ?, ?)`, [firstArea.id, NOW, NOW])
    })

    // One roadmap per goal; invalid statuses are rejected and goal deletion cascades.
    db.run(
      `INSERT INTO goal_roadmaps (id, goal_id, title, priority, life_area_id, status, created_at, updated_at)
       VALUES (1, 1, 'Legacy goal roadmap', 'high', ?, 'not_started', ?, ?)`,
      [firstArea.id, NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO goal_roadmaps (goal_id, title, created_at, updated_at)
              VALUES (1, 'Duplicate', ?, ?)`, [NOW, NOW])
    })
    assert.throws(() => {
      db.run(`INSERT INTO goal_roadmaps (goal_id, title, status, created_at, updated_at)
              VALUES (2, 'Bad', 'paused', ?, ?)`, [NOW, NOW])
    })

    // Vision boards cascade items, and items keep working with missing linked goals.
    db.run(`INSERT INTO vision_boards (id, title, theme, is_featured, created_at, updated_at) VALUES (1, 'My future', 'mint', 1, ?, ?)`, [NOW, NOW])
    db.run(
      `INSERT INTO vision_board_items (id, board_id, item_type, title, content, goal_id, image_path, created_at, updated_at)
       VALUES (1, 1, 'quote', 'Dream big', 'Dream big', NULL, '', ?, ?),
              (2, 1, 'goal', 'Legacy goal', '', 1, '', ?, ?),
              (3, 1, 'image', 'Photo', '', NULL, 'data:image/png;base64,AAAA', ?, ?)`,
      [NOW, NOW, NOW, NOW, NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO vision_board_items (board_id, item_type, created_at, updated_at)
              VALUES (1, 'video', ?, ?)`, [NOW, NOW])
    })
    assert.throws(() => {
      db.run(`INSERT INTO vision_boards (title, theme, created_at, updated_at) VALUES ('Bad theme', 'neon', ?, ?)`, [NOW, NOW])
    })
    db.run('DELETE FROM personal_goals WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM goal_roadmaps WHERE goal_id = 1')), 0)
    const preservedItem = rowsOf(db, 'SELECT * FROM vision_board_items WHERE id = 2')[0]
    assert.equal(preservedItem.goal_id, null, 'vision item keeps existing after its goal is deleted')
    db.run('DELETE FROM vision_boards WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM vision_board_items')), 0)

    // Action steps link to tasks; deleting a goal keeps the task without the link.
    db.run(`INSERT INTO personal_goals (id, title, created_at, updated_at) VALUES (2, 'Savings goal', ?, ?)`, [NOW, NOW])
    db.run(
      `INSERT INTO goal_milestones (id, goal_id, title, sort_order, created_at, updated_at)
       VALUES (2, 2, 'Save first 25k', 0, ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO tasks (id, title, due_date, goal_id, goal_milestone_id, created_at, updated_at)
       VALUES (900, 'Set monthly target', '2025-02-01', 2, 2, ?, ?)`,
      [NOW, NOW]
    )
    db.run('DELETE FROM personal_goals WHERE id = 2')
    const keptTask = rowsOf(db, 'SELECT * FROM tasks WHERE id = 900')[0]
    assert.ok(keptTask, 'linked task was preserved')
    assert.equal(keptTask.goal_id, null)
    assert.equal(keptTask.goal_milestone_id, null)

    // Reviews keep responses and immutable per-type snapshots; deleting cascades.
    db.run(
      `INSERT INTO goal_reviews (id, review_type, title, period_start, period_end, review_date, status, created_at, updated_at)
       VALUES (1, 'monthly', 'January review', '2025-01-01', '2025-01-31', '2025-01-31', 'draft', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO goal_reviews (review_type, title, period_start, period_end, review_date, status, created_at, updated_at)
              VALUES ('daily', 'Bad', '2025-01-01', '2025-01-01', '2025-01-01', 'draft', ?, ?)`, [NOW, NOW])
    })
    db.run(
      `INSERT INTO goal_review_responses (review_id, question_key, question_text, response_text, position, created_at, updated_at)
       VALUES (1, 'progress', 'What progress?', 'Some', 0, ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO goal_review_responses (review_id, question_key, question_text, position, created_at, updated_at)
              VALUES (1, 'progress', 'Again', 1, ?, ?)`, [NOW, NOW])
    })
    db.run(
      `INSERT INTO goal_review_snapshots (review_id, snapshot_type, data, created_at)
       VALUES (1, 'stats', '{}', ?), (1, 'goals', '[]', ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(`INSERT INTO goal_review_snapshots (review_id, snapshot_type, data, created_at)
              VALUES (1, 'goals', '[]', ?)`, [NOW])
    })
    assert.throws(() => {
      db.run(`INSERT INTO goal_review_snapshots (review_id, snapshot_type, data, created_at)
              VALUES (1, 'predictions', '{}', ?)`, [NOW])
    })
    const scheduleRow = rowsOf(db, 'SELECT * FROM goal_review_schedules WHERE id = 1')[0]
    assert.ok(scheduleRow, 'default review schedule exists')
    assert.equal(scheduleRow.review_type, 'monthly')
    assert.equal(scheduleRow.is_enabled, 0)
    assert.throws(() => {
      db.run(`INSERT INTO goal_review_schedules (review_type, interval_days, reminder_time, created_at, updated_at)
              VALUES ('monthly', 0, '09:00', ?, ?)`, [NOW, NOW])
    })
    db.run('DELETE FROM goal_reviews WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM goal_review_responses')), 0)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM goal_review_snapshots')), 0)

    // Deleting a custom life area cascades assessments and clears references.
    db.run(`INSERT INTO life_areas (id, name, created_at, updated_at) VALUES (99, 'Custom Area', ?, ?)`, [NOW, NOW])
    db.run(
      `INSERT INTO life_area_assessments (life_area_id, rating, assessed_at, created_at, updated_at)
       VALUES (99, 8, '2025-01-10', ?, ?)`,
      [NOW, NOW]
    )
    db.run(`INSERT INTO personal_goals (id, title, life_area_id, created_at, updated_at) VALUES (3, 'Area goal', 99, ?, ?)`, [NOW, NOW])
    db.run('DELETE FROM life_areas WHERE id = 99')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM life_area_assessments WHERE life_area_id = 99')), 0)
    assert.equal(rowsOf(db, 'SELECT * FROM personal_goals WHERE id = 3')[0].life_area_id, null)

    const legacyEntry = rowsOf(db, 'SELECT * FROM journal_entries WHERE id = 1')[0]
    assert.ok(legacyEntry, 'legacy journal entry was preserved')
    assert.equal(legacyEntry.title, 'Legacy page')
    assert.equal(legacyEntry.content, '<p>Old words</p>')
    assert.equal(legacyEntry.mood, 'happy')
    assert.equal(legacyEntry.entry_type, 'text')
    assert.equal(legacyEntry.mood_intensity, null)
    assert.equal(legacyEntry.location, '')
    const legacyMood = rowsOf(db, 'SELECT * FROM mood_logs WHERE id = 1')[0]
    assert.ok(legacyMood, 'legacy mood log was preserved')
    assert.equal(legacyMood.mood, 'calm')
    assert.equal(legacyMood.intensity, null)

    // Defaults are seeded once and re-running them does not duplicate rows.
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM mood_settings')), JOURNAL_DEFAULT_MOODS.length)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM gratitude_categories')), JOURNAL_DEFAULT_GRATITUDE_CATEGORIES.length)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM journal_prompts')), JOURNAL_DEFAULT_PROMPTS.length)
    const moodKeys = rowsOf(db, 'SELECT mood_key FROM mood_settings ORDER BY sort_order').map(row => row.mood_key)
    for (const key of ['happy', 'calm', 'neutral', 'sad', 'stressed', 'angry', 'anxious', 'very_happy', 'tired']) {
      assert.ok(moodKeys.includes(key), `missing default mood ${key}`)
    }
    for (const mood of JOURNAL_DEFAULT_MOODS) {
      db.run(
        `INSERT OR IGNORE INTO mood_settings
          (mood_key, label, emoji, color, score, sentiment, is_custom, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [mood.key, mood.label, mood.emoji, mood.color, mood.score, mood.sentiment, mood.sort, NOW, NOW]
      )
    }
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM mood_settings')), JOURNAL_DEFAULT_MOODS.length)

    // Batch 3 constraints reject invalid records and cascade attachment deletes.
    assert.throws(() => {
      db.run(`INSERT INTO mood_settings (mood_key, label, emoji, color, score, sentiment, is_custom, sort_order, created_at, updated_at)
              VALUES ('bad', 'Bad', 'x', '#ffffff', 0, 'ecstatic', 0, 99, ?, ?)`, [NOW, NOW])
    })
    assert.throws(() => {
      db.run(`INSERT INTO journal_attachments (journal_entry_id, attachment_type, file_path, created_at, updated_at)
              VALUES (1, 'video', 'file://x', ?, ?)`, [NOW, NOW])
    })
    assert.throws(() => {
      db.run(`INSERT INTO guided_journal_sessions (title, category, session_date, status, created_at, updated_at)
              VALUES ('Bad', 'Mindfulness', '2025-01-01', 'archived', ?, ?)`, [NOW, NOW])
    })
    db.run(
      `INSERT INTO journal_attachments (journal_entry_id, attachment_type, file_path, mime_type, file_size, created_at, updated_at)
       VALUES (1, 'audio', 'journal-media/audio/test.webm', 'audio/webm', 1200, ?, ?)`,
      [NOW, NOW]
    )
    db.run('DELETE FROM journal_entries WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM journal_attachments')), 0)

    // Legacy progress and achievements created before migration 18 must survive.
    db.run(
      `INSERT INTO user_progress
        (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written, created_at, updated_at)
       VALUES (1, 120, '2025-01-30', 7, 5, 3, ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO achievements (id, code, title, description, icon, xp_reward, unlocked_at, created_at)
       VALUES (1, 'first_task', 'First Task', 'Complete a task', 'award', 20, ?, ?)`,
      [NOW, NOW]
    )

    // Migration 18: gamification batch 6 (additive tables, columns, reward seed
    // and a one-time ledger baseline for pre-existing XP).
    for (const statement of GAMIFICATION_BATCH6_STATEMENTS) db.run(statement)
    const progressColumns = new Set(rowsOf(db, 'PRAGMA table_info(user_progress)').map(row => row.name))
    for (const item of GAMIFICATION_BATCH6_ALTERS) {
      if (!progressColumns.has(item.column)) {
        db.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        progressColumns.add(item.column)
      }
    }
    for (const statement of GAMIFICATION_BATCH6_INDEX_STATEMENTS) db.run(statement)
    for (const entry of REWARD_CATALOG) {
      db.run(
        `INSERT OR IGNORE INTO reward_items
          (code, name, description, category, item_type, effect_type, effect_value, price, icon, tone, sort_order, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.code,
          entry.name,
          entry.description || '',
          entry.category,
          entry.item_type || 'permanent',
          entry.effect_type,
          typeof entry.effect_value === 'string' ? entry.effect_value : JSON.stringify(entry.effect_value || {}),
          Number(entry.price) || 0,
          entry.icon || 'gift',
          entry.tone || 'butter',
          Number(entry.sort_order) || 0,
          entry.is_active === 0 ? 0 : 1,
          NOW,
          NOW
        ]
      )
    }
    db.run(
      `INSERT OR IGNORE INTO user_progress
        (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written, created_at, updated_at)
       VALUES (1, 0, NULL, 0, 0, 0, ?, ?)`,
      [NOW, NOW]
    )
    const legacyProgressRow = rowsOf(db, 'SELECT * FROM user_progress WHERE id = 1')[0] || { xp: 0 }
    const legacyXp = Math.max(0, Math.round(Number(legacyProgressRow.xp) || 0))
    const legacyLevel = levelFromXp(legacyXp)
    db.run('UPDATE user_progress SET level = ?, updated_at = ? WHERE id = 1', [legacyLevel, NOW])
    if (Number(scalar(db, 'SELECT COUNT(*) AS total FROM xp_transactions')) === 0 && legacyXp > 0) {
      db.run(
        `INSERT OR IGNORE INTO xp_transactions (kind, amount, reference_key, description, source_type, source_id, created_at)
         VALUES ('user', ?, ?, 'Existing progress migrated to the XP ledger', 'migration', ?, ?)`,
        [legacyXp, `xp:migration:v18:${legacyXp}`, 'v18', NOW]
      )
    }
    if (Number(scalar(db, "SELECT COUNT(*) AS total FROM level_history WHERE kind = 'user'")) === 0) {
      db.run(
        `INSERT INTO level_history (kind, level, xp, created_at) VALUES ('user', ?, ?, ?)`,
        [legacyLevel, legacyXp, NOW]
      )
    }
    db.run('PRAGMA user_version = 18')

    const migratedProgress = rowsOf(db, 'SELECT * FROM user_progress WHERE id = 1')[0]
    assert.equal(migratedProgress.xp, 120)
    assert.equal(migratedProgress.tasks_completed, 7)
    assert.equal(migratedProgress.habits_completed, 5)
    assert.equal(migratedProgress.journals_written, 3)
    assert.equal(migratedProgress.daily_bonus_date, '2025-01-30')
    assert.equal(migratedProgress.points_balance, 0)
    assert.equal(migratedProgress.lifetime_points_earned, 0)
    assert.equal(migratedProgress.lifetime_points_spent, 0)
    assert.equal(migratedProgress.level, levelFromXp(120))
    const legacyAchievement = rowsOf(db, 'SELECT * FROM achievements WHERE id = 1')[0]
    assert.ok(legacyAchievement, 'legacy achievement was preserved')
    assert.equal(legacyAchievement.code, 'first_task')
    assert.equal(legacyAchievement.unlocked_at, NOW)
    assert.equal(legacyAchievement.xp_reward, 20)

    // Existing XP is represented once in the authoritative ledger and level history.
    const baselineLedger = rowsOf(db, 'SELECT * FROM xp_transactions ORDER BY id')
    assert.equal(baselineLedger.length, 1)
    assert.equal(baselineLedger[0].kind, 'user')
    assert.equal(baselineLedger[0].amount, 120)
    assert.equal(baselineLedger[0].reference_key, 'xp:migration:v18:120')
    assert.equal(baselineLedger[0].source_type, 'migration')
    const baselineLevels = rowsOf(db, 'SELECT * FROM level_history ORDER BY id')
    assert.equal(baselineLevels.length, 1)
    assert.equal(baselineLevels[0].kind, 'user')
    assert.equal(baselineLevels[0].level, levelFromXp(120))
    assert.equal(baselineLevels[0].xp, 120)
    assert.equal(rowsOf(db, "SELECT * FROM xp_transactions WHERE kind = 'companion'").length, 0)

    // Reward catalog is seeded once and stays stable if migrations/seed code rerun.
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM reward_items')), REWARD_CATALOG.length)
    for (const entry of REWARD_CATALOG) {
      assert.equal(Number(scalar(db, `SELECT COUNT(*) AS total FROM reward_items WHERE code = '${entry.code}'`)), 1, entry.code)
    }
    db.run(
      `UPDATE reward_items SET price = 99 WHERE code = 'streak_shield'`
    )
    for (const entry of REWARD_CATALOG) {
      db.run(
        `INSERT OR IGNORE INTO reward_items
          (code, name, description, category, item_type, effect_type, effect_value, price, icon, tone, sort_order, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.code,
          entry.name,
          entry.description || '',
          entry.category,
          entry.item_type || 'permanent',
          entry.effect_type,
          typeof entry.effect_value === 'string' ? entry.effect_value : JSON.stringify(entry.effect_value || {}),
          Number(entry.price) || 0,
          entry.icon || 'gift',
          entry.tone || 'butter',
          Number(entry.sort_order) || 0,
          entry.is_active === 0 ? 0 : 1,
          NOW,
          NOW
        ]
      )
    }
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM reward_items')), REWARD_CATALOG.length)
    assert.equal(Number(scalar(db, "SELECT price FROM reward_items WHERE code = 'streak_shield'")), 99)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM xp_transactions')), 1)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM level_history')), 1)

    // Fresh install path: no progress row yet, xp 0 seeds a row without a ledger entry.
    const freshDb = new SQL.Database()
    try {
      for (const statement of [...SCHEMA_STATEMENTS]) freshDb.run(statement)
      freshDb.run("DELETE FROM user_progress WHERE id = 1")
      for (const statement of GAMIFICATION_BATCH6_STATEMENTS) freshDb.run(statement)
      const freshColumns = new Set(rowsOf(freshDb, 'PRAGMA table_info(user_progress)').map(row => row.name))
      for (const item of GAMIFICATION_BATCH6_ALTERS) {
        if (!freshColumns.has(item.column)) {
          freshDb.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
          freshColumns.add(item.column)
        }
      }
      freshDb.run(
        `INSERT OR IGNORE INTO user_progress
          (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written, created_at, updated_at)
         VALUES (1, 0, NULL, 0, 0, 0, ?, ?)`,
        [NOW, NOW]
      )
      assert.equal(rowsOf(freshDb, 'SELECT * FROM user_progress WHERE id = 1')[0].level, 1)
      assert.equal(Number(scalar(freshDb, 'SELECT COUNT(*) AS total FROM xp_transactions')), 0)
    } finally {
      freshDb.close()
    }

    // Batch 6 constraints: unique ledger keys, valid kinds/statuses and non-negative prices.
    assert.throws(() => {
      db.run(
        `INSERT INTO xp_transactions (kind, amount, reference_key, created_at)
         VALUES ('user', 5, 'xp:migration:v18:120', ?)`,
        [NOW]
      )
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO xp_transactions (kind, amount, reference_key, created_at)
         VALUES ('guild', 5, 'xp:bad-kind', ?)`,
        [NOW]
      )
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO xp_transactions (kind, amount, reference_key, created_at)
         VALUES ('user', 0, 'xp:zero', ?)`,
        [NOW]
      )
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO point_transactions (kind, amount, reference_key, created_at)
         VALUES ('spend', 5, 'pt:spend-ok', ?), ('gift', 5, 'pt:bad-kind', ?)`,
        [NOW, NOW]
      )
    })
    db.run(
      `INSERT INTO point_transactions (kind, amount, reference_key, created_at)
       VALUES ('earn', 5, 'pt:earn-ok', ?)`,
      [NOW]
    )
    assert.throws(() => {
      db.run(
        `INSERT INTO point_transactions (kind, amount, reference_key, created_at)
         VALUES ('earn', 5, 'pt:earn-ok', ?)`,
        [NOW]
      )
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO daily_challenges (challenge_date, template_id, title, difficulty, created_at, updated_at)
         VALUES ('2025-01-31', 'bad_difficulty', 'Bad', 'legendary', ?, ?)`,
        [NOW, NOW]
      )
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO reward_items (code, name, category, effect_type, price, created_at, updated_at)
         VALUES ('negative_price', 'Bad', 'consumable', 'streak_shield', -1, ?, ?)`,
        [NOW, NOW]
      )
    })
    // One protection row per streak and date.
    db.run(
      `INSERT INTO streak_protection_usage (streak_type, streak_key, protected_date, shields_spent, created_at)
       VALUES ('habit', '1', '2025-01-29', 1, ?)`,
      [NOW]
    )
    assert.throws(() => {
      db.run(
        `INSERT INTO streak_protection_usage (streak_type, streak_key, protected_date, shields_spent, created_at)
         VALUES ('habit', '1', '2025-01-29', 1, ?)`,
        [NOW]
      )
    })
    // Quest deletion cascades to requirements.
    db.run(
      `INSERT INTO weekly_quests (id, week_start, week_end, template_id, title, created_at, updated_at)
       VALUES (1, '2025-01-27', '2025-02-02', 'test_quest', 'Test', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO weekly_quest_requirements
        (quest_id, requirement_key, label, activity_types, target, mode, progress, is_met, sort_order)
       VALUES (1, 'tasks', 'Do tasks', '[]', 1, 'count', 0, 0, 0)`
    )
    db.run('DELETE FROM weekly_quests WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM weekly_quest_requirements WHERE quest_id = 1')), 0)

    // Legacy calendar data created before migration 19 must survive.
    db.run(
      `INSERT INTO events
        (id, title, description, start_at, end_at, all_day, category, color, recurrence, reminder_minutes, location, created_at, updated_at)
       VALUES (1, 'Legacy event', '', '2025-02-01T09:00', '2025-02-01T10:00', 0, 'Personal', '#C9E1FA', 'none', 15, 'Home', ?, ?)`,
      [NOW, NOW]
    )

    // Migration 19: calendar batch 7 (additive events columns, external
    // calendars, location reminders and scheduling conflicts).
    for (const statement of CALENDAR_BATCH7_STATEMENTS) db.run(statement)
    const eventColumns = new Set(rowsOf(db, 'PRAGMA table_info(events)').map(row => row.name))
    for (const item of CALENDAR_BATCH7_ALTERS) {
      if (!eventColumns.has(item.column)) {
        db.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        eventColumns.add(item.column)
      }
    }
    for (const statement of CALENDAR_BATCH7_INDEX_STATEMENTS) db.run(statement)
    db.run('PRAGMA user_version = 19')

    // Migration 20: experience batch 8 (dashboard layouts, quick captures,
    // command/export/backup metadata, schedules and restore log).
    for (const statement of EXPERIENCE_BATCH8_STATEMENTS) db.run(statement)
    for (const statement of EXPERIENCE_BATCH8_INDEX_STATEMENTS) db.run(statement)
    db.run(
      `INSERT INTO backup_schedule (id, frequency, enabled, retention_count, last_status, last_error, updated_at)
       VALUES (1, 'manual', 0, 5, '', '', ?)`,
      [NOW]
    )
    db.run('PRAGMA user_version = 20')

    // Migration 21: task foundation completion (additive tags column, task
    // query indexes, and default task categories). Existing tasks default to ''.
    const completionColumns = new Set(rowsOf(db, 'PRAGMA table_info(tasks)').map(row => row.name))
    assert.ok(!completionColumns.has('tags'), 'tags column is added only by migration 21')
    for (const item of TASK_FOUNDATION_BATCH1_ALTERS) {
      if (!completionColumns.has(item.column)) {
        db.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        completionColumns.add(item.column)
      }
    }
    for (const statement of TASK_FOUNDATION_BATCH1_INDEX_STATEMENTS) db.run(statement)
    for (const category of DEFAULT_TASK_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO categories (type, name, color, icon, is_default, created_at, updated_at)
         VALUES ('task', ?, ?, ?, 1, ?, ?)`,
        [category.name, category.color, category.icon, NOW, NOW]
      )
    }
    db.run('PRAGMA user_version = 21')

    const migratedTask = rowsOf(db, 'SELECT * FROM tasks WHERE id = 1')[0]
    assert.equal(migratedTask.tags, '', 'legacy tasks receive the empty tags default')
    const completionTaskIndexes = rowsOf(db, "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tasks'").map(row => row.name)
    for (const indexName of ['idx_tasks_category', 'idx_tasks_completed_at', 'idx_tasks_status_due', 'idx_tasks_reminder_at']) {
      assert.ok(completionTaskIndexes.includes(indexName), `missing task index ${indexName}`)
    }
    const taskCategories = rowsOf(db, "SELECT name, color, icon, is_default FROM categories WHERE type = 'task' ORDER BY id")
    assert.deepEqual(
      taskCategories.map(row => row.name),
      DEFAULT_TASK_CATEGORIES.map(category => category.name)
    )
    for (const row of taskCategories) {
      assert.equal(Number(row.is_default), 1)
      const expected = DEFAULT_TASK_CATEGORIES.find(category => category.name === row.name)
      assert.equal(row.color, expected.color)
      assert.equal(row.icon, expected.icon)
    }

    const migratedEvent = rowsOf(db, 'SELECT * FROM events WHERE id = 1')[0]
    assert.ok(migratedEvent, 'legacy event was preserved')
    assert.equal(migratedEvent.title, 'Legacy event')
    assert.equal(migratedEvent.source, 'local')
    assert.equal(migratedEvent.sync_status, 'local')
    assert.equal(migratedEvent.is_read_only, 0)
    assert.equal(migratedEvent.external_calendar_id, null)
    assert.equal(migratedEvent.external_event_id, null)
    assert.equal(migratedEvent.external_uid, '')
    assert.equal(migratedEvent.timezone, '')

    // Batch 7 constraints: duplicate external ids are rejected, invalid
    // severities/radii are rejected, and trigger logs cascade on deletion.
    db.run(
      `INSERT INTO external_calendar_accounts (id, provider, email, created_at, updated_at)
       VALUES (1, 'google', 'user@example.com', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO external_calendars (id, account_id, provider_calendar_id, name, created_at, updated_at)
       VALUES (1, 1, 'primary', 'Primary', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO events
        (id, title, start_at, end_at, external_calendar_id, external_event_id, created_at, updated_at)
       VALUES (2, 'External one', '2025-02-02T09:00', '2025-02-02T10:00', 1, 'evt-1', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(
        `INSERT INTO events
          (id, title, start_at, end_at, external_calendar_id, external_event_id, created_at, updated_at)
         VALUES (3, 'Duplicate external', '2025-02-02T11:00', '2025-02-02T12:00', 1, 'evt-1', ?, ?)`,
        [NOW, NOW]
      )
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO saved_locations (name, latitude, longitude, radius_m, created_at, updated_at)
         VALUES ('Too tiny', 14.6, 120.98, 5, ?, ?)`,
        [NOW, NOW]
      )
    })
    db.run(
      `INSERT INTO saved_locations (id, name, kind, latitude, longitude, radius_m, created_at, updated_at)
       VALUES (1, 'Home', 'home', 14.6, 120.98, 150, ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO location_reminders (id, title, location_id, location_name, latitude, longitude, radius_m, trigger_type, created_at, updated_at)
       VALUES (1, 'Buy milk', 1, 'Home', 14.6, 120.98, 150, 'arrive', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO location_trigger_log (reminder_id, event_type, occurred_at, created_at)
       VALUES (1, 'enter', ?, ?)`,
      [NOW, NOW]
    )
    db.run('DELETE FROM location_reminders WHERE id = 1')
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM location_trigger_log WHERE reminder_id = 1')), 0)
    assert.equal(Number(scalar(db, 'SELECT COUNT(*) AS total FROM saved_locations WHERE id = 1')), 1)
    assert.throws(() => {
      db.run(
        `INSERT INTO schedule_conflicts
          (fingerprint, primary_item_type, primary_item_id, secondary_item_type, secondary_item_id, start_at, end_at, severity, reason, created_at, updated_at)
         VALUES ('fp-bad', 'event', '1', 'event', '2', '2025-02-01T09:00', '2025-02-01T10:00', 'critical', 'direct_overlap', ?, ?)`,
        [NOW, NOW]
      )
    })

    // Migration 22: Dawn AI batch 9 (AI preferences, provider metadata,
    // insights, actions, plans, reviews, exclusions, usage, jobs and habits.goal_id).
    const habitColumns = new Set(rowsOf(db, 'PRAGMA table_info(habits)').map(row => row.name))
    assert.ok(!habitColumns.has('goal_id'), 'habits.goal_id is added only by migration 22')
    for (const item of AI_BATCH9_ALTERS) {
      if (item.table === 'habits' && !habitColumns.has(item.column)) {
        db.run(`ALTER TABLE habits ADD COLUMN ${item.column} ${item.definition}`)
        habitColumns.add(item.column)
      }
    }
    for (const statement of AI_BATCH9_STATEMENTS) db.run(statement)
    for (const statement of AI_BATCH9_INDEX_STATEMENTS) db.run(statement)
    db.run('INSERT OR IGNORE INTO ai_preferences (id, updated_at) VALUES (1, ?)', [NOW])
    db.run(
      `INSERT INTO ai_providers
        (name, provider_type, endpoint, model, capabilities, enabled, is_default, priority, timeout_ms, max_retries, test_status, created_at, updated_at)
       SELECT 'Dawn AI Gateway', 'gateway', '', 'default', '{"structured":true,"vision":false}', 0, 1, 0, 20000, 1, 'untested', ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM ai_providers)`,
      [NOW, NOW]
    )
    db.run('PRAGMA user_version = 22')

    const migratedHabitColumns = rowsOf(db, 'PRAGMA table_info(habits)').map(row => row.name)
    assert.ok(migratedHabitColumns.includes('goal_id'), 'habits.goal_id should exist after migration 22')
    for (const table of AI_BATCH9_TABLE_NAMES) {
      assert.ok(TABLE_NAMES.includes(table), `${table} should be in backup TABLE_NAMES`)
    }
    const aiPrefs = rowsOf(db, 'SELECT * FROM ai_preferences WHERE id = 1')[0]
    assert.ok(aiPrefs, 'default ai_preferences row should be seeded')
    assert.equal(aiPrefs.ai_enabled, 1)
    assert.equal(aiPrefs.journal_analysis_enabled, 0, 'journal analysis is off by default')
    assert.equal(aiPrefs.journal_emotion_analysis_enabled, 0, 'emotion/theme consent is off by default')
    assert.equal(aiPrefs.share_journal, 0, 'journal sharing is off by default')
    const aiProviders = rowsOf(db, 'SELECT * FROM ai_providers ORDER BY id')
    assert.equal(aiProviders.length, 1, 'one default gateway metadata row should be seeded')
    assert.equal(aiProviders[0].enabled, 0, 'seeded gateway row is disabled')
    assert.equal(aiProviders[0].is_default, 1)
    const aiProviderColumns = rowsOf(db, 'PRAGMA table_info(ai_providers)').map(row => row.name)
    for (const secretLike of ['api_key', 'apikey', 'token', 'secret', 'password']) {
      assert.ok(!aiProviderColumns.includes(secretLike), `ai_providers must not store ${secretLike}`)
    }
    assert.throws(() => {
      db.run(
        `INSERT INTO ai_actions (action_type, idempotency_key, created_at, updated_at) VALUES ('create_task', 'dup-key', ?, ?)`,
        [NOW, NOW]
      )
      db.run(
        `INSERT INTO ai_actions (action_type, idempotency_key, created_at, updated_at) VALUES ('create_task', 'dup-key', ?, ?)`,
        [NOW, NOW]
      )
    })
    assert.equal(rowsOf(db, "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'ai_actions'").length > 0, true)

    // Migration 23: AI shopping, grocery price comparison and budget intelligence.
    for (const statement of SHOPPING_BATCH10_STATEMENTS) db.run(statement)
    for (const statement of SHOPPING_BATCH10_INDEX_STATEMENTS) db.run(statement)
    for (const item of ESTABLISHMENT_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO grocery_establishment_categories (key, label, color, sort_order) VALUES (?, ?, ?, ?)`,
        [item.key, item.label, item.color, item.sort_order]
      )
    }
    for (const category of DEFAULT_SHOPPING_CATEGORIES) {
      db.run(
        `INSERT OR IGNORE INTO shopping_categories
          (slug, name, parent_slug, icon, color, sort_order, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [category.slug, category.name, category.parent_slug, category.icon, category.color, category.sort_order, NOW, NOW]
      )
    }
    db.run('PRAGMA user_version = 23')

    // Migration 24 (mirrors src/database/migrations/index.js).
    for (const statement of SHOPPING_BATCH11_STATEMENTS) db.run(statement)
    for (const item of SHOPPING_BATCH11_ALTERS) {
      const info = rowsOf(db, `PRAGMA table_info("${item.table}")`)
      if (!info.some(row => row.name === item.column)) {
        db.run(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
      }
    }
    for (const statement of SHOPPING_BATCH11_INDEX_STATEMENTS) db.run(statement)
    for (const retailer of RETAILER_SEED_ROWS) {
      db.run(
        `INSERT OR IGNORE INTO grocery_retailers
          (name, slug, integration_status, source_provider, source_providers, is_active, supported_price_types,
           api_available, auth_status, branch_coverage, pricing_scope, verification_status, color, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          retailer.name, retailer.slug, retailer.integrationStatus, retailer.sourceProviders[0] || '',
          JSON.stringify(retailer.sourceProviders || []), retailer.supported_price_types, retailer.api_available,
          retailer.auth_status, retailer.branch_coverage, retailer.pricingScope, retailer.verification_status,
          retailer.color, retailer.notes || '', NOW, NOW
        ]
      )
    }
    for (const provider of DEFAULT_PROVIDER_INTEGRATIONS) {
      db.run(
        `INSERT OR IGNORE INTO provider_integrations
          (provider_name, provider_type, integration_status, credential_location, monthly_quota, daily_quota,
           requests_used_month, requests_used_day, usage_month, usage_day, last_successful_sync, last_error, enabled, config_json, created_at, updated_at)
         VALUES (?, ?, ?, 'server_env', ?, ?, 0, 0, '', '', NULL, '', ?, ?, ?, ?)`,
        [
          provider.provider_name, provider.provider_type, provider.integration_status,
          provider.monthly_quota, provider.daily_quota, provider.enabled, provider.config_json, NOW, NOW
        ]
      )
    }
    db.run('PRAGMA user_version = 24')

    // Migration 25 (mirrors src/database/migrations/index.js).
    db.run('DROP TABLE IF EXISTS sleep_logs_v25')
    db.run(SLEEP_LOGS_V25_TABLE)
    swapRebuiltTable(db, SLEEP_LOGS_V25_REBUILD)
    db.run('PRAGMA user_version = 25')
    db.run(
      `INSERT INTO sleep_logs (log_date, bedtime, wake_time, duration_minutes, quality, note, created_at, updated_at)
       VALUES ('2025-01-20', '22:30', '06:30', 480, 4, '', ?, ?), ('2025-01-20', '13:00', '14:00', 60, 3, 'Nap', ?, ?)`,
      [NOW, NOW, NOW, NOW]
    )
    assert.equal(Number(scalar(db, "SELECT COUNT(*) AS total FROM sleep_logs WHERE log_date = '2025-01-20'")), 2)

    for (const table of SHOPPING_BATCH10_TABLE_NAMES) {
      assert.ok(TABLE_NAMES.includes(table), `${table} should be in backup TABLE_NAMES`)
    }
    const establishmentRows = rowsOf(db, 'SELECT key, label FROM grocery_establishment_categories ORDER BY sort_order')
    assert.deepEqual(establishmentRows.map(row => row.key), ['puregold', 'robinsons_supermarket', 'sm_supermarket', 'other_grocery'])
    assert.equal(establishmentRows.length, 4)
    assert.equal(establishmentRows[0].label, 'Puregold')
    assert.equal(establishmentRows[1].label, 'Robinsons Supermarket')
    assert.equal(establishmentRows[2].label, 'SM Supermarket')
    assert.equal(establishmentRows[3].label, 'Other Grocery Stores')
    assert.throws(() => {
      db.run(`INSERT INTO grocery_establishment_categories (key, label) VALUES ('unknown_format', 'Unknown')`)
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO grocery_establishment_categories (key, label) VALUES ('other_grocery', 'Duplicate')`
      )
    })
    const shoppingTopCategories = rowsOf(db, "SELECT slug FROM shopping_categories WHERE parent_slug = '' ORDER BY sort_order")
    assert.equal(shoppingTopCategories.length, 8)
    assert.ok(shoppingTopCategories.some(row => row.slug === 'food_groceries'))
    assert.ok(rowsOf(db, 'SELECT slug FROM shopping_categories').some(row => row.slug === 'rice_grains'))
    // Money / budget fields must be integer-safe and observations must reject negative prices.
    const branches = rowsOf(db, 'PRAGMA table_info(grocery_store_branches)').map(row => row.name)
    assert.ok(branches.includes('price_sync_status'))
    assert.ok(!branches.includes('api_key'))
    db.run(
      `INSERT INTO products (id, name, brand, category_slug, created_at, updated_at) VALUES (1, 'Rice', 'Test', 'rice_grains', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO product_variants (id, product_id, name, package_quantity, unit, created_at, updated_at) VALUES (1, 1, 'Rice 5kg', 5, 'kg', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO grocery_stores (id, brand_key, name, created_at, updated_at) VALUES (1, 'puregold', 'Puregold', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO grocery_store_branches (id, store_id, category_key, name, latitude, longitude, source, external_id, created_at, updated_at)
       VALUES (1, 1, 'puregold', 'Puregold Test Branch', 14.6, 121.0, 'openstreetmap', 'osm:node/1', ?, ?)`,
      [NOW, NOW]
    )
    db.run(
      `INSERT INTO price_observations
        (product_id, variant_id, branch_id, establishment_category_key, price_minor, currency, unit, quantity, observation_timestamp, retrieved_at, verification_status, source_key, created_at)
       VALUES (1, 1, 1, 'puregold', 25000, 'PHP', 'kg', 5, ?, ?, 'unverified', 'manual', ?)`,
      [NOW, NOW, NOW]
    )
    assert.throws(() => {
      db.run(
        `INSERT INTO price_observations
          (product_id, variant_id, establishment_category_key, price_minor, currency, unit, quantity, observation_timestamp, retrieved_at, verification_status, source_key, created_at)
         VALUES (1, 1, 'puregold', -1, 'PHP', 'kg', 5, ?, ?, 'unverified', 'manual', ?)`,
        [NOW, NOW, NOW]
      )
    })
    assert.throws(() => {
      db.run(
        `INSERT INTO price_observations
          (product_id, variant_id, establishment_category_key, price_minor, currency, unit, quantity, observation_timestamp, retrieved_at, verification_status, source_key, created_at)
         VALUES (1, 1, 'puregold', 100, 'PHP', 'kg', 5, ?, ?, 'made_up_verified', 'manual', ?)`,
        [NOW, NOW, NOW]
      )
    })
    db.run(
      `INSERT INTO price_notifications (alert_id, tracked_product_id, variant_id, observation_id, title, body, status, created_at)
       VALUES (NULL, NULL, 1, 1, 'Test alert', 'Body', 'pending', ?)`,
      [NOW]
    )

    assert.equal(SCHEMA_VERSION, 25)
    assert.equal(Number(scalar(db, 'PRAGMA user_version')), SCHEMA_VERSION)

    // Migration 24: canonical 12 retailers, provider metadata, mapping and sync logs.
    for (const table of SHOPPING_BATCH11_TABLE_NAMES) {
      assert.ok(TABLE_NAMES.includes(table), `${table} should be in backup TABLE_NAMES`)
    }
    const retailers = rowsOf(db, 'SELECT slug, integration_status FROM grocery_retailers ORDER BY id')
    assert.equal(retailers.length, 12)
    assert.deepEqual(new Set(retailers.map(row => row.slug)), new Set([
      'sm_supermarket', 'puregold', 'robinsons_supermarket', 'snr', 'landers', 'waltermart',
      'sm_hypermarket', 'savemore', 'other_grocery', 'metro_supermarket', 'marketplace_rustans', 'shopwise'
    ]))
    assert.ok(retailers.every(row => row.integration_status !== 'live'))
    const providers = rowsOf(db, 'SELECT provider_name, enabled FROM provider_integrations ORDER BY provider_name')
    assert.equal(providers.length, 5)
    assert.ok(!providers.some(row => row.provider_name === 'apihubph' && Number(row.enabled) === 1))
    const observationColumns = rowsOf(db, 'PRAGMA table_info(price_observations)').map(row => row.name)
    for (const column of ['retailer_id', 'regular_price_minor', 'promotional_price_minor', 'member_price_minor', 'pricing_scope', 'price_location', 'cache_expires_at', 'source_attribution', 'retailer_url', 'verification_state']) {
      assert.ok(observationColumns.includes(column), `price_observations.${column} should exist`)
    }

    // Every declared table (including the budget, finance and journal tables) exists.
    const existingTables = new Set(
      rowsOf(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map(row => row.name)
    )
    for (const table of TABLE_NAMES) assert.ok(existingTables.has(table), `missing table ${table}`)
    for (const table of FINANCE_TABLE_NAMES) assert.ok(existingTables.has(table), `missing finance table ${table}`)
    for (const table of BUDGET_TABLE_NAMES) assert.ok(existingTables.has(table), `missing budget table ${table}`)
    for (const table of JOURNAL_TABLE_NAMES) assert.ok(existingTables.has(table), `missing journal table ${table}`)
    for (const table of WELLNESS_TABLE_NAMES) assert.ok(existingTables.has(table), `missing wellness table ${table}`)
    for (const table of GROWTH_TABLE_NAMES) assert.ok(existingTables.has(table), `missing growth table ${table}`)
    for (const table of GAMIFICATION_TABLE_NAMES) assert.ok(existingTables.has(table), `missing gamification table ${table}`)
    for (const table of CALENDAR_TABLE_NAMES) assert.ok(existingTables.has(table), `missing calendar table ${table}`)
    for (const table of EXPERIENCE_BATCH8_TABLE_NAMES) assert.ok(existingTables.has(table), `missing experience table ${table}`)

    // Backup compatibility: every table the backup layer iterates over is queryable.
    assert.equal(new Set(TABLE_NAMES).size, TABLE_NAMES.length)
    for (const table of FINANCE_TABLE_NAMES) assert.ok(TABLE_NAMES.includes(table))
    for (const table of TABLE_NAMES) {
      const count = Number(scalar(db, `SELECT COUNT(*) AS total FROM "${table}"`))
      assert.ok(Number.isFinite(count) && count >= 0, `could not count ${table}`)
    }

    // Schema integrity: no dangling references after both table rebuilds.
    assert.deepEqual(rowsOf(db, 'PRAGMA foreign_key_check'), [])

    // New finance tables enforce their constraints after all migrations run.
    db.run(
      `INSERT INTO financial_accounts (id, name, account_type, currency, created_at, updated_at)
       VALUES (10, 'Wallet', 'cash', 'PHP', ?, ?), (11, 'Savings', 'savings', 'PHP', ?, ?)`,
      [NOW, NOW, NOW, NOW]
    )
    db.run(
      `INSERT INTO account_transfers
        (source_account_id, destination_account_id, amount_minor, currency, dest_amount_minor, dest_currency, transfer_date, created_at, updated_at)
       VALUES (10, 11, 100, 'PHP', 100, 'PHP', '2025-01-20', ?, ?)`,
      [NOW, NOW]
    )
    assert.throws(() => {
      db.run(
        `INSERT INTO account_transfers
          (source_account_id, destination_account_id, amount_minor, currency, dest_amount_minor, dest_currency, transfer_date, created_at, updated_at)
         VALUES (10, 10, 100, 'PHP', 100, 'PHP', '2025-01-20', ?, ?)`,
        [NOW, NOW]
      )
    })
  } finally {
    db.close()
  }
})
