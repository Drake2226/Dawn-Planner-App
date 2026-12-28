import { query, runSet } from 'src/database/connection'
import { placeholders } from './helpers'
import { SCHEMA_VERSION, TABLE_NAMES } from 'src/database/schema/schema'

function assertKnownTable(table) {
  if (!TABLE_NAMES.includes(table)) {
    throw new Error(`Unknown table: ${table}`)
  }
  return table
}

export async function exportDatabaseRows() {
  const tables = {}
  for (const table of TABLE_NAMES) {
    tables[table] = await query(`SELECT * FROM "${assertKnownTable(table)}"`)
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
  return query(`SELECT * FROM "${assertKnownTable(table)}"`)
}

export async function getTableColumns(table) {
  const rows = await query(`PRAGMA table_info("${assertKnownTable(table)}")`)
  return rows.map(row => row.name)
}

export async function clearAllTables() {
  const items = []
  for (const table of [...TABLE_NAMES].reverse()) {
    items.push({ statement: `DELETE FROM "${table}"`, values: [] })
  }
  await runSet(items)
}

export async function restoreDatabaseRows(payload) {
  const tables = payload.tables
  const items = []
  const counts = {}

  // Delete children before parents.
  for (const table of [...TABLE_NAMES].reverse()) {
    items.push({ statement: `DELETE FROM "${table}"`, values: [] })
  }

  for (const table of TABLE_NAMES) {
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

  await runSet(items)
  return counts
}
