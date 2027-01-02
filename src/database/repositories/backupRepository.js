import { query, runSet, setForeignKeys, transaction } from 'src/database/connection'
import { placeholders } from './helpers'
import { SCHEMA_VERSION, TABLE_NAMES } from 'src/database/schema/schema'

function assertKnownTable(table) {
  if (!TABLE_NAMES.includes(table)) {
    throw new Error(`Unknown table: ${table}`)
  }
  return table
}

// Older or partially migrated devices can be missing optional tables. Backup
// and overview operations skip absent tables instead of failing completely.
async function getExistingTableNames() {
  const rows = await query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
  return new Set(rows.map(row => String(row.name)))
}

export async function exportDatabaseRows() {
  const existing = await getExistingTableNames()
  const tables = {}
  for (const table of TABLE_NAMES) {
    tables[table] = existing.has(table) ? await query(`SELECT * FROM "${assertKnownTable(table)}"`) : []
  }
  return {
    app: 'Dawn Planner',
    format: 'dawn-planner-backup',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    tables
  }
}

export async function exportTableRows(table) {
  assertKnownTable(table)
  const existing = await getExistingTableNames()
  if (!existing.has(table)) return []
  return query(`SELECT * FROM "${table}"`)
}

// Files live outside SQLite, so collect their refs before the rows are cleared.
export async function exportStoredFileRefs() {
  const existing = await getExistingTableNames()
  const journal = existing.has('journal_attachments')
    ? await query('SELECT file_path, thumb_path FROM journal_attachments')
    : []
  const receipts = existing.has('receipts')
    ? await query("SELECT file_ref FROM receipts WHERE file_ref IS NOT NULL AND file_ref <> ''")
    : []
  return { journal, receipts }
}

export async function getTableColumns(table) {
  const rows = await query(`PRAGMA table_info("${assertKnownTable(table)}")`)
  return rows.map(row => row.name)
}

export async function clearAllTables() {
  const existing = await getExistingTableNames()
  const items = []
  for (const table of [...TABLE_NAMES].reverse()) {
    if (!existing.has(table)) continue
    items.push({ statement: `DELETE FROM "${table}"`, values: [] })
  }
  await setForeignKeys(false)
  try {
    await transaction(async () => {
      await runSet(items)
    })
  } finally {
    await setForeignKeys(true)
  }
}

export async function restoreDatabaseRows(payload) {
  return restoreSelectedTables(payload, TABLE_NAMES)
}

// Replaces only the chosen tables. Other tables keep their current data.
export async function restoreSelectedTables(payload, selectedTables = TABLE_NAMES) {
  const tables = payload?.tables || {}
  const existing = await getExistingTableNames()
  const selected = TABLE_NAMES.filter(table => selectedTables.includes(table) && existing.has(table))
  const items = []
  const counts = {}

  // Delete children before parents.
  for (const table of [...selected].reverse()) {
    items.push({ statement: `DELETE FROM "${table}"`, values: [] })
  }

  for (const table of selected) {
    const rows = Array.isArray(tables[table]) ? tables[table] : []
    counts[table] = rows.length
    if (!rows.length) continue

    const columns = await getTableColumns(table)
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new Error(`Table "${table}" contains an invalid record.`)
      }
      const keys = columns.filter(column => Object.prototype.hasOwnProperty.call(row, column))
      if (!keys.length) continue
      const statement = `INSERT INTO "${table}" (${keys.map(key => `"${key}"`).join(', ')}) VALUES (${placeholders(keys.length)})`
      items.push({ statement, values: keys.map(key => row[key]) })
    }
  }

  // Restores span mutually-referencing tables (transactions <-> accounts), so
  // foreign keys are checked after a single atomic insert instead of per row.
  await setForeignKeys(false)
  try {
    await transaction(async () => {
      await runSet(items)
      const violations = await query('PRAGMA foreign_key_check')
      if (violations.length) {
        throw new Error('This backup contains records with missing linked data.')
      }
    })
  } finally {
    await setForeignKeys(true)
  }
  return counts
}
