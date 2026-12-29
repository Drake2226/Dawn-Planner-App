import { query, run } from 'src/database/connection'
import { nowISO } from './helpers'

const FLOW_GRADES = ['none', 'light', 'medium', 'heavy']

export function normalizeSymptoms(symptoms) {
  if (!Array.isArray(symptoms)) return []
  return [...new Set(symptoms.map(value => String(value || '').trim()).filter(Boolean))]
}

function parseSymptoms(value) {
  if (Array.isArray(value)) return value
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function toCycleLog(row) {
  if (!row) return null
  return {
    ...row,
    flow: FLOW_GRADES.includes(row.flow) ? row.flow : 'none',
    symptoms: normalizeSymptoms(parseSymptoms(row.symptoms))
  }
}

export async function getCycleLog(date) {
  const rows = await query('SELECT * FROM cycle_logs WHERE log_date = ?', [date])
  return toCycleLog(rows[0])
}

export async function getAllCycleLogs() {
  const rows = await query('SELECT * FROM cycle_logs ORDER BY log_date ASC')
  return rows.map(toCycleLog)
}

export async function upsertCycleLog(date, data = {}) {
  const now = nowISO()
  const flow = FLOW_GRADES.includes(data.flow) ? data.flow : 'none'
  const symptoms = normalizeSymptoms(data.symptoms)
  await run(
    `INSERT INTO cycle_logs (log_date, flow, symptoms, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(log_date) DO UPDATE SET
       flow = excluded.flow, symptoms = excluded.symptoms, note = excluded.note, updated_at = excluded.updated_at`,
    [date, flow, JSON.stringify(symptoms), String(data.note || ''), now, now]
  )
  return getCycleLog(date)
}

export async function deleteCycleLog(date) {
  await run('DELETE FROM cycle_logs WHERE log_date = ?', [date])
}
