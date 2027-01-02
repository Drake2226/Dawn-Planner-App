import { SCHEMA_VERSION, TABLE_NAMES } from '../database/schema/schema.js'

export const BACKUP_FORMAT = 'dawn-planner-backup'
export const ENCRYPTED_BACKUP_FORMAT = 'dawn-planner-encrypted-backup'

export const MODULE_TABLES = {
  journal: {
    label: 'Journal, mood, and memory entries',
    tables: [
      'journal_entries', 'mood_logs', 'mood_settings', 'journal_attachments', 'journal_prompts',
      'guided_journal_sessions', 'guided_journal_responses', 'gratitude_categories', 'gratitude_entries'
    ],
    filename: 'dawn-planner-journal'
  },
  finance: {
    label: 'Financial transactions and budgets',
    tables: [
      'transactions', 'budgets', 'savings_goals', 'financial_accounts', 'account_transfers',
      'currency_rates', 'financial_audit_log', 'debts', 'debt_payments', 'debt_adjustments',
      'recurring_bills', 'bill_occurrences', 'bill_payments', 'subscriptions',
      'subscription_price_history', 'subscription_occurrences', 'assets', 'asset_value_history',
      'net_worth_snapshots', 'forecast_assumptions', 'receipts', 'receipt_items',
      'budget_periods', 'budget_rollover_rules', 'budget_rollovers', 'budget_rollover_lots',
      'budget_rollover_adjustments', 'simulation_scenarios'
    ],
    filename: 'dawn-planner-finance'
  },
  planner: {
    label: 'Tasks and schedules',
    tables: ['tasks', 'subtasks', 'events'],
    filename: 'dawn-planner-tasks-and-schedules'
  },
  reading: {
    label: 'Reading records',
    tables: ['books', 'reading_logs'],
    filename: 'dawn-planner-reading'
  },
  goals: {
    label: 'Personal growth, goals, roadmaps, life areas, vision boards and reviews',
    tables: [
      'personal_goals', 'goal_milestones', 'life_areas', 'life_area_assessments', 'goal_roadmaps',
      'vision_boards', 'vision_board_items', 'goal_reviews', 'goal_review_responses',
      'goal_review_snapshots', 'goal_review_schedules'
    ],
    filename: 'dawn-planner-personal-growth'
  },
  personal: {
    label: 'All personal records',
    tables: TABLE_NAMES,
    filename: 'dawn-planner-personal-records'
  }
}

export const MODULE_EXPORTS = Object.entries(MODULE_TABLES).map(([key, value]) => ({ key, ...value }))

export function summarizeTables(tables = {}) {
  const counts = {}
  let total = 0
  for (const table of TABLE_NAMES) {
    const count = Array.isArray(tables[table]) ? tables[table].length : 0
    counts[table] = count
    total += count
  }
  return { counts, total }
}

export function isEncryptedBackup(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return parsed?.format === ENCRYPTED_BACKUP_FORMAT
  } catch {
    return false
  }
}

export function validateBackup(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('This file is not a Dawn Planner backup.')
  }
  if (payload.format !== BACKUP_FORMAT) {
    throw new Error('This file is not a Dawn Planner backup.')
  }
  if (!payload.tables || typeof payload.tables !== 'object' || Array.isArray(payload.tables)) {
    throw new Error('The backup does not contain any tables.')
  }
  const version = Number(payload.schemaVersion) || 0
  if (version > SCHEMA_VERSION) {
    throw new Error('This backup comes from a newer app version. Update Dawn Planner first.')
  }
  const scope = payload.scope === undefined || payload.scope === null ? '' : String(payload.scope)
  if (scope && !Object.prototype.hasOwnProperty.call(MODULE_TABLES, scope)) {
    throw new Error('This backup refers to an unknown data module.')
  }
  if (scope && scope !== 'personal') {
    const allowed = new Set(MODULE_TABLES[scope].tables)
    for (const table of Object.keys(payload.tables)) {
      if (!allowed.has(table)) throw new Error(`This backup contains data outside the "${scope}" module.`)
    }
  }
  for (const table of TABLE_NAMES) {
    const rows = payload.tables[table]
    if (rows === undefined) continue
    if (!Array.isArray(rows)) throw new Error(`The backup table "${table}" is damaged.`)
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new Error(`The backup table "${table}" contains an invalid record.`)
      }
    }
  }
  const summary = summarizeTables(payload.tables)
  return {
    schemaVersion: version,
    exportedAt: payload.exportedAt || null,
    scope,
    counts: summary.counts,
    totalRecords: summary.total
  }
}

// A module export restores only its own tables. Full and "personal" backups
// replace every table as before.
export function restoreTableNamesFor(payload) {
  const scope = payload?.scope ? String(payload.scope) : ''
  if (!scope || scope === 'personal') return TABLE_NAMES
  const config = MODULE_TABLES[scope]
  if (!config) throw new Error('This backup refers to an unknown data module.')
  return config.tables
}
