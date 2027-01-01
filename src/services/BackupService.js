import {
  clearAllTables,
  exportDatabaseRows,
  exportTableRows,
  restoreDatabaseRows
} from 'src/database/repositories/backupRepository'
import { seedDefaults } from 'src/database/seed'
import { SCHEMA_VERSION, TABLE_NAMES } from 'src/database/schema/schema'
import { base64ToBytes, bytesToBase64, randomHex } from 'src/utils/security'

export const BACKUP_FORMAT = 'dawn-planner-backup'
export const ENCRYPTED_BACKUP_FORMAT = 'dawn-planner-encrypted-backup'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function fileStamp(date = new Date()) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

async function deriveKey(passphrase, salt, iterations = 150000) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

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

export async function createBackup({ passphrase = '' } = {}) {
  const payload = await exportDatabaseRows()
  const summary = summarizeTables(payload.tables)
  const stamp = fileStamp()
  const cleanPassphrase = String(passphrase || '')

  if (cleanPassphrase) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const iterations = 150000
    const key = await deriveKey(cleanPassphrase, salt, iterations)
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoder.encode(JSON.stringify(payload))
    )
    const envelope = {
      app: 'Dawn Planner',
      format: ENCRYPTED_BACKUP_FORMAT,
      version: 1,
      algorithm: 'AES-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      data: bytesToBase64(new Uint8Array(encrypted))
    }
    return {
      content: JSON.stringify(envelope),
      filename: `dawn-planner-backup-${stamp}.dawnbackup`,
      encrypted: true,
      summary
    }
  }

  return {
    content: JSON.stringify(payload, null, 2),
    filename: `dawn-planner-backup-${stamp}.json`,
    encrypted: false,
    summary
  }
}

export function isEncryptedBackup(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return parsed?.format === ENCRYPTED_BACKUP_FORMAT
  } catch {
    return false
  }
}

export async function decryptBackup(raw, passphrase = '') {
  let parsed
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    throw new Error('This file is not valid JSON.')
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('This file is not a Dawn Planner backup.')
  if (parsed.format !== ENCRYPTED_BACKUP_FORMAT) return parsed

  if (!passphrase) throw new Error('This backup is encrypted. Enter its passphrase.')
  try {
    const salt = base64ToBytes(parsed.salt)
    const iv = base64ToBytes(parsed.iv)
    const key = await deriveKey(String(passphrase), salt, Number(parsed.iterations) || 150000)
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, base64ToBytes(parsed.data))
    return JSON.parse(decoder.decode(decrypted))
  } catch {
    throw new Error('The passphrase is not correct, or the backup file is damaged.')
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
    counts: summary.counts,
    totalRecords: summary.total
  }
}

export async function restoreBackup(raw, { passphrase = '' } = {}) {
  const payload = await decryptBackup(raw, passphrase)
  const info = validateBackup(payload)
  const counts = await restoreDatabaseRows(payload)
  await seedDefaults()
  return { ...info, counts }
}

export async function clearAllUserData() {
  await clearAllTables()
  await seedDefaults()
}

const MODULE_TABLES = {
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

export async function exportModuleData(moduleKey) {
  const config = MODULE_TABLES[moduleKey]
  if (!config) throw new Error('Unknown export type.')
  const tables = {}
  for (const table of config.tables) {
    tables[table] = await exportTableRows(table)
  }
  const stamp = fileStamp()
  const payload = {
    app: 'Dawn Planner',
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    scope: moduleKey,
    tables
  }
  const summary = summarizeTables(tables)
  return {
    content: JSON.stringify(payload, null, 2),
    filename: `${config.filename}-${stamp}.json`,
    summary
  }
}

export async function countAllRecords() {
  const payload = await exportDatabaseRows()
  return summarizeTables(payload.tables)
}
