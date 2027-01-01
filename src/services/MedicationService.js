import * as medRepo from 'src/database/repositories/medicationRepository'
import { cancelRecord, cancelRecordsInRange, scheduleNotification } from 'src/services/NotificationService'
import { uiRef } from 'src/services/wellnessShared'
import { addDays, isValidISO, toLocalDateTimeInput, todayISO } from 'src/utils/dates'
import {
  MEDICATION_FREQUENCIES,
  adherenceStats,
  deriveDoseStatus,
  expectedDosesForDate,
  generateIntervalTimes,
  isMedicationActiveOn,
  normalizeTimeHHMM,
  parseJsonArray,
  parseRecurrenceDays,
  parseScheduleTimes
} from 'src/utils/wellness'

const FREQUENCY_VALUES = MEDICATION_FREQUENCIES.map(item => item.value)
const MANUAL_STATUSES = ['taken', 'skipped', 'snoozed', 'upcoming']
const SNOOZE_OFFSET = 900

export function reminderRange(medicationId) {
  const id = Number(medicationId) * 1000
  return { min: id, max: id + 999 }
}

function normalizeScheduleForm(form) {
  const frequency = FREQUENCY_VALUES.includes(form.frequency) ? form.frequency : 'custom'
  let times = parseScheduleTimes(form.schedule_times ?? form.times ?? '')
  const intervalRaw = Number(form.interval_hours)
  const interval = Number.isFinite(intervalRaw) && intervalRaw > 0 ? Math.min(24, Math.round(intervalRaw)) : null
  if (frequency === 'every_hours' && interval) {
    const start = times[0] || normalizeTimeHHMM(form.interval_start_time) || '08:00'
    if (!times.length || form.auto_generate_times !== false) {
      times = generateIntervalTimes(start, interval)
    }
  }
  if (!times.length) throw new Error('Add at least one reminder time.')
  const weekdaysMode = Boolean(form.weekdays_enabled) || frequency === 'specific_weekdays'
  let days = Array.isArray(form.weekdays) ? form.weekdays.map(Number).filter(day => day >= 0 && day <= 6) : []
  days = [...new Set(days)].sort((a, b) => a - b)
  if (!days.length) days = [1, 2, 3, 4, 5]
  return { frequency, interval, times, weekdaysMode, days }
}

function normalizeMedication(form, existing, scheduleInfo) {
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Medication name is required.')
  const startDate = form.start_date || existing?.start_date || todayISO()
  if (!isValidISO(startDate)) throw new Error('Choose a valid start date.')
  const endDate = form.end_date || null
  if (endDate && !isValidISO(endDate)) throw new Error('Choose a valid end date.')
  if (endDate && endDate < startDate) throw new Error('The end date cannot be before the start date.')
  const activeRaw = form.is_active !== undefined ? form.is_active : existing ? existing.is_active : 1
  return {
    name,
    medication_type: String(form.medication_type ?? existing?.medication_type ?? '').trim(),
    strength: String(form.strength ?? existing?.strength ?? '').trim(),
    dosage_instructions: String(form.dosage_instructions ?? existing?.dosage_instructions ?? '').trim(),
    route: String(form.route ?? existing?.route ?? '').trim(),
    frequency: scheduleInfo.frequency,
    interval_hours: scheduleInfo.interval,
    start_date: startDate,
    end_date: endDate,
    clinician: String(form.clinician ?? existing?.clinician ?? '').trim(),
    notes: String(form.notes ?? existing?.notes ?? '').trim(),
    image_path: String(form.image_path ?? existing?.image_path ?? ''),
    reminder_enabled: form.reminder_enabled === undefined
      ? (existing ? Number(existing.reminder_enabled) : 1)
      : (form.reminder_enabled ? 1 : 0),
    is_active: activeRaw ? 1 : 0
  }
}

export async function listMedications() {
  return medRepo.listMedications()
}

export async function getMedicationWithSchedules(id) {
  const medication = await medRepo.getMedication(id)
  if (!medication) return null
  const schedules = await medRepo.listSchedules(id)
  return {
    ...medication,
    schedules: schedules.map(schedule => ({
      ...schedule,
      recurrence_config_parsed: parseJsonArray(schedule.recurrence_config, [])
    }))
  }
}

