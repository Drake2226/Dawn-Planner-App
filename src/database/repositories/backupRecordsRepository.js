import { insert, query, run } from 'src/database/connection'
import { nowISO } from './helpers'

function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value || 'null')
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

function parseBackup(row) {
  if (!row) return null
  return {
    ...row,
    security: parseJson(row.security, {}),
    modules: parseJson(row.modules, [])
  }
}

export async function listBackupRecords(limit = 100) {
  const rows = await query('SELECT * FROM backup_records ORDER BY created_at DESC, id DESC LIMIT ?', [Number(limit)])
  return rows.map(parseBackup)
}

export async function getBackupRecord(id) {
  const rows = await query('SELECT * FROM backup_records WHERE id = ?', [Number(id)])
  return parseBackup(rows[0])
}

export async function addBackupRecord(data) {
  const id = await insert(
    `INSERT INTO backup_records (
      filename, file_path, description, format_version, schema_version, algorithm, kdf,
      security, size_bytes, checksum, modules, created_at, verified_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.filename,
      data.file_path,
      data.description || '',
      Number(data.format_version || 2),
      Number(data.schema_version || 0),
      data.algorithm || '',
      data.kdf || '',
      JSON.stringify(data.security || {}),
      Number(data.size_bytes || 0),
      data.checksum || '',
      JSON.stringify(data.modules || []),
      data.created_at || nowISO(),
      data.verified_at ?? null
    ]
  )
  return getBackupRecord(id)
}

export async function updateBackupRecord(id, data) {
  const existing = await getBackupRecord(id)
  if (!existing) throw new Error('Backup record not found.')
  await run(
    `UPDATE backup_records SET
      file_path = ?, description = ?, size_bytes = ?, checksum = ?, verified_at = ?
     WHERE id = ?`,
    [
      data.file_path !== undefined ? data.file_path : existing.file_path,
      data.description !== undefined ? data.description : existing.description,
      data.size_bytes !== undefined ? Number(data.size_bytes) : existing.size_bytes,
      data.checksum !== undefined ? data.checksum : existing.checksum,
      data.verified_at !== undefined ? data.verified_at : existing.verified_at,
      Number(id)
    ]
  )
  return getBackupRecord(id)
}

export async function deleteBackupRecord(id) {
  await run('DELETE FROM backup_records WHERE id = ?', [Number(id)])
}

// ---------- Schedule ----------

export async function getBackupSchedule() {
  let rows = await query('SELECT * FROM backup_schedule WHERE id = 1')
  if (!rows.length) {
    await run(
      `INSERT OR IGNORE INTO backup_schedule (id, frequency, enabled, retention_count, last_status, last_error, updated_at)
       VALUES (1, 'manual', 0, 5, '', '', ?)`,
      [nowISO()]
    )
    rows = await query('SELECT * FROM backup_schedule WHERE id = 1')
  }
  return rows[0] || null
}

export async function updateBackupSchedule(data) {
  const existing = await getBackupSchedule()
  const next = {
    frequency: data.frequency ?? existing.frequency,
    enabled: data.enabled !== undefined ? (data.enabled ? 1 : 0) : existing.enabled,
    retention_count: data.retention_count !== undefined ? Math.max(1, Number(data.retention_count) || 1) : existing.retention_count,
    last_backup_at: data.last_backup_at !== undefined ? data.last_backup_at : existing.last_backup_at,
    next_backup_at: data.next_backup_at !== undefined ? data.next_backup_at : existing.next_backup_at,
    last_status: data.last_status !== undefined ? data.last_status : existing.last_status,
    last_error: data.last_error !== undefined ? data.last_error : existing.last_error
  }
  await run(
    `UPDATE backup_schedule SET
      frequency = ?, enabled = ?, retention_count = ?, last_backup_at = ?, next_backup_at = ?,
      last_status = ?, last_error = ?, updated_at = ?
     WHERE id = 1`,
    [
      next.frequency, next.enabled, next.retention_count, next.last_backup_at, next.next_backup_at,
      next.last_status, next.last_error, nowISO()
    ]
  )
  return getBackupSchedule()
}

// ---------- Restore history ----------

export async function listRestoreHistory(limit = 30) {
  const rows = await query('SELECT * FROM restore_history ORDER BY created_at DESC, id DESC LIMIT ?', [Number(limit)])
  return rows.map(row => ({ ...row, restored: parseJson(row.restored, {}) }))
}

export async function addRestoreHistory(data) {
  const id = await insert(
    `INSERT INTO restore_history (backup_id, filename, scope, safety_backup, restored, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.backup_id ?? null,
      data.filename || '',
      data.scope || 'all',
      data.safety_backup || '',
      JSON.stringify(data.restored || {}),
      data.status || 'completed',
      data.created_at || nowISO()
    ]
  )
  const rows = await query('SELECT * FROM restore_history WHERE id = ?', [id])
  return rows[0] || null
}
