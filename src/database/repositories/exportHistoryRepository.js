import { insert, query, run } from 'src/database/connection'
import { nowISO } from './helpers'

function parseExport(row) {
  if (!row) return null
  let modules = []
  try {
    modules = JSON.parse(row.modules || '[]')
  } catch {
    modules = []
  }
  return { ...row, modules: Array.isArray(modules) ? modules : [] }
}

export async function listExportHistory(limit = 100) {
  const rows = await query('SELECT * FROM export_history ORDER BY created_at DESC, id DESC LIMIT ?', [Number(limit)])
  return rows.map(parseExport)
}

export async function getExportRecord(id) {
  const rows = await query('SELECT * FROM export_history WHERE id = ?', [Number(id)])
  return parseExport(rows[0])
}

export async function addExportRecord(data) {
  const id = await insert(
    `INSERT INTO export_history (name, format, modules, date_from, date_to, file_path, file_size, mime_type, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name,
      data.format,
      JSON.stringify(data.modules || []),
      data.date_from ?? null,
      data.date_to ?? null,
      data.file_path || '',
      Number(data.file_size || 0),
      data.mime_type || '',
      data.status || 'ready',
      data.created_at || nowISO()
    ]
  )
  return getExportRecord(id)
}

export async function updateExportRecord(id, data) {
  const existing = await getExportRecord(id)
  if (!existing) throw new Error('Export record not found.')
  await run(
    'UPDATE export_history SET file_path = ?, file_size = ?, status = ? WHERE id = ?',
    [
      data.file_path !== undefined ? data.file_path : existing.file_path,
      data.file_size !== undefined ? Number(data.file_size) : existing.file_size,
      data.status !== undefined ? data.status : existing.status,
      Number(id)
    ]
  )
  return getExportRecord(id)
}

export async function deleteExportRecord(id) {
  await run('DELETE FROM export_history WHERE id = ?', [Number(id)])
}
