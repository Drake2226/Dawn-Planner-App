import { execute, query, run, setForeignKeys, transaction } from 'src/database/connection'
import {
  INDEX_STATEMENTS,
  SCHEMA_STATEMENTS,
  SCHEMA_VERSION,
  SLEEP_LOGS_V25_REBUILD,
  SLEEP_LOGS_V25_TABLE
} from 'src/database/schema/schema'
import {
  BUDGET_INDEX_STATEMENTS,
  BUDGET_SCHEMA_STATEMENTS,
  INTEGRATION_SEED_STATEMENTS
} from 'src/database/schema/budgetSchema'
import {
  WELLNESS_BATCH4_INDEX_STATEMENTS,
  WELLNESS_BATCH4_STATEMENTS,
  WELLNESS_DEFAULT_SELF_CARE_CATEGORIES,
  WELLNESS_DEFAULT_WORKOUT_CATEGORIES
} from 'src/database/schema/wellnessBatch4Schema'
import {
  GROWTH_BATCH5_ALTERS,
  GROWTH_BATCH5_INDEX_STATEMENTS,
  GROWTH_BATCH5_STATEMENTS,
  GROWTH_DEFAULT_LIFE_AREAS
} from 'src/database/schema/growthBatch5Schema'
import {
  GAMIFICATION_BATCH6_ALTERS,
  GAMIFICATION_BATCH6_INDEX_STATEMENTS,
  GAMIFICATION_BATCH6_STATEMENTS
} from 'src/database/schema/gamificationBatch6Schema'
import {
  CALENDAR_BATCH7_ALTERS,
  CALENDAR_BATCH7_INDEX_STATEMENTS,
  CALENDAR_BATCH7_STATEMENTS
} from 'src/database/schema/calendarBatch7Schema'
import {
  EXPERIENCE_BATCH8_INDEX_STATEMENTS,
  EXPERIENCE_BATCH8_STATEMENTS
} from 'src/database/schema/experienceBatch8Schema'
import {
  AI_BATCH9_ALTERS,
  AI_BATCH9_INDEX_STATEMENTS,
  AI_BATCH9_STATEMENTS
} from 'src/database/schema/aiBatch9Schema'
import {
  DEFAULT_SHOPPING_CATEGORIES,
  ESTABLISHMENT_CATEGORIES,
  SHOPPING_BATCH10_INDEX_STATEMENTS,
  SHOPPING_BATCH10_STATEMENTS
} from 'src/database/schema/shoppingBatch10Schema'
import {
  DEFAULT_PROVIDER_INTEGRATIONS,
  RETAILER_SEED_ROWS,
  SHOPPING_BATCH11_ALTERS,
  SHOPPING_BATCH11_INDEX_STATEMENTS,
  SHOPPING_BATCH11_STATEMENTS
} from 'src/database/schema/shoppingBatch11Schema'
import { REWARD_CATALOG } from 'src/utils/gamification/catalog'
import { levelFromXp } from 'src/utils/gamification/progression'
import {
  DEFAULT_TASK_CATEGORIES,
  TASK_BATCH1_ALTERS,
  TASK_BATCH1_INDEX_STATEMENTS,
  TASK_FOUNDATION_BATCH1_ALTERS,
  TASK_FOUNDATION_BATCH1_INDEX_STATEMENTS
} from 'src/database/schema/taskSchema'
import {
  JOURNAL_BATCH3_ALTERS,
  JOURNAL_BATCH3_INDEX_STATEMENTS,
  JOURNAL_BATCH3_STATEMENTS,
  JOURNAL_DEFAULT_GRATITUDE_CATEGORIES,
  JOURNAL_DEFAULT_MOODS,
  JOURNAL_DEFAULT_PROMPTS
} from 'src/database/schema/journalSchema'
import {
  BILL_STATEMENTS,
  CORE_FINANCE_STATEMENTS,
  DEBT_STATEMENTS,
  NET_WORTH_STATEMENTS,
  RECEIPT_STATEMENTS,
  RECURRING_BILLS_V8_REBUILD,
  ROLLOVER_ALTERS,
  ROLLOVER_STATEMENTS,
  SIMULATOR_STATEMENTS,
  SUBSCRIPTION_STATEMENTS,
  TRANSACTIONS_V6_REBUILD
} from 'src/database/schema/financeSchema'

