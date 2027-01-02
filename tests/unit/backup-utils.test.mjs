import test from 'node:test'
import assert from 'node:assert/strict'
import { SCHEMA_VERSION, TABLE_NAMES } from '../../src/database/schema/schema.js'
import {
  BACKUP_FORMAT,
  ENCRYPTED_BACKUP_FORMAT,
  MODULE_EXPORTS,
  MODULE_TABLES,
  isEncryptedBackup,
  restoreTableNamesFor,
  summarizeTables,
  validateBackup
} from '../../src/utils/backup.js'

function baseBackup(overrides = {}) {
  return {
    app: 'Dawn Planner',
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: '2027-01-03T00:00:00.000Z',
    tables: { journal_entries: [{ id: 1 }], tasks: [{ id: 1 }] },
    ...overrides
  }
}

test('summarizeTables counts known tables and ignores unknown ones', () => {
  const summary = summarizeTables({ journal_entries: [{ id: 1 }, { id: 2 }], tasks: [{ id: 1 }], unknown: [{ id: 1 }] })
  assert.equal(summary.total, 3)
  assert.equal(summary.counts.journal_entries, 2)
  assert.equal(summary.counts.tasks, 1)
  assert.equal(summary.counts.unknown, undefined)
})

test('isEncryptedBackup recognizes only encrypted envelopes', () => {
  assert.equal(isEncryptedBackup(JSON.stringify({ format: ENCRYPTED_BACKUP_FORMAT })), true)
  assert.equal(isEncryptedBackup(JSON.stringify(baseBackup())), false)
  assert.equal(isEncryptedBackup('not json'), false)
})

test('validateBackup accepts valid full and module backups', () => {
  const full = validateBackup(baseBackup())
  assert.equal(full.totalRecords, 2)
  assert.equal(full.scope, '')

  const modulePayload = baseBackup({ scope: 'journal', tables: { journal_entries: [{ id: 1 }] } })
  const moduleInfo = validateBackup(modulePayload)
  assert.equal(moduleInfo.scope, 'journal')
  assert.equal(moduleInfo.totalRecords, 1)
})

test('validateBackup rejects damaged, newer and out-of-scope files', () => {
  assert.throws(() => validateBackup(null), /not a Dawn Planner backup/)
  assert.throws(() => validateBackup(baseBackup({ format: 'other' })), /not a Dawn Planner backup/)
  assert.throws(() => validateBackup(baseBackup({ tables: null })), /does not contain any tables/)
  assert.throws(() => validateBackup(baseBackup({ schemaVersion: SCHEMA_VERSION + 1 })), /newer app version/)
  assert.throws(() => validateBackup(baseBackup({ tables: { tasks: 'bad' } })), /is damaged/)
  assert.throws(() => validateBackup(baseBackup({ tables: { tasks: [null] } })), /invalid record/)
  assert.throws(() => validateBackup(baseBackup({ scope: 'unknown', tables: { tasks: [] } })), /unknown data module/)
  assert.throws(
    () => validateBackup(baseBackup({ scope: 'journal', tables: { journal_entries: [], tasks: [] } })),
    /outside the "journal" module/
  )
})

test('restoreTableNamesFor scopes module exports without touching other modules', () => {
  assert.deepEqual(restoreTableNamesFor(baseBackup()), TABLE_NAMES)
  assert.deepEqual(restoreTableNamesFor(baseBackup({ scope: 'personal' })), TABLE_NAMES)
  assert.deepEqual(restoreTableNamesFor(baseBackup({ scope: 'journal' })), MODULE_TABLES.journal.tables)
  assert.deepEqual(restoreTableNamesFor(baseBackup({ scope: 'reading' })), MODULE_TABLES.reading.tables)
  assert.ok(!restoreTableNamesFor(baseBackup({ scope: 'journal' })).includes('tasks'))
  assert.throws(() => restoreTableNamesFor(baseBackup({ scope: 'nope' })), /unknown data module/)
})

test('module exports only reference real tables and keep personal as the full set', () => {
  const known = new Set(TABLE_NAMES)
  for (const config of Object.values(MODULE_TABLES)) {
    assert.ok(config.tables.length > 0)
    for (const table of config.tables) assert.ok(known.has(table), `unknown table ${table}`)
  }
  assert.deepEqual(MODULE_TABLES.personal.tables, TABLE_NAMES)
  assert.equal(MODULE_EXPORTS.length, Object.keys(MODULE_TABLES).length)
  assert.ok(MODULE_EXPORTS.every(item => item.key && item.label && item.filename))
})