export async function getMedicationsWithSchedules() {
  const [medications, schedules] = await Promise.all([medRepo.listMedications(), medRepo.listAllSchedules()])
  const grouped = new Map()
  for (const schedule of schedules) {
    if (!grouped.has(schedule.medication_id)) grouped.set(schedule.medication_id, [])
    grouped.get(schedule.medication_id).push(schedule)
  }
  return medications.map(medication => ({ ...medication, schedules: grouped.get(medication.id) || [] }))
}

export async function syncMedicationReminders(medication, { requestPermission = false } = {}) {
  if (!medication) return
  const { min, max } = reminderRange(medication.id)
  await cancelRecordsInRange('medication', min, max)
  if (Number(medication.is_active) !== 1 || !Number(medication.reminder_enabled)) return
  const today = todayISO()
  if (medication.end_date && medication.end_date < today) return
  if (medication.start_date && medication.start_date > today) return
  const schedules = await medRepo.listSchedules(medication.id)
  if (!schedules.length) return
  const body = medication.dosage_instructions || (medication.strength ? `${medication.strength} scheduled dose` : 'Scheduled medication reminder')
  for (let index = 0; index < schedules.length; index += 1) {
    const schedule = schedules[index]
    if (Number(schedule.is_enabled) === 0) continue
    const time = normalizeTimeHHMM(schedule.reminder_time)
    if (!time) continue
    let days = [null]
    if (schedule.recurrence_type === 'weekdays') {
      days = parseRecurrenceDays(schedule.recurrence_config, [1, 2, 3, 4, 5])
    }
    for (const day of days) {
      const recordId = Number(medication.id) * 1000 + index * 10 + (day === null ? 0 : Number(day))
      await scheduleNotification({
        module: 'medication',
        recordId,
        title: `Medication: ${medication.name}`,
        body,
        at: `1970-01-01T${time}`,
        repeatRule: day === null ? 'daily' : `weekly:${Number(day)}`,
        requestPermission
      })
    }
  }
}

export async function saveMedication(form, { id = null } = {}) {
  const existing = id ? await medRepo.getMedication(id) : null
  if (id && !existing) throw new Error('Medication not found.')
  const scheduleInfo = normalizeScheduleForm(form)
  const payload = normalizeMedication(form, existing, scheduleInfo)
  let medicationId = id
  if (existing) await medRepo.updateMedication(id, payload)
  else medicationId = await medRepo.createMedication(payload)
  const schedules = scheduleInfo.times.map(time => ({
    reminder_time: time,
    recurrence_type: scheduleInfo.weekdaysMode ? 'weekdays' : 'daily',
    recurrence_config: JSON.stringify({ days: scheduleInfo.weekdaysMode ? scheduleInfo.days : [] }),
    is_enabled: 1
  }))
  await medRepo.replaceSchedules(medicationId, schedules)
  const saved = await medRepo.getMedication(medicationId)
  await syncMedicationReminders(saved)
  uiRef().notify(existing ? 'Medication updated' : 'Medication added')
  uiRef().bump()
  return medicationId
}

export async function setMedicationActive(id, active) {
  await medRepo.setMedicationActive(id, active)
  const saved = await medRepo.getMedication(id)
  await syncMedicationReminders(saved)
  uiRef().notify(active ? 'Medication activated' : 'Medication deactivated and reminders cancelled', 'info')
  uiRef().bump()
}

export async function deleteMedication(id) {
  const { min, max } = reminderRange(id)
  await cancelRecordsInRange('medication', min, max)
  await medRepo.deleteMedication(id)
  uiRef().notify('Medication deleted. Intake history stays in your records.', 'info')
  uiRef().bump()
}

