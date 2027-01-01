// Pure helpers for Batch 4 wellness modules. No database or UI imports here,
// so every calculation can be unit tested directly.
import { addDays, dayOfWeek } from './dates.js'
import { calculateStreaks } from './streaks.js'

export const WORKOUT_INTENSITIES = [
  { value: 'low', label: 'Low' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'high', label: 'High' }
]

export const EXERCISE_TYPES = [
  { value: 'strength', label: 'Strength' },
  { value: 'running', label: 'Running' },
  { value: 'walking', label: 'Walking' },
  { value: 'cycling', label: 'Cycling' },
  { value: 'swimming', label: 'Swimming' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'yoga', label: 'Yoga' },
  { value: 'pilates', label: 'Pilates' },
  { value: 'flexibility', label: 'Flexibility' },
  { value: 'sports', label: 'Sports' },
  { value: 'other', label: 'Other' }
]

export const EXERCISE_FIELDS = {
  strength: ['sets', 'repetitions', 'weight', 'rest_seconds'],
  pilates: ['sets', 'repetitions', 'weight', 'rest_seconds'],
  sports: ['sets', 'repetitions', 'weight', 'rest_seconds'],
  other: ['sets', 'repetitions', 'weight', 'rest_seconds'],
  running: ['distance_km', 'duration_minutes', 'steps', 'heart_rate'],
  walking: ['distance_km', 'duration_minutes', 'steps', 'heart_rate'],
  cycling: ['distance_km', 'duration_minutes', 'steps', 'heart_rate'],
  swimming: ['distance_km', 'duration_minutes', 'steps', 'heart_rate'],
  cardio: ['duration_minutes', 'heart_rate'],
  yoga: ['duration_minutes'],
  flexibility: ['duration_minutes']
}

export function exerciseFieldsFor(type) {
  return EXERCISE_FIELDS[type] || EXERCISE_FIELDS.strength
}

export const WORKOUT_WEEKDAYS = [
  { value: null, label: 'Any day' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 0, label: 'Sunday' }
]

export const MEAL_CATEGORIES = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'morning_snack', label: 'Morning Snack' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'afternoon_snack', label: 'Afternoon Snack' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'evening_snack', label: 'Evening Snack' },
  { value: 'custom', label: 'Custom Meal' }
]

export const MEAL_CATEGORY_MAP = Object.fromEntries(MEAL_CATEGORIES.map(item => [item.value, item.label]))

export const DAY_MEAL_SLOTS = [
  { key: 'breakfast', label: 'Breakfast', categories: ['breakfast'] },
  { key: 'lunch', label: 'Lunch', categories: ['lunch'] },
  { key: 'dinner', label: 'Dinner', categories: ['dinner'] },
  { key: 'snack', label: 'Snacks', categories: ['morning_snack', 'afternoon_snack', 'evening_snack', 'custom'] }
]

export function mealCategoryLabel(value) {
  return MEAL_CATEGORY_MAP[value] || 'Custom Meal'
}

export const MEDICATION_FREQUENCIES = [
  { value: 'once_daily', label: 'Once daily' },
  { value: 'twice_daily', label: 'Twice daily' },
  { value: 'three_times_daily', label: 'Three times daily' },
  { value: 'every_hours', label: 'Every specific number of hours' },
  { value: 'specific_weekdays', label: 'Specific weekdays' },
  { value: 'custom', label: 'Custom schedule' }
]

export const MEDICATION_STATUSES = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'taken', label: 'Taken' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'missed', label: 'Missed' },
  { value: 'snoozed', label: 'Snoozed' }
]

export const SELF_CARE_SCHEDULE_TYPES = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekends', label: 'Weekends' },
  { value: 'selected_weekdays', label: 'Selected weekdays' },
  { value: 'weekly', label: 'One weekday each week' },
  { value: 'custom', label: 'Custom days' }
]

export const SELF_CARE_ICONS = [
  'sparkles', 'heart', 'brain', 'droplets', 'sun', 'moon', 'bed', 'book-open',
  'feather', 'wind', 'leaf', 'smile', 'coffee', 'music', 'footprints', 'timer'
]

export const NUTRITION_FIELDS = ['calories', 'protein', 'carbohydrates', 'fat', 'fiber']

export const WORKOUT_DAYS = [0, 1, 2, 3, 4, 5, 6]

export function parseJsonArray(value, fallback = []) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string' || !value.trim()) return fallback
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : fallback
  } catch {
    return fallback
  }
}

export function normalizeTimeHHMM(value) {
  const text = String(value ?? '').trim()
  const match = text.match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export function parseScheduleTimes(value) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[,;\n\s]+/)
  const clean = new Set()
  for (const item of raw) {
    const normalized = normalizeTimeHHMM(item)
    if (normalized) clean.add(normalized)
  }
  return [...clean].sort()
}

