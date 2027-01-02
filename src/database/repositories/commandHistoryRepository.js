import { insert, query, run } from 'src/database/connection'
import { nowISO } from './helpers'

function parseHistory(row) {
  if (!row) return null
  let payload = {}
  try {
    payload = JSON.parse(row.payload || '{}')
  } catch {
    payload = {}
  }
  return { ...row, payload }
}

export async function listCommandHistory(limit = 12) {
  const rows = await query(
    'SELECT * FROM command_history ORDER BY executed_at DESC, id DESC LIMIT ?',
    [Number(limit)]
  )
  return rows.map(parseHistory)
}

export async function addCommandHistory({ command_id, label, kind = 'action', payload = {} }) {
  const now = nowISO()
  await insert(
    'INSERT INTO command_history (command_id, label, kind, payload, executed_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [command_id, label, kind, JSON.stringify(payload || {}), now, now]
  )
  // Keep the history small and private: prune to the newest 60 entries.
  await run(
    `DELETE FROM command_history WHERE id NOT IN (
      SELECT id FROM command_history ORDER BY executed_at DESC, id DESC LIMIT 60
    )`
  )
}

export async function clearCommandHistory() {
  await run('DELETE FROM command_history')
}

export async function listFrequentCommands(limit = 5) {
  const rows = await query(
    `SELECT command_id, label, kind, COUNT(*) AS uses, MAX(executed_at) AS last_used
     FROM command_history GROUP BY command_id, label, kind
     ORDER BY uses DESC, last_used DESC LIMIT ?`,
    [Number(limit)]
  )
  return rows
}
