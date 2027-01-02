import { insert, query, run } from 'src/database/connection'
import { nowISO } from './helpers'

function parseRow(row) {
  if (!row) return null
  let parsed = { widgets: [] }
  try {
    parsed = JSON.parse(row.layout || '{}')
  } catch {
    parsed = { widgets: [] }
  }
  return { ...row, layout: parsed }
}

export async function listDashboardLayouts() {
  const rows = await query('SELECT * FROM dashboard_layouts ORDER BY updated_at DESC, id DESC')
  return rows.map(parseRow)
}

export async function getDashboardLayout(id) {
  const rows = await query('SELECT * FROM dashboard_layouts WHERE id = ?', [Number(id)])
  return parseRow(rows[0])
}

export async function createDashboardLayout(name, layout) {
  const now = nowISO()
  const id = await insert(
    'INSERT INTO dashboard_layouts (name, layout, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [String(name || 'My Dashboard').trim() || 'My Dashboard', JSON.stringify(layout || { widgets: [] }), now, now]
  )
  return getDashboardLayout(id)
}

export async function updateDashboardLayout(id, data) {
  const existing = await getDashboardLayout(id)
  if (!existing) throw new Error('Dashboard layout not found.')
  const name = data.name !== undefined ? (String(data.name).trim() || existing.name) : existing.name
  const layout = data.layout !== undefined ? data.layout : existing.layout
  await run(
    'UPDATE dashboard_layouts SET name = ?, layout = ?, updated_at = ? WHERE id = ?',
    [name, JSON.stringify(layout || { widgets: [] }), nowISO(), Number(id)]
  )
  return getDashboardLayout(id)
}

export async function deleteDashboardLayout(id) {
  await run('DELETE FROM dashboard_layouts WHERE id = ?', [Number(id)])
}