export function generateIntervalTimes(startTime, intervalHours) {
  const start = normalizeTimeHHMM(startTime)
  const interval = Math.floor(Number(intervalHours))
  if (!start || !Number.isFinite(interval) || interval < 1 || interval > 24) return []
  const [hours, minutes] = start.split(':').map(Number)
  const startMinutes = hours * 60 + minutes
  const step = interval * 60
  const times = []
  for (let offset = 0; offset < 24 * 60; offset += step) {
    const total = (startMinutes + offset) % (24 * 60)
    const h = Math.floor(total / 60)
    const m = total % 60
    const label = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    if (!times.includes(label)) times.push(label)
    if (times.length >= 24) break
  }
  return times.sort()
}

export function computeWorkoutDuration({ start_time, end_time, duration_minutes } = {}) {
  const start = normalizeTimeHHMM(start_time)
  const end = normalizeTimeHHMM(end_time)
  if (start && end) {
    const [sh, sm] = start.split(':').map(Number)
    const [eh, em] = end.split(':').map(Number)
    let diff = eh * 60 + em - (sh * 60 + sm)
    if (diff < 0) diff += 24 * 60
    if (diff > 0) return diff
  }
  const explicit = Number(duration_minutes)
  if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit)
  return 0
}

export function normalizeNullableNumber(value) {
  if (value === '' || value === null || value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function round1(value) {
  return Math.round(value * 10) / 10
}

// Scales per-serving nutrition to an actual quantity. Unknown values stay null.
export function scaleNutrition(nutrition = {}, quantity = 1, baseQuantity = 1) {
  const qty = normalizeNullableNumber(quantity)
  const base = normalizeNullableNumber(baseQuantity)
  const safeQty = qty === null ? 0 : Math.max(0, qty)
  const factor = base !== null && base > 0 ? safeQty / base : 1
  const result = {}
  for (const field of NUTRITION_FIELDS) {
    const value = normalizeNullableNumber(nutrition[field])
    result[field] = value === null ? null : round1(value * factor)
  }
  return result
}

export function sumNutrition(entries = []) {
  const totals = {}
  const unknown = {}
  for (const field of NUTRITION_FIELDS) {
    let sum = 0
    let known = 0
    for (const entry of entries) {
      const value = normalizeNullableNumber(entry?.[field])
      if (value === null) continue
      sum += value
      known += 1
    }
    totals[field] = round1(sum)
    unknown[field] = entries.length > 0 && known === 0
  }
  return { ...totals, count: entries.length, unknown }
}

export function workoutSummary(sessions = [], { start = null, end = null } = {}) {
  const completed = sessions.filter(session => (session.status || 'completed') === 'completed')
  const within = completed.filter(session => {
    if (start && session.workout_date < start) return false
    if (end && session.workout_date > end) return false
    return true
  })
  const byCategory = {}
  const byDate = {}
  let totalMinutes = 0
  for (const session of within) {
    const minutes = Math.max(0, Number(session.duration_minutes) || 0)
    totalMinutes += minutes
    const category = session.category_name || session.category_id || 'Uncategorized'
    byCategory[category] = (byCategory[category] || 0) + minutes
    byDate[session.workout_date] = (byDate[session.workout_date] || 0) + minutes
  }
  return { count: within.length, totalMinutes, byCategory, byDate, sessions: within }
}

export function workoutStreak(dates = [], today) {
  const clean = [...new Set(dates.filter(Boolean))].sort()
  return calculateStreaks(clean, today).current
}

// Personal records only come from complete values (positive numbers with a date).
export function personalRecords(sessions = []) {
  const best = new Map()
  const consider = (exercise, metric, label, value, unit, date, lowerIsBetter = false) => {
    const numeric = normalizeNullableNumber(value)
    if (numeric === null || numeric <= 0) return
    const key = `${exercise.toLowerCase()}|${metric}`
    const current = best.get(key)
    if (!current || (lowerIsBetter ? numeric < current.value : numeric > current.value)) {
      best.set(key, { exercise, metric, label, value: round1(numeric), unit, date: date || '' })
    }
  }
  for (const session of sessions) {
    const date = session.workout_date || ''
    for (const exercise of session.exercises || []) {
      const name = String(exercise.exercise_name || '').trim()
      if (!name) continue
      consider(name, 'weight', 'Heaviest weight', exercise.weight, 'kg', date)
      consider(name, 'reps', 'Most repetitions', exercise.repetitions, 'reps', date)
      consider(name, 'distance', 'Longest distance', exercise.distance_km, 'km', date)
      consider(name, 'duration', 'Longest duration', exercise.duration_minutes, 'min', date)
      const distance = normalizeNullableNumber(exercise.distance_km)
      const duration = normalizeNullableNumber(exercise.duration_minutes)
      if (distance && duration) {
        consider(name, 'pace', 'Best pace', duration / distance, 'min/km', date, true)
      }
    }
  }
  return [...best.values()].sort((a, b) => a.exercise.localeCompare(b.exercise) || a.metric.localeCompare(b.metric))
}

export function favoriteExercises(sessions = [], limit = 5) {
  const counts = new Map()
  for (const session of sessions) {
    for (const exercise of session.exercises || []) {
      const name = String(exercise.exercise_name || '').trim()
      if (!name) continue
      counts.set(name, (counts.get(name) || 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
}

function normalizeIngredientName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

// Extracts ingredients from planned meals and combines the same item and unit.
export function aggregateShoppingItems(plans = []) {
  const combined = new Map()
  const add = (name, quantity, unit) => {
    const cleanName = String(name ?? '').trim().replace(/\s+/g, ' ')
    if (!cleanName) return
    const cleanUnit = String(unit ?? '').trim().toLowerCase()
    const key = `${normalizeIngredientName(cleanName)}|${cleanUnit}`
    const qty = Number(quantity)
    const entry = combined.get(key) || { name: cleanName, unit: String(unit ?? '').trim(), quantity: 0, occurrences: 0 }
    entry.occurrences += 1
    if (Number.isFinite(qty) && qty > 0) entry.quantity = round1(entry.quantity + qty)
    combined.set(key, entry)
  }
  for (const plan of plans) {
    const items = Array.isArray(plan.items) ? plan.items : []
    if (items.length) {
      for (const item of items) add(item.food_name, item.quantity, item.serving_unit)
      continue
    }
    const lines = String(plan.ingredients || '')
      .split(/[\n;,]+/)
      .map(line => line.trim())
      .filter(Boolean)
    for (const line of lines) add(line, null, '')
  }
  return [...combined.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function isMedicationInCourse(medication, dateISO) {
  if (!medication || !dateISO) return false
  if (medication.start_date && dateISO < medication.start_date) return false
  if (medication.end_date && dateISO > medication.end_date) return false
  return true
}

export function isMedicationActiveOn(medication, dateISO) {
  if (!medication || !dateISO) return false
  if (Number(medication.is_active) !== 1) return false
  return isMedicationInCourse(medication, dateISO)
}

// Reads weekday numbers from a recurrence config stored as [1,2] or {"days":[1,2]}.
export function parseRecurrenceDays(value, fallback = [1, 2, 3, 4, 5]) {
  let parsed = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      parsed = null
    }
  }
  let days = []
  if (Array.isArray(parsed)) days = parsed
  else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.days)) days = parsed.days
  const clean = [...new Set(days.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))]
  return clean.length ? clean : [...fallback]
}

export function isScheduleOnDay(schedule, dateISO) {
  if (!schedule || Number(schedule.is_enabled) === 0) return false
  if (schedule.recurrence_type !== 'weekdays') return true
  const days = parseRecurrenceDays(schedule.recurrence_config, [1, 2, 3, 4, 5])
  return days.includes(dayOfWeek(dateISO))
}

export function expectedDosesForDate(medication, schedules = [], dateISO, { includeInactive = false } = {}) {
  if (includeInactive) {
    if (!isMedicationInCourse(medication, dateISO)) return []
  } else if (!isMedicationActiveOn(medication, dateISO)) {
    return []
  }
  const doses = []
  for (const schedule of schedules) {
    if (Number(schedule.medication_id) !== Number(medication.id)) continue
    if (!isScheduleOnDay(schedule, dateISO)) continue
    const time = normalizeTimeHHMM(schedule.reminder_time)
    if (!time) continue
    doses.push({ scheduleId: schedule.id, time })
  }
  return doses.sort((a, b) => a.time.localeCompare(b.time))
}

export function doseTimeKey(dateISO, timeHHMM) {
  return `${dateISO}T${normalizeTimeHHMM(timeHHMM) || String(timeHHMM || '').slice(0, 5)}`
}

export function deriveDoseStatus({ scheduledDate, scheduledTime, intake = null, now = new Date() }) {
  const recorded = intake?.status
  if (recorded && ['taken', 'skipped', 'snoozed'].includes(recorded)) return recorded
  const when = new Date(`${scheduledDate}T${normalizeTimeHHMM(scheduledTime) || '00:00'}:00`)
  if (Number.isNaN(when.getTime())) return 'upcoming'
  return when.getTime() <= now.getTime() ? 'missed' : 'upcoming'
}

export function adherenceStats({ expected = [], intakes = [], now = new Date() } = {}) {
  const intakeMap = new Map()
  for (const intake of intakes) {
    intakeMap.set(doseTimeKey(intake.scheduled_date, intake.scheduled_time), intake)
  }
  const totals = { total: 0, taken: 0, skipped: 0, missed: 0, snoozed: 0, upcoming: 0 }
  for (const dose of expected) {
    const intake = intakeMap.get(doseTimeKey(dose.date, dose.time)) || null
    const status = deriveDoseStatus({ scheduledDate: dose.date, scheduledTime: dose.time, intake, now })
    totals.total += 1
    if (totals[status] !== undefined) totals[status] += 1
  }
  const settled = totals.taken + totals.skipped + totals.missed
  return { ...totals, percent: settled ? Math.round((totals.taken / settled) * 100) : null }
}

export function routineScheduledOn(routine, dateISO) {
  if (!routine || !dateISO || Number(routine.is_archived) === 1) return false
  const type = routine.schedule_type || 'daily'
  const day = dayOfWeek(dateISO)
  if (type === 'daily') return true
  if (type === 'weekdays') return day >= 1 && day <= 5
  if (type === 'weekends') return day === 0 || day === 6
  if (type === 'weekly') return Number(routine.schedule_weekday) === day
  const days = parseJsonArray(routine.schedule_days, []).map(Number).filter(value => value >= 0 && value <= 6)
  if (!days.length) return false
  return days.includes(day)
}

export function routineConsistency(routines = [], completions = [], startDate, endDate) {
  const routinesById = new Map(routines.map(routine => [Number(routine.id), routine]))
  const byRoutineDate = new Map()
  for (const completion of completions) {
    const key = `${completion.routine_id}|${completion.log_date}`
    if (!byRoutineDate.has(key)) byRoutineDate.set(key, new Set())
    byRoutineDate.get(key).add(completion.routine_item_id ?? completion.item_name)
  }
  const days = []
  let cursor = startDate
  let guard = 0
  let totalExpected = 0
  let totalDone = 0
  while (cursor <= endDate && guard < 400) {
    let expected = 0
    let done = 0
    for (const routine of routines) {
      if (!routineScheduledOn(routine, cursor)) continue
      const itemIds = Array.isArray(routine.itemIds) ? routine.itemIds : []
      expected += itemIds.length
      const set = byRoutineDate.get(`${routine.id}|${cursor}`)
      if (set && itemIds.length) {
        for (const id of itemIds) if (set.has(id)) done += 1
      }
    }
    totalExpected += expected
    totalDone += done
    days.push({ date: cursor, expected, done, percent: expected ? Math.round((done / expected) * 100) : 0 })
    cursor = addDays(cursor, 1)
    guard += 1
  }
  return { days, totalExpected, totalDone, percent: totalExpected ? Math.round((totalDone / totalExpected) * 100) : 0 }
}

export function routineStreak(routine, completionDates = [], today) {
  if (!routine || !today) return 0
  const done = new Set(completionDates.filter(Boolean))
  let streak = 0
  let cursor = today
  for (let i = 0; i < 366; i += 1) {
    if (routineScheduledOn(routine, cursor)) {
      if (done.has(cursor)) streak += 1
      else if (cursor !== today) break
    }
    cursor = addDays(cursor, -1)
  }
  return streak
}

export function selfCareTimeTotal(completions = []) {
  return completions.reduce((total, item) => {
    const value = Number(item.actual_duration) || 0
    return item.status === 'skipped' ? total : total + Math.max(0, value)
  }, 0)
}

export function frequentActivities(completions = [], limit = 5) {
  const counts = new Map()
  for (const item of completions) {
    if (item.status === 'skipped') continue
    const name = String(item.item_name || '').trim()
    if (!name) continue
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
}

export function nutritionSeriesByDate(entries = [], startDate, endDate) {
  const map = new Map()
  for (const entry of entries) {
    const date = String(entry.consumed_at || '').slice(0, 10)
    if (!date) continue
    if (startDate && date < startDate) continue
    if (endDate && date > endDate) continue
    if (!map.has(date)) map.set(date, [])
    map.get(date).push(entry)
  }
  const days = []
  let cursor = startDate
  let guard = 0
  while (cursor <= endDate && guard < 400) {
    const dayEntries = map.get(cursor) || []
    const totals = sumNutrition(dayEntries)
    days.push({ date: cursor, entries: dayEntries.length, ...totals })
    cursor = addDays(cursor, 1)
    guard += 1
  }
  return days
}
