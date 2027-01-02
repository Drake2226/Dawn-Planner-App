import { Capacitor } from '@capacitor/core'
import * as sqliteBundle from '@capacitor-community/sqlite/dist/plugin.cjs.js'

// The ESM entry of @capacitor-community/sqlite 6.x only exports the plugin proxy.
// The CommonJS build contains SQLiteConnection and SQLiteDBConnection too, so we
// normalize both shapes here.
const sqliteExports = sqliteBundle.CapacitorSQLite ? sqliteBundle : sqliteBundle.default || sqliteBundle
const { CapacitorSQLite, SQLiteConnection } = sqliteExports

export const DB_NAME = 'dawn_planner'
export const DB_VERSION = 1

let sqlite = null
let db = null
let openingPromise = null
let transactionDepth = 0

export function isWebPlatform() {
  return !Capacitor.isNativePlatform()
}

function cleanValues(values = []) {
  return values.map(value => {
    if (value === undefined) return null
    if (typeof value === 'boolean') return value ? 1 : 0
    return value
  })
}

async function setupWebComponent() {
  const { defineCustomElements } = await import('jeep-sqlite/loader')
  defineCustomElements(window)

  if (!document.querySelector('jeep-sqlite')) {
    const element = document.createElement('jeep-sqlite')
    element.setAttribute('style', 'display:none')
    element.setAttribute('wasmpath', `${import.meta.env.BASE_URL}assets`)
    document.body.appendChild(element)
  }
  await customElements.whenDefined('jeep-sqlite')
}

export async function persist() {
  if (db && sqlite && isWebPlatform()) {
    await sqlite.saveToStore(DB_NAME)
  }
}

async function openDatabase() {
  const web = isWebPlatform()
  if (web) {
    await setupWebComponent()
  }

  sqlite = new SQLiteConnection(CapacitorSQLite)

  if (web) {
    await sqlite.initWebStore()
  }

  let consistency = true
  try {
    const result = await sqlite.checkConnectionsConsistency()
    consistency = result?.result ?? true
  } catch {
    consistency = false
  }

  let exists = false
  try {
    exists = Boolean((await sqlite.isConnection(DB_NAME, false))?.result)
  } catch {
    exists = false
  }

  if (exists && consistency) {
    db = await sqlite.retrieveConnection(DB_NAME, false)
  } else {
    db = await sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false)
  }

  const isOpen = await db.isDBOpen()
  if (!isOpen?.result) {
    await db.open()
  }

  await db.execute('PRAGMA foreign_keys = ON;', true)
  await persist()
  return db
}

export async function initDatabase() {
  if (db) return db
  if (!openingPromise) {
    openingPromise = openDatabase().catch(error => {
      db = null
      sqlite = null
      openingPromise = null
      throw error
    })
  }
  return openingPromise
}

export function getDb() {
  if (!db) {
    throw new Error('The local database is not open yet.')
  }
  return db
}

export function isDatabaseOpen() {
  return Boolean(db)
}

export async function query(sql, values = []) {
  const connection = getDb()
  const result = await connection.query(sql, cleanValues(values), true)
  return result?.values ?? []
}

export async function run(sql, values = []) {
  const connection = getDb()
  const autoCommit = transactionDepth === 0
  const result = await connection.run(sql, cleanValues(values), autoCommit, 'no', true)
  if (autoCommit) await persist()
  return result
}

export async function execute(sql) {
  const connection = getDb()
  const autoCommit = transactionDepth === 0
  const result = await connection.execute(sql, autoCommit)
  if (autoCommit) await persist()
  return result
}

// Runs a single statement without opening an implicit transaction. SQLite
// ignores connection PRAGMAs such as foreign_keys when they run inside one.
export async function executeRaw(sql) {
  const connection = getDb()
  return connection.execute(sql, false)
}

export async function setForeignKeys(enabled) {
  await executeRaw(`PRAGMA foreign_keys = ${enabled ? 'ON' : 'OFF'}`)
}

export async function insert(sql, values = []) {
  const connection = getDb()
  const autoCommit = transactionDepth === 0
  await connection.run(sql, cleanValues(values), autoCommit, 'no', true)
  const rows = await connection.query('SELECT last_insert_rowid() AS id', [], true)
  if (autoCommit) await persist()
  return Number(rows?.values?.[0]?.id ?? 0)
}

// Runs a set of statements atomically. Each item is { statement, values }.
export async function runSet(items) {
  if (!items?.length) return
  const connection = getDb()
  const autoCommit = transactionDepth === 0
  const set = items.map(item => ({
    statement: item.statement,
    values: cleanValues(item.values ?? [])
  }))
  await connection.executeSet(set, autoCommit, 'no', true)
  if (autoCommit) await persist()
}

// Serializes critical finance write flows. Unlike transaction(), this is safe to
// await concurrently: overlapping callers wait their turn instead of joining.
let exclusiveTail = Promise.resolve()
export function runExclusive(work) {
  const run = () => work()
  const next = exclusiveTail.then(run, run)
  exclusiveTail = next.then(() => undefined, () => undefined)
  return next
}

// Runs multiple repository calls atomically. Nested calls join the outer transaction.
export async function transaction(work) {
  if (transactionDepth > 0) return work()
  const connection = getDb()
  await connection.beginTransaction()
  transactionDepth = 1
  try {
    const result = await work()
    await connection.commitTransaction()
    transactionDepth = 0
    await persist()
    return result
  } catch (error) {
    try {
      await connection.rollbackTransaction()
    } catch {
      // The original error is more useful than a rollback failure.
    }
    transactionDepth = 0
    throw error
  }
}

export async function resetDatabaseConnection() {
  try {
    if (db) await db.close()
  } catch {
    // Ignore close errors during a reset.
  }
  db = null
  sqlite = null
  openingPromise = null
  transactionDepth = 0
}
