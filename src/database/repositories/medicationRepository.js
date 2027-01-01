import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const MEDICATION_COLUMNS = [
  'name', 'medication_type', 'strength', 'dosage_instructions', 'route', 'frequency', 'interval_hours',
  'start_date', 'end_date', 'clinician', 'notes', 'image_path', 'reminder_enabled', 'is_active'
]
const SCHEDULE_COLUMNS = ['reminder_time', 'recurrence_type', 'recurrence_config', 'is_enabled']
const INTAKE_COLUMNS = [
  'medication_id', 'medication_name', 'schedule_id', 'scheduled_date', 'scheduled_time',
  'taken_at', 'status', 'notes'
]

export async function listMedications() {
  return query('SELECT * FROM medications ORDER BY is_active DESC, name ASC')
}

export async function getMedication(id) {
  const rows = await query('SELECT * FROM medications WHERE id = ?', [id])
  return rows[0] || null
}

export async function createMedication(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO medications (
      name, medication_type, strength, dosage_instructions, route, frequency, interval_hours,
      start_date, end_date, clinician, notes, image_path, reminder_enabled, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.medication_type ?? '', data.strength ?? '', data.dosage_instructions ?? '',
      data.route ?? '', data.frequency || 'custom', data.interval_hours ?? null, data.start_date,
      data.end_date ?? null, data.clinician ?? '', data.notes ?? '', data.image_path ?? '',
      data.reminder_enabled === false ? 0 : 1, data.is_active === false ? 0 : 1, now, now
    ]
  )
}

export async function updateMedication(id, data) {
  await updateById('medications', MEDICATION_COLUMNS, id, data)
}

export async function deleteMedication(id) {
  await run('DELETE FROM medications WHERE id = ?', [id])
}

export async function setMedicationActive(id, active) {
  await updateById('medications', ['is_active'], id, { is_active: active ? 1 : 0 })
}

export async function listSchedules(medicationId) {
  return query(
    'SELECT * FROM medication_schedules WHERE medication_id = ? ORDER BY reminder_time ASC, id ASC',
    [medicationId]
  )
}

export async function listAllSchedules() {
  return query('SELECT * FROM medication_schedules ORDER BY medication_id ASC, reminder_time ASC, id ASC')
}

export async function replaceSchedules(medicationId, schedules = []) {
  const now = nowISO()
  await run('DELETE FROM medication_schedules WHERE medication_id = ?', [medicationId])
  for (const schedule of schedules) {
    await insert(
      `INSERT INTO medication_schedules (medication_id, reminder_time, recurrence_type, recurrence_config, is_enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        medicationId, schedule.reminder_time, schedule.recurrence_type || 'daily',
        schedule.recurrence_config || '{}', schedule.is_enabled === false ? 0 : 1, now, now
      ]
    )
  }
  return listSchedules(medicationId)
}

export async function getIntake(medicationId, date, time) {
  const rows = await query(
    'SELECT * FROM medication_intakes WHERE medication_id = ? AND scheduled_date = ? AND scheduled_time = ?',
    [medicationId, date, time]
  )
  return rows[0] || null
}

export async function getIntakeById(id) {
  const rows = await query('SELECT * FROM medication_intakes WHERE id = ?', [id])
  return rows[0] || null
}

export async function listIntakesByDate(date) {
  return query('SELECT * FROM medication_intakes WHERE scheduled_date = ? ORDER BY scheduled_time ASC, id ASC', [date])
}

export async function listIntakesInRange(startDate, endDate, medicationId = null) {
  if (medicationId) {
    return query(
      `SELECT * FROM medication_intakes
       WHERE scheduled_date >= ? AND scheduled_date <= ? AND medication_id = ?
       ORDER BY scheduled_date ASC, scheduled_time ASC, id ASC`,
      [startDate, endDate, medicationId]
    )
  }
  return query(
    `SELECT * FROM medication_intakes WHERE scheduled_date >= ? AND scheduled_date <= ?
     ORDER BY scheduled_date ASC, scheduled_time ASC, id ASC`,
    [startDate, endDate]
  )
}

export async function listRecentIntakes(limit = 100, medicationId = null) {
  const values = []
  let clause = ''
  if (medicationId) {
    clause = 'WHERE medication_id = ?'
    values.push(medicationId)
  }
  values.push(Math.max(1, Number(limit) || 100))
  return query(
    `SELECT * FROM medication_intakes ${clause}
     ORDER BY scheduled_date DESC, scheduled_time DESC, id DESC LIMIT ?`,
    values
  )
}

export async function upsertIntake(data) {
  const existing = await getIntake(data.medication_id, data.scheduled_date, data.scheduled_time)
  const now = nowISO()
  if (existing) {
    await updateById('medication_intakes', ['medication_name', 'schedule_id', 'taken_at', 'status', 'notes'], existing.id, {
      medication_name: data.medication_name,
      schedule_id: data.schedule_id ?? existing.schedule_id,
      taken_at: data.taken_at ?? null,
      status: data.status,
      notes: data.notes ?? ''
    })
    return getIntakeById(existing.id)
  }
  const id = await insert(
    `INSERT INTO medication_intakes (
      medication_id, medication_name, schedule_id, scheduled_date, scheduled_time, taken_at, status, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.medication_id, data.medication_name ?? '', data.schedule_id ?? null, data.scheduled_date,
      data.scheduled_time, data.taken_at ?? null, data.status || 'upcoming', data.notes ?? '', now, now
    ]
  )
  return getIntakeById(id)
}

export async function updateIntake(id, data) {
  await updateById('medication_intakes', INTAKE_COLUMNS, id, data)
}

export async function createIntakeAudit(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO medication_intake_audits (
      intake_id, changed_at, old_status, new_status, old_taken_at, new_taken_at, old_notes, new_notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.intake_id, now, data.old_status ?? null, data.new_status ?? null,
      data.old_taken_at ?? null, data.new_taken_at ?? null, data.old_notes ?? null, data.new_notes ?? null
    ]
  )
}

export async function listAuditsForIntake(intakeId) {
  return query('SELECT * FROM medication_intake_audits WHERE intake_id = ? ORDER BY id ASC', [intakeId])
}

export async function listAuditsForIntakes(intakeIds = []) {
  if (!intakeIds.length) return []
  const marks = intakeIds.map(() => '?').join(', ')
  return query(`SELECT * FROM medication_intake_audits WHERE intake_id IN (${marks}) ORDER BY id ASC`, intakeIds)
}

export async function getSchedule(id) {
  const rows = await query('SELECT * FROM medication_schedules WHERE id = ?', [id])
  return rows[0] || null
}

export async function updateSchedule(id, data) {
  await updateById('medication_schedules', SCHEDULE_COLUMNS, id, data)
}