async function swapRebuiltTable({ newTable, oldTable, columns, selectSql, indexes = [] }) {
  await setForeignKeys(false)
  try {
    await transaction(async () => {
      await execute(`INSERT INTO ${newTable} (${columns.join(', ')}) ${selectSql}`)
      const oldCount = await query(`SELECT COUNT(*) AS total FROM ${oldTable}`)
      const newCount = await query(`SELECT COUNT(*) AS total FROM ${newTable}`)
      if (Number(oldCount[0]?.total ?? -1) !== Number(newCount[0]?.total ?? -2)) {
        throw new Error(`Schema rebuild row count mismatch for ${oldTable}.`)
      }
      await execute(`DROP TABLE ${oldTable}`)
      await execute(`ALTER TABLE ${newTable} RENAME TO ${oldTable}`)
      for (const statement of indexes) await execute(statement)
      const violations = await query('PRAGMA foreign_key_check')
      if (violations.length) {
        throw new Error(`Schema rebuild for ${oldTable} left foreign key violations.`)
      }
    })
  } finally {
    await setForeignKeys(true)
  }
}

// Each migration is applied once, in order, and the version is stored in PRAGMA user_version.
export const migrations = [
  {
    version: 1,
    name: 'initial_schema',
    statements: [...SCHEMA_STATEMENTS, ...INDEX_STATEMENTS]
  },
  {
    version: 2,
    name: 'cycle_tracking',
    statements: [
      `CREATE TABLE IF NOT EXISTS cycle_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        log_date TEXT NOT NULL UNIQUE,
        flow TEXT NOT NULL DEFAULT 'none' CHECK (flow IN ('none','light','medium','heavy')),
        symptoms TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_cycle_logs_date ON cycle_logs(log_date)`
    ]
  },
  {
    version: 3,
    name: 'step_tracking',
    statements: [
      `CREATE TABLE IF NOT EXISTS step_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        log_date TEXT NOT NULL UNIQUE,
        steps INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_step_logs_date ON step_logs(log_date)`
    ],
    async run() {
      // Fresh installs get the column from the schema. Older installs add it here.
      const columns = await query('PRAGMA table_info("wellness_logs")')
      if (!columns.some(column => column.name === 'steps_goal')) {
        await execute('ALTER TABLE wellness_logs ADD COLUMN steps_goal INTEGER NOT NULL DEFAULT 8000')
      }
    }
  },
  {
    version: 4,
    name: 'budget_intelligence',
    statements: [...BUDGET_SCHEMA_STATEMENTS, ...BUDGET_INDEX_STATEMENTS],
    async run() {
      for (const item of INTEGRATION_SEED_STATEMENTS) {
        await run(item.statement, item.values)
      }
    }
  },
  {
    version: 5,
    name: 'productivity_center',
    statements: [
      `CREATE TABLE IF NOT EXISTS focus_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
        session_type TEXT NOT NULL DEFAULT 'focus' CHECK (session_type IN ('focus','short_break','long_break')),
        planned_duration_seconds INTEGER NOT NULL DEFAULT 1500,
        actual_duration_seconds INTEGER NOT NULL DEFAULT 0,
        accumulated_seconds INTEGER NOT NULL DEFAULT 0,
        remaining_seconds INTEGER NOT NULL DEFAULT 0,
        started_at TEXT,
        target_end_at TEXT,
        paused_at TEXT,
        ended_at TEXT,
        status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','paused','completed','interrupted','cancelled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kanban_columns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        color TEXT NOT NULL DEFAULT '#C9E1FA',
        tone TEXT NOT NULL DEFAULT 'sky',
        is_default INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kanban_task_positions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        column_id INTEGER NOT NULL REFERENCES kanban_columns(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(task_id)
      )`,
      `CREATE TABLE IF NOT EXISTS task_time_blocks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        timezone TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','skipped','cancelled')),
        color TEXT NOT NULL DEFAULT '#C9E1FA',
        recurrence_rule TEXT NOT NULL DEFAULT 'none',
        actual_duration_seconds INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_focus_sessions_task ON focus_sessions(task_id, status)`,
      `CREATE INDEX IF NOT EXISTS idx_focus_sessions_started ON focus_sessions(started_at)`,
      `CREATE INDEX IF NOT EXISTS idx_focus_sessions_status ON focus_sessions(status)`,
      `CREATE INDEX IF NOT EXISTS idx_kanban_positions_column ON kanban_task_positions(column_id, position)`,
      `CREATE INDEX IF NOT EXISTS idx_kanban_positions_task ON kanban_task_positions(task_id)`,
      `CREATE INDEX IF NOT EXISTS idx_time_blocks_start ON task_time_blocks(start_at)`,
      `CREATE INDEX IF NOT EXISTS idx_time_blocks_end ON task_time_blocks(end_at)`,
      `CREATE INDEX IF NOT EXISTS idx_time_blocks_task ON task_time_blocks(task_id)`
    ],
    async run() {
      // Add urgency/importance columns to existing tasks table if missing.
      const taskCols = await query('PRAGMA table_info(tasks)')
      const colNames = taskCols.map(c => c.name)
      if (!colNames.includes('is_urgent')) {
        await execute('ALTER TABLE tasks ADD COLUMN is_urgent INTEGER NOT NULL DEFAULT 0')
      }
      if (!colNames.includes('is_important')) {
        await execute('ALTER TABLE tasks ADD COLUMN is_important INTEGER NOT NULL DEFAULT 0')
      }
      // Seed default kanban columns if none exist.
      const existing = await query('SELECT COUNT(*) AS c FROM kanban_columns')
      if (Number(existing[0]?.c ?? 0) === 0) {
        const now = new Date().toISOString()
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['Backlog', 0, '#F5C9D9', 'rose', 1, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['To Do', 1, '#FFF8EF', 'butter', 0, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['In Progress', 2, '#C9E1FA', 'sky', 0, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['Review', 3, '#DCD2FF', 'lavender', 0, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['Completed', 4, '#A97862', 'peach', 0, now, now])
      }
    }
  },
  {
    version: 6,
    name: 'finance_ledger_foundation',
    statements: CORE_FINANCE_STATEMENTS,
    async run() {
      await swapRebuiltTable(TRANSACTIONS_V6_REBUILD)
    }
  },
  {
    version: 7,
    name: 'debt_manager',
    statements: DEBT_STATEMENTS
  },
  {
    version: 8,
    name: 'billing_occurrences',
    statements: BILL_STATEMENTS,
    async run() {
      await swapRebuiltTable(RECURRING_BILLS_V8_REBUILD)
    }
  },
  {
    version: 9,
    name: 'subscriptions',
    statements: SUBSCRIPTION_STATEMENTS
  },
  {
    version: 10,
    name: 'net_worth_and_forecast',
    statements: NET_WORTH_STATEMENTS,
    async run() {
      await run(
        `INSERT OR IGNORE INTO forecast_assumptions (id, currency, updated_at) VALUES (1, 'PHP', ?)`,
        [new Date().toISOString()]
      )
    }
  },
  {
    version: 11,
    name: 'receipts',
    statements: RECEIPT_STATEMENTS
  },
  {
    version: 12,
    name: 'budget_rollover',
    statements: ROLLOVER_STATEMENTS,
    async run() {
      const info = await query('PRAGMA table_info(budgets)')
      const existing = new Set(info.map(row => row.name))
      for (const item of ROLLOVER_ALTERS) {
        if (!existing.has(item.column)) {
          await execute(`ALTER TABLE budgets ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      await execute(
        `UPDATE budgets SET base_amount_minor = CAST(ROUND(amount * 100) AS INTEGER)
         WHERE base_amount_minor IS NULL`
      )
    }
  },
  {
    version: 13,
    name: 'financial_simulator',
    statements: SIMULATOR_STATEMENTS
  },
  {
    version: 14,
    name: 'journaling_batch3',
    // Columns are added before the indexes that reference them.
    statements: JOURNAL_BATCH3_STATEMENTS,
    async run() {
      for (const item of JOURNAL_BATCH3_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of JOURNAL_BATCH3_INDEX_STATEMENTS) {
        await execute(statement)
      }
      const now = new Date().toISOString()
      for (const mood of JOURNAL_DEFAULT_MOODS) {
        await run(
          `INSERT OR IGNORE INTO mood_settings
            (mood_key, label, emoji, color, score, sentiment, is_custom, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          [mood.key, mood.label, mood.emoji, mood.color, mood.score, mood.sentiment, mood.sort, now, now]
        )
      }
      for (const category of JOURNAL_DEFAULT_GRATITUDE_CATEGORIES) {
        await run(
          `INSERT OR IGNORE INTO gratitude_categories (name, color, icon, is_default, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`,
          [category.name, category.color, category.icon, now, now]
        )
      }
      for (const prompt of JOURNAL_DEFAULT_PROMPTS) {
        await run(
          `INSERT OR IGNORE INTO journal_prompts (category, prompt_text, is_default, is_favorite, is_active, created_at, updated_at)
           VALUES (?, ?, 1, 0, 1, ?, ?)`,
          [prompt.category, prompt.text, now, now]
        )
      }
    }
  },
  {
    version: 15,
    name: 'task_foundation_batch1',
    statements: [],
    async run() {
      // Columns are added before the index that references them.
      for (const item of TASK_BATCH1_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of TASK_BATCH1_INDEX_STATEMENTS) {
        await execute(statement)
      }
    }
  },
  {
    version: 16,
    name: 'wellness_batch4',
    statements: [...WELLNESS_BATCH4_STATEMENTS],
    async run() {
      for (const statement of WELLNESS_BATCH4_INDEX_STATEMENTS) {
        await execute(statement)
      }
      const now = new Date().toISOString()
      for (const [name, color] of WELLNESS_DEFAULT_WORKOUT_CATEGORIES) {
        await run(
          `INSERT OR IGNORE INTO workout_categories (name, color, is_default, created_at, updated_at)
           VALUES (?, ?, 1, ?, ?)`,
          [name, color, now, now]
        )
      }
      for (const [name, color] of WELLNESS_DEFAULT_SELF_CARE_CATEGORIES) {
        await run(
          `INSERT OR IGNORE INTO self_care_categories (name, color, is_default, created_at, updated_at)
           VALUES (?, ?, 1, ?, ?)`,
          [name, color, now, now]
        )
      }
    }
  },
  {
    version: 17,
    name: 'personal_growth_batch5',
    statements: [...GROWTH_BATCH5_STATEMENTS],
    async run() {
      // Columns are added before the indexes that reference them.
      for (const item of GROWTH_BATCH5_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of GROWTH_BATCH5_INDEX_STATEMENTS) {
        await execute(statement)
      }
      const now = new Date().toISOString()
      let order = 0
      for (const [name, icon, color] of GROWTH_DEFAULT_LIFE_AREAS) {
        await run(
          `INSERT OR IGNORE INTO life_areas (name, description, icon, color, sort_order, is_default, is_archived, created_at, updated_at)
           VALUES (?, '', ?, ?, ?, 1, 0, ?, ?)`,
          [name, icon, color, order, now, now]
        )
        order += 1
      }
      await run(
        `INSERT OR IGNORE INTO goal_review_schedules (id, review_type, interval_days, reminder_time, is_enabled, created_at, updated_at)
         VALUES (1, 'monthly', 30, '09:00', 0, ?, ?)`,
        [now, now]
      )
    }
  },
  {
    version: 18,
    name: 'gamification_batch6',
    statements: [...GAMIFICATION_BATCH6_STATEMENTS],
    async run() {
      // Columns are added before any index or seed that references them.
      for (const item of GAMIFICATION_BATCH6_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of GAMIFICATION_BATCH6_INDEX_STATEMENTS) {
        await execute(statement)
      }

      const now = new Date().toISOString()
      for (const entry of REWARD_CATALOG) {
        await run(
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
            now,
            now
          ]
        )
      }

      // Preserve existing progress: seed the aggregate row if missing, then
      // record a baseline ledger entry equal to the existing XP so future
      // awards never duplicate historic totals.
      await run(
        `INSERT OR IGNORE INTO user_progress
          (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written, created_at, updated_at)
         VALUES (1, 0, NULL, 0, 0, 0, ?, ?)`,
        [now, now]
      )
      const progressRows = await query('SELECT * FROM user_progress WHERE id = 1')
      const progress = progressRows[0] || { xp: 0 }
      const existingXp = Math.max(0, Math.round(Number(progress.xp) || 0))
      const level = levelFromXp(existingXp)
      await run('UPDATE user_progress SET level = ?, updated_at = ? WHERE id = 1', [level, now])

      const ledgerRows = await query('SELECT COUNT(*) AS total FROM xp_transactions')
      if (Number(ledgerRows[0]?.total ?? 0) === 0 && existingXp > 0) {
        await run(
          `INSERT OR IGNORE INTO xp_transactions (kind, amount, reference_key, description, source_type, source_id, created_at)
           VALUES ('user', ?, ?, 'Existing progress migrated to the XP ledger', 'migration', ?, ?)`,
          [existingXp, `xp:migration:v18:${existingXp}`, 'v18', now]
        )
      }
      const historyRows = await query("SELECT COUNT(*) AS total FROM level_history WHERE kind = 'user'")
      if (Number(historyRows[0]?.total ?? 0) === 0) {
        await run(
          `INSERT INTO level_history (kind, level, xp, created_at) VALUES ('user', ?, ?, ?)`,
          [level, existingXp, now]
        )
      }
    }
  },
  {
    version: 19,
    name: 'calendar_batch7',
    statements: [...CALENDAR_BATCH7_STATEMENTS],
    async run() {
      // Additive columns on events are added before any index that references them.
      for (const item of CALENDAR_BATCH7_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of CALENDAR_BATCH7_INDEX_STATEMENTS) {
        await execute(statement)
      }
    }
  },
  {
    version: 20,
    name: 'experience_batch8',
    statements: [...EXPERIENCE_BATCH8_STATEMENTS],
    async run() {
      for (const statement of EXPERIENCE_BATCH8_INDEX_STATEMENTS) {
        await execute(statement)
      }
      const now = new Date().toISOString()
      await run(
        `INSERT OR IGNORE INTO backup_schedule (id, frequency, enabled, retention_count, last_status, last_error, updated_at)
         VALUES (1, 'manual', 0, 5, '', '', ?)`,
        [now]
      )
    }
  },
  {
    version: 21,
    name: 'task_foundation_batch1_completion',
    statements: [],
    async run() {
      // Additive task tags column and query indexes for filters and reminders.
      for (const item of TASK_FOUNDATION_BATCH1_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of TASK_FOUNDATION_BATCH1_INDEX_STATEMENTS) {
        await execute(statement)
      }
      const now = new Date().toISOString()
      for (const category of DEFAULT_TASK_CATEGORIES) {
        await run(
          `INSERT OR IGNORE INTO categories (type, name, color, icon, is_default, created_at, updated_at)
           VALUES ('task', ?, ?, ?, 1, ?, ?)`,
          [category.name, category.color, category.icon, now, now]
        )
      }
    }
  },
  {
    version: 22,
    name: 'dawn_ai_batch9',
    statements: [],
    async run() {
      // Additive habit -> goal link for measurable habit intelligence.
      for (const item of AI_BATCH9_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of AI_BATCH9_STATEMENTS) await execute(statement)
      for (const statement of AI_BATCH9_INDEX_STATEMENTS) await execute(statement)
      const now = new Date().toISOString()
      await run(
        `INSERT OR IGNORE INTO ai_preferences (id, updated_at) VALUES (1, ?)`,
        [now]
      )
      await run(
        `INSERT INTO ai_providers
          (name, provider_type, endpoint, model, capabilities, enabled, is_default, priority, timeout_ms, max_retries, test_status, created_at, updated_at)
         SELECT 'Dawn AI Gateway', 'gateway', '', 'default', '{"structured":true,"vision":false}', 0, 1, 0, 20000, 1, 'untested', ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM ai_providers)`,
        [now, now]
      )
    }
  },
  {
    version: 23,
    name: 'dawn_shopping_batch10',
    statements: [],
    async run() {
      for (const statement of SHOPPING_BATCH10_STATEMENTS) await execute(statement)
      for (const statement of SHOPPING_BATCH10_INDEX_STATEMENTS) await execute(statement)
      const now = new Date().toISOString()
      for (const item of ESTABLISHMENT_CATEGORIES) {
        await run(
          `INSERT OR IGNORE INTO grocery_establishment_categories (key, label, color, sort_order) VALUES (?, ?, ?, ?)`,
          [item.key, item.label, item.color, item.sort_order]
        )
      }
      for (const category of DEFAULT_SHOPPING_CATEGORIES) {
        await run(
          `INSERT OR IGNORE INTO shopping_categories
            (slug, name, parent_slug, icon, color, sort_order, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [category.slug, category.name, category.parent_slug, category.icon, category.color, category.sort_order, now, now]
        )
      }
    }
  },
  {
    version: 24,
    name: 'dawn_grocery_retailers_batch11',
    statements: [],
    async run() {
      for (const statement of SHOPPING_BATCH11_STATEMENTS) await execute(statement)
      for (const item of SHOPPING_BATCH11_ALTERS) {
        const info = await query(`PRAGMA table_info("${item.table}")`)
        if (!info.some(row => row.name === item.column)) {
          await execute(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`)
        }
      }
      for (const statement of SHOPPING_BATCH11_INDEX_STATEMENTS) await execute(statement)

      const now = new Date().toISOString()
      for (const retailer of RETAILER_SEED_ROWS) {
        await run(
          `INSERT OR IGNORE INTO grocery_retailers
            (name, slug, integration_status, source_provider, source_providers, is_active, supported_price_types,
             api_available, auth_status, branch_coverage, pricing_scope, verification_status, color, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            retailer.name, retailer.slug, retailer.integrationStatus,
            retailer.sourceProviders[0] || '', JSON.stringify(retailer.sourceProviders || []),
            retailer.supported_price_types, retailer.api_available, retailer.auth_status,
            retailer.branch_coverage, retailer.pricingScope, retailer.verification_status,
            retailer.color, retailer.notes || '', now, now
          ]
        )
      }

      // Attach legacy stores/branches to the new canonical retailer records
      // without inventing branches, addresses, or external branch codes.
      await run(
        `UPDATE grocery_stores
         SET retailer_id = (
           SELECT id FROM grocery_retailers
           WHERE slug = CASE brand_key
             WHEN 'puregold' THEN 'puregold'
             WHEN 'robinsons_supermarket' THEN 'robinsons_supermarket'
             WHEN 'sm_supermarket' THEN 'sm_supermarket'
             ELSE 'other_grocery'
           END
         )
         WHERE retailer_id IS NULL`
      )
      await run(
        `UPDATE grocery_store_branches
         SET retailer_id = COALESCE(
           (SELECT gs.retailer_id FROM grocery_stores gs WHERE gs.id = grocery_store_branches.store_id),
           (SELECT id FROM grocery_retailers WHERE slug = CASE category_key
             WHEN 'puregold' THEN 'puregold'
             WHEN 'robinsons_supermarket' THEN 'robinsons_supermarket'
             WHEN 'sm_supermarket' THEN 'sm_supermarket'
             ELSE 'other_grocery'
           END)
         )
         WHERE retailer_id IS NULL`
      )

      for (const provider of DEFAULT_PROVIDER_INTEGRATIONS) {
        await run(
          `INSERT OR IGNORE INTO provider_integrations
            (provider_name, provider_type, integration_status, credential_location, monthly_quota, daily_quota,
             requests_used_month, requests_used_day, usage_month, usage_day, last_successful_sync, last_error, enabled, config_json, created_at, updated_at)
           VALUES (?, ?, ?, 'server_env', ?, ?, 0, 0, '', '', NULL, '', ?, ?, ?, ?)`,
          [
            provider.provider_name, provider.provider_type, provider.integration_status,
            provider.monthly_quota, provider.daily_quota, provider.enabled,
            provider.config_json, now, now
          ]
        )
      }
    }
  },
  {
    version: 25,
    name: 'sleep_multiple_entries',
    statements: [
      'DROP TABLE IF EXISTS sleep_logs_v25',
      SLEEP_LOGS_V25_TABLE
    ],
    async run() {
      await swapRebuiltTable(SLEEP_LOGS_V25_REBUILD)
    }
  }
]

export async function getSchemaVersion() {
  try {
    const rows = await query('PRAGMA user_version')
    const row = rows[0] || {}
    return Number(row.user_version ?? 0)
  } catch {
    return 0
  }
}

export async function runMigrations() {
  const from = await getSchemaVersion()
  let current = from
  const applied = []

  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (migration.version <= current) continue
    for (const statement of migration.statements) {
      await execute(statement)
    }
    if (typeof migration.run === 'function') await migration.run()
    await execute(`PRAGMA user_version = ${migration.version}`)
    current = migration.version
    applied.push(migration.version)
  }

  return { from, version: current, applied, target: SCHEMA_VERSION }
}
