import { query, run } from 'src/database/connection'
import { nowISO } from './helpers'

export async function getSetting(key, fallback = null) {
  const rows = await query('SELECT value FROM settings WHERE key = ?', [key])
  if (!rows.length) return fallback
  try {
    return JSON.parse(rows[0].value)
  } catch {
    return rows[0].value
  }
}

export async function setSetting(key, value) {
  const serialized = JSON.stringify(value)
  await run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, serialized, nowISO()]
  )
  return value
}

export async function removeSetting(key) {
  await run('DELETE FROM settings WHERE key = ?', [key])
}

export async function allSettings() {
  const rows = await query('SELECT key, value, updated_at FROM settings ORDER BY key')
  return rows.map(row => {
    let value = row.value
    try {
      value = JSON.parse(row.value)
    } catch {
      // Keep the raw string if it is not JSON.
    }
    return { ...row, value }
  })
}

export async function clearSettings() {
  await run('DELETE FROM settings')
}
