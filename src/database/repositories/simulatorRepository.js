import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const SCENARIO_COLUMNS = ['name', 'type', 'currency', 'inputs', 'results', 'notes', 'is_favorite']

export async function listScenarios({ type = null, limit = 100 } = {}) {
  if (type) {
    return query(
      'SELECT * FROM simulation_scenarios WHERE type = ? ORDER BY is_favorite DESC, updated_at DESC, id DESC LIMIT ?',
      [type, limit]
    )
  }
  return query(
    'SELECT * FROM simulation_scenarios ORDER BY is_favorite DESC, updated_at DESC, id DESC LIMIT ?',
    [limit]
  )
}

export async function getScenario(id) {
  const rows = await query('SELECT * FROM simulation_scenarios WHERE id = ?', [id])
  return rows[0] || null
}

export async function createScenario(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO simulation_scenarios (name, type, currency, inputs, results, notes, is_favorite, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.type, data.currency, data.inputs, data.results, data.notes ?? '',
      data.is_favorite ? 1 : 0, now, now
    ]
  )
}

export async function updateScenario(id, data) {
  await updateById('simulation_scenarios', SCENARIO_COLUMNS, id, data)
}

export async function deleteScenarioRow(id) {
  await run('DELETE FROM simulation_scenarios WHERE id = ?', [id])
}

export async function countScenarios() {
  const rows = await query('SELECT COUNT(*) AS total FROM simulation_scenarios')
  return Number(rows[0]?.total || 0)
}
