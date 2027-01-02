import {
  clearAllTables,
  exportDatabaseRows,
  exportStoredFileRefs,
  exportTableRows,
  restoreDatabaseRows,
  restoreSelectedTables
} from 'src/database/repositories/backupRepository'
import { seedDefaults } from 'src/database/seed'
import { SCHEMA_VERSION } from 'src/database/schema/schema'
import { base64ToBytes, bytesToBase64 } from 'src/utils/security'
import {
  BACKUP_FORMAT,
  ENCRYPTED_BACKUP_FORMAT,
  MODULE_EXPORTS,
  MODULE_TABLES,
  isEncryptedBackup,
  restoreTableNamesFor,
  summarizeTables,
  validateBackup
} from 'src/utils/backup'
import { deleteJournalFile } from 'src/services/JournalStorage'
import { deleteReceiptFile } from 'src/services/ReceiptStorage'

export { BACKUP_FORMAT, ENCRYPTED_BACKUP_FORMAT, MODULE_EXPORTS, isEncryptedBackup, summarizeTables, validateBackup }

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

export async function restoreBackup(raw, { passphrase = '' } = {}) {
  const payload = await decryptBackup(raw, passphrase)
  const info = validateBackup(payload)
  const scopedTables = restoreTableNamesFor(payload)
  const counts = payload.scope && payload.scope !== 'personal'
    ? await restoreSelectedTables(payload, scopedTables)
    : await restoreDatabaseRows(payload)
  await seedDefaults()
  return { ...info, counts }
}

export async function clearAllUserData() {
  let refs = { journal: [], receipts: [] }
  try {
    refs = await exportStoredFileRefs()
  } catch {
    // Continue clearing the database even if file references cannot be read.
  }
  await clearAllTables()
  await seedDefaults()

  const deletions = []
  for (const row of refs.journal || []) {
    if (row.file_path) deletions.push(deleteJournalFile(row.file_path).catch(() => {}))
    if (row.thumb_path) deletions.push(deleteJournalFile(row.thumb_path).catch(() => {}))
  }
  for (const row of refs.receipts || []) {
    if (row.file_ref) deletions.push(deleteReceiptFile(row.file_ref).catch(() => {}))
  }
  await Promise.allSettled(deletions)
}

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
