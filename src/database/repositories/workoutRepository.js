import { insert, query, run, transaction } from 'src/database/connection'
import { nowISO, placeholders, updateById } from './helpers'

const SESSION_COLUMNS = [
  'name', 'category_id', 'workout_date', 'start_time', 'end_time', 'duration_minutes', 'intensity',
  'description', 'notes', 'mood', 'photo_path', 'status', 'task_id', 'journal_entry_id', 'habit_id'
]
const EXERCISE_COLUMNS = [
  'exercise_name', 'exercise_type', 'sets', 'repetitions', 'weight', 'distance_km',
  'duration_minutes', 'rest_seconds', 'steps', 'heart_rate', 'notes', 'position'
]
const ROUTINE_COLUMNS = ['name', 'description', 'category_id', 'weekday', 'is_active']
const ROUTINE_EXERCISE_COLUMNS = [
  'exercise_name', 'exercise_type', 'configuration', 'sets', 'repetitions', 'weight',
  'distance_km', 'duration_minutes', 'rest_seconds', 'notes', 'position'
]

export async function listWorkoutCategories() {
  return query('SELECT * FROM workout_categories ORDER BY is_default DESC, name ASC')
}

export async function createWorkoutCategory({ name, color = '#D8D3D6' }) {
  const clean = String(name || '').trim()
  if (!clean) throw new Error('Category name is required.')
  const existing = await query('SELECT * FROM workout_categories WHERE LOWER(name) = LOWER(?)', [clean])
  if (existing.length) return existing[0]
  const now = nowISO()
  const id = await insert(
    'INSERT INTO workout_categories (name, color, is_default, created_at, updated_at) VALUES (?, ?, 0, ?, ?)',
    [clean, color, now, now]
  )
  return getWorkoutCategory(id)
}

export async function getWorkoutCategory(id) {
  const rows = await query('SELECT * FROM workout_categories WHERE id = ?', [id])
  return rows[0] || null
}

export async function listWorkoutSessions({ startDate = null, endDate = null, limit = 500 } = {}) {
  const where = []
  const values = []
  if (startDate) {
    where.push('s.workout_date >= ?')
    values.push(startDate)
  }
  if (endDate) {
    where.push('s.workout_date <= ?')
    values.push(endDate)
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  values.push(Math.max(1, Number(limit) || 500))
  return query(
    `SELECT s.*, c.name AS category_name, c.color AS category_color
     FROM workout_sessions s
     LEFT JOIN workout_categories c ON c.id = s.category_id
     ${clause}
     ORDER BY s.workout_date DESC, s.start_time DESC, s.id DESC
     LIMIT ?`,
    values
  )
}

export async function getWorkoutSession(id) {
  const rows = await query(
    `SELECT s.*, c.name AS category_name, c.color AS category_color
     FROM workout_sessions s
     LEFT JOIN workout_categories c ON c.id = s.category_id
     WHERE s.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function listExercisesForSession(sessionId) {
  return query('SELECT * FROM workout_exercises WHERE workout_session_id = ? ORDER BY position ASC, id ASC', [sessionId])
}

export async function listExercisesForSessions(sessionIds = []) {
  if (!sessionIds.length) return []
  return query(
    `SELECT * FROM workout_exercises WHERE workout_session_id IN (${placeholders(sessionIds.length)})
     ORDER BY workout_session_id ASC, position ASC, id ASC`,
    sessionIds
  )
}

async function replaceExercises(sessionId, exercises = []) {
  await run('DELETE FROM workout_exercises WHERE workout_session_id = ?', [sessionId])
  const now = nowISO()
  let position = 0
  for (const exercise of exercises) {
    const name = String(exercise.exercise_name || '').trim()
    if (!name) continue
    await insert(
      `INSERT INTO workout_exercises (
        workout_session_id, exercise_name, exercise_type, sets, repetitions, weight, distance_km,
        duration_minutes, rest_seconds, steps, heart_rate, notes, position, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId, name, exercise.exercise_type || 'strength',
        exercise.sets ?? null, exercise.repetitions ?? null, exercise.weight ?? null,
        exercise.distance_km ?? null, exercise.duration_minutes ?? null, exercise.rest_seconds ?? null,
        exercise.steps ?? null, exercise.heart_rate ?? null, String(exercise.notes || '').trim(),
        position, now, now
      ]
    )
    position += 1
  }
}