export async function recordDose({ medicationId, scheduledDate, scheduledTime, status, notes = '', scheduleId = null } = {}) {
  if (!isValidISO(scheduledDate)) throw new Error('Choose a valid dose date.')
  const time = normalizeTimeHHMM(scheduledTime)
  if (!time) throw new Error('Choose a valid dose time.')
  if (!MANUAL_STATUSES.includes(status)) throw new Error('Choose a valid dose status.')
  const medication = await medRepo.getMedication(medicationId)
  if (!medication) throw new Error('Medication not found.')
  const existing = await medRepo.getIntake(medicationId, scheduledDate, time)
  const takenAt = status === 'taken' ? new Date().toISOString() : null
  const saved = await medRepo.upsertIntake({
    medication_id: medicationId,
    medication_name: medication.name,
    schedule_id: scheduleId ?? existing?.schedule_id ?? null,
    scheduled_date: scheduledDate,
    scheduled_time: time,
    taken_at: takenAt,
    status,
    notes: String(notes || '').trim()
  })
  const changed = !existing
    || existing.status !== saved.status
    || (existing.taken_at || null) !== (saved.taken_at || null)
    || String(existing.notes || '') !== String(saved.notes || '')
  if (existing && changed) {
    await medRepo.createIntakeAudit({
      intake_id: saved.id,
      old_status: existing.status,
      new_status: saved.status,
      old_taken_at: existing.taken_at,
      new_taken_at: saved.taken_at,
      old_notes: existing.notes,
      new_notes: saved.notes
    })
  }
  if (status !== 'snoozed') {
    const schedules = await medRepo.listSchedules(medicationId)
    const index = schedules.findIndex(item => item.reminder_time === time)
    if (index >= 0) {
      await cancelRecord('medication', Number(medicationId) * 1000 + SNOOZE_OFFSET + index)
    }
  }
  const labels = { taken: 'Marked as taken', skipped: 'Marked as skipped', snoozed: 'Reminder snoozed', upcoming: 'Dose reset to upcoming' }
  uiRef().notify(labels[status])
  uiRef().bump()
  return saved
}

export async function snoozeDose({ medicationId, scheduledDate, scheduledTime, minutes = 10 } = {}) {
  const time = normalizeTimeHHMM(scheduledTime)
  if (!time) throw new Error('Choose a valid dose time.')
  const medication = await medRepo.getMedication(medicationId)
  if (!medication) throw new Error('Medication not found.')
  const wait = Math.max(1, Math.min(240, Math.round(Number(minutes) || 10)))
  await recordDose({ medicationId, scheduledDate, scheduledTime: time, status: 'snoozed' })
  const schedules = await medRepo.listSchedules(medicationId)
  const index = schedules.findIndex(item => item.reminder_time === time)
  const slot = index >= 0 ? index : 0
  const when = new Date(Date.now() + wait * 60000)
  await scheduleNotification({
    module: 'medication',
    recordId: Number(medicationId) * 1000 + SNOOZE_OFFSET + slot,
    title: `Snoozed: ${medication.name}`,
    body: medication.dosage_instructions || `Scheduled dose was at ${time}`,
    at: toLocalDateTimeInput(when),
    requestPermission: false
  })
  return wait
}

export async function getMedicationDay(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Choose a valid date.')
  const [medications, schedules, intakes] = await Promise.all([
    medRepo.listMedications(),
    medRepo.listAllSchedules(),
    medRepo.listIntakesByDate(date)
  ])
  const byMedication = new Map()
  for (const schedule of schedules) {
    if (!byMedication.has(schedule.medication_id)) byMedication.set(schedule.medication_id, [])
    byMedication.get(schedule.medication_id).push(schedule)
  }
  const now = new Date()
  const groups = []
  for (const medication of medications) {
    if (!isMedicationActiveOn(medication, date)) continue
    const expected = expectedDosesForDate(medication, byMedication.get(medication.id) || [], date)
    if (!expected.length) continue
    const doses = expected.map(dose => {
      const intake = intakes.find(item => Number(item.medication_id) === Number(medication.id) && item.scheduled_time === dose.time) || null
      return {
        date,
        time: dose.time,
        scheduleId: dose.scheduleId,
        status: deriveDoseStatus({ scheduledDate: date, scheduledTime: dose.time, intake, now }),
        intake,
        notes: intake?.notes || ''
      }
    })
    groups.push({ medication, doses })
  }
  groups.sort((a, b) => (a.doses[0]?.time || '').localeCompare(b.doses[0]?.time || '') || a.medication.name.localeCompare(b.medication.name))
  return groups
}

export async function getUpcomingDoses(date = todayISO(), limit = 6) {
  const out = []
  for (let offset = 0; offset < 8 && out.length < limit; offset += 1) {
    const day = addDays(date, offset)
    const groups = await getMedicationDay(day)
    for (const group of groups) {
      for (const dose of group.doses) {
        if (out.length >= limit) break
        if (offset === 0 && !['upcoming', 'snoozed', 'missed'].includes(dose.status)) continue
        out.push({
          date: day,
          time: dose.time,
          status: dose.status,
          medication: group.medication,
          dose
        })
      }
    }
    if (out.length) break
  }
  return out
}

export async function getIntakeHistory({ medicationId = null, from = '', to = '', limit = 200 } = {}) {
  const endDate = isValidISO(to) ? to : todayISO()
  const startDate = isValidISO(from) ? from : addDays(endDate, -30)
  if (startDate > endDate) throw new Error('The start date cannot be after the end date.')
  const rows = await medRepo.listIntakesInRange(startDate, endDate, medicationId ? Number(medicationId) : null)
  const sorted = [...rows].sort((a, b) => {
    if (a.scheduled_date !== b.scheduled_date) return a.scheduled_date < b.scheduled_date ? 1 : -1
    if (a.scheduled_time !== b.scheduled_time) return a.scheduled_time < b.scheduled_time ? 1 : -1
    return b.id - a.id
  }).slice(0, Math.max(1, Number(limit) || 200))
  const audits = await medRepo.listAuditsForIntakes(sorted.map(row => row.id))
  const auditCounts = new Map()
  for (const audit of audits) auditCounts.set(audit.intake_id, (auditCounts.get(audit.intake_id) || 0) + 1)
  return {
    rows: sorted.map(row => ({ ...row, audit_count: auditCounts.get(row.id) || 0 })),
    startDate,
    endDate
  }
}

export async function getDoseAudits(intakeId) {
  return medRepo.listAuditsForIntake(intakeId)
}

export async function getAdherence({ medicationId = null, days = 30, endDate = todayISO() } = {}) {
  if (!isValidISO(endDate)) throw new Error('Choose a valid end date.')
  const safeDays = Math.max(1, Math.min(180, Number(days) || 30))
  const startDate = addDays(endDate, -(safeDays - 1))
  const [allMedications, schedules, intakes] = await Promise.all([
    medRepo.listMedications(),
    medRepo.listAllSchedules(),
    medRepo.listIntakesInRange(startDate, endDate, medicationId ? Number(medicationId) : null)
  ])
  const medications = medicationId
    ? allMedications.filter(item => Number(item.id) === Number(medicationId))
    : allMedications
  const expected = []
  let cursor = startDate
  for (let guard = 0; guard < 400 && cursor <= endDate; guard += 1) {
    for (const medication of medications) {
      const doses = expectedDosesForDate(medication, schedules, cursor, { includeInactive: true })
      for (const dose of doses) expected.push({ date: cursor, time: dose.time, medicationId: medication.id })
    }
    cursor = addDays(cursor, 1)
  }
  const now = new Date()
  // Per-medication stats match each expected dose to that medication's intakes,
  // so two medications with the same reminder time never mix records.
  const perMedication = medications.map(medication => ({
    medication,
    ...adherenceStats({
      expected: expected.filter(item => Number(item.medicationId) === Number(medication.id)),
      intakes: intakes.filter(item => Number(item.medication_id) === Number(medication.id)),
      now
    })
  }))
  const overall = { total: 0, taken: 0, skipped: 0, missed: 0, snoozed: 0, upcoming: 0 }
  for (const row of perMedication) {
    for (const key of Object.keys(overall)) overall[key] += row[key] || 0
  }
  const settled = overall.taken + overall.skipped + overall.missed
  overall.percent = settled ? Math.round((overall.taken / settled) * 100) : null
  return { ...overall, perMedication, startDate, endDate, days: safeDays }
}