export async function createWorkoutSession(data, exercises = []) {
  return transaction(async () => {
    const now = nowISO()
    const id = await insert(
      `INSERT INTO workout_sessions (
        name, category_id, workout_date, start_time, end_time, duration_minutes, intensity, description,
        notes, mood, photo_path, status, task_id, journal_entry_id, habit_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.name, data.category_id ?? null, data.workout_date, data.start_time ?? null, data.end_time ?? null,
        Number(data.duration_minutes) || 0, data.intensity || 'moderate', data.description ?? '',
        data.notes ?? '', data.mood ?? null, data.photo_path ?? '', data.status || 'completed',
        data.task_id ?? null, data.journal_entry_id ?? null, data.habit_id ?? null, now, now
      ]
    )
    await replaceExercises(id, exercises)
    return id
  })
}

export async function updateWorkoutSession(id, data, exercises) {
  return transaction(async () => {
    await updateById('workout_sessions', SESSION_COLUMNS, id, data)
    if (Array.isArray(exercises)) await replaceExercises(id, exercises)
  })
}

export async function deleteWorkoutSession(id) {
  await run('DELETE FROM workout_sessions WHERE id = ?', [id])
}

export async function listWorkoutRoutines({ includeInactive = false } = {}) {
  const clause = includeInactive ? '' : 'WHERE r.is_active = 1'
  return query(
    `SELECT r.*, c.name AS category_name, c.color AS category_color
     FROM workout_routines r
     LEFT JOIN workout_categories c ON c.id = r.category_id
     ${clause}
     ORDER BY r.weekday IS NULL, r.weekday ASC, r.name ASC`,
    []
  )
}

export async function getWorkoutRoutine(id) {
  const rows = await query(
    `SELECT r.*, c.name AS category_name, c.color AS category_color
     FROM workout_routines r
     LEFT JOIN workout_categories c ON c.id = r.category_id
     WHERE r.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function listRoutineExercises(routineId) {
  return query('SELECT * FROM workout_routine_exercises WHERE routine_id = ? ORDER BY position ASC, id ASC', [routineId])
}

export async function listExercisesForRoutines(routineIds = []) {
  if (!routineIds.length) return []
  return query(
    `SELECT * FROM workout_routine_exercises WHERE routine_id IN (${placeholders(routineIds.length)})
     ORDER BY routine_id ASC, position ASC, id ASC`,
    routineIds
  )
}

async function replaceRoutineExercises(routineId, exercises = []) {
  await run('DELETE FROM workout_routine_exercises WHERE routine_id = ?', [routineId])
  const now = nowISO()
  let position = 0
  for (const exercise of exercises) {
    const name = String(exercise.exercise_name || '').trim()
    if (!name) continue
    await insert(
      `INSERT INTO workout_routine_exercises (
        routine_id, exercise_name, exercise_type, configuration, sets, repetitions, weight,
        distance_km, duration_minutes, rest_seconds, notes, position, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        routineId, name, exercise.exercise_type || 'strength', exercise.configuration || '{}',
        exercise.sets ?? null, exercise.repetitions ?? null, exercise.weight ?? null,
        exercise.distance_km ?? null, exercise.duration_minutes ?? null, exercise.rest_seconds ?? null,
        String(exercise.notes || '').trim(), position, now, now
      ]
    )
    position += 1
  }
}

export async function createWorkoutRoutine(data, exercises = []) {
  return transaction(async () => {
    const now = nowISO()
    const id = await insert(
      `INSERT INTO workout_routines (name, description, category_id, weekday, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      [data.name, data.description ?? '', data.category_id ?? null, data.weekday ?? null, now, now]
    )
    await replaceRoutineExercises(id, exercises)
    return id
  })
}

export async function updateWorkoutRoutine(id, data, exercises) {
  return transaction(async () => {
    await updateById('workout_routines', ROUTINE_COLUMNS, id, data)
    if (Array.isArray(exercises)) await replaceRoutineExercises(id, exercises)
  })
}

export async function deleteWorkoutRoutine(id) {
  await run('DELETE FROM workout_routines WHERE id = ?', [id])
}

export async function duplicateWorkoutRoutine(id) {
  return transaction(async () => {
    const routine = await getWorkoutRoutine(id)
    if (!routine) throw new Error('Routine not found.')
    const exercises = await listRoutineExercises(id)
    return createWorkoutRoutine(
      {
        name: `${routine.name} (copy)`,
        description: routine.description,
        category_id: routine.category_id,
        weekday: routine.weekday
      },
      exercises.map(item => ({ ...item, configuration: item.configuration || '{}' }))
    )
  })
}

export async function setRoutineActive(id, active) {
  await updateById('workout_routines', ['is_active'], id, { is_active: active ? 1 : 0 })
}
