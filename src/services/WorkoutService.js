import * as workoutRepo from 'src/database/repositories/workoutRepository'
import { getTaskByIdempotencyKey } from 'src/database/repositories/taskRepository'
import { listProtectionUsage } from 'src/database/repositories/gamificationRepository'
import { saveTask } from 'src/services/TaskService'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { ensureHabitCompletion, settingsRef, uiRef } from 'src/services/wellnessShared'
import { addDays, datesInRange, endOfMonth, isValidISO, startOfMonth, startOfWeek, todayISO } from 'src/utils/dates'
import {
  computeWorkoutDuration,
  favoriteExercises,
  normalizeNullableNumber,
  personalRecords,
  workoutStreak,
  workoutSummary
} from 'src/utils/wellness'

function normalizeExercise(exercise) {
  const type = String(exercise.exercise_type || 'strength')
  return {
    exercise_name: String(exercise.exercise_name || '').trim(),
    exercise_type: type,
    sets: normalizeNullableNumber(exercise.sets),
    repetitions: normalizeNullableNumber(exercise.repetitions),
    weight: normalizeNullableNumber(exercise.weight),
    distance_km: normalizeNullableNumber(exercise.distance_km),
    duration_minutes: normalizeNullableNumber(exercise.duration_minutes),
    rest_seconds: normalizeNullableNumber(exercise.rest_seconds),
    steps: normalizeNullableNumber(exercise.steps),
    heart_rate: normalizeNullableNumber(exercise.heart_rate),
    notes: String(exercise.notes || '').trim()
  }
}

function buildWorkoutData(form, existing = null) {
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Workout name is required.')
  const workoutDate = form.workout_date || existing?.workout_date
  if (!isValidISO(workoutDate)) throw new Error('Choose a valid workout date.')
  const intensity = ['low', 'moderate', 'high'].includes(form.intensity) ? form.intensity : 'moderate'
  const duration = computeWorkoutDuration({
    start_time: form.start_time,
    end_time: form.end_time,
    duration_minutes: form.duration_minutes ?? existing?.duration_minutes
  })
  const requestedStatus = ['in_progress', 'completed', 'cancelled'].includes(form.status) ? form.status : null
  const status = existing?.status === 'completed' && !requestedStatus
    ? 'completed'
    : (requestedStatus || existing?.status || 'completed')
  return {
    name,
    category_id: form.category_id ? Number(form.category_id) : null,
    workout_date: workoutDate,
    start_time: form.start_time || null,
    end_time: form.end_time || null,
    duration_minutes: duration,
    intensity,
    description: String(form.description ?? existing?.description ?? '').trim(),
    notes: String(form.notes ?? existing?.notes ?? '').trim(),
    mood: form.mood || null,
    photo_path: String(form.photo_path ?? existing?.photo_path ?? ''),
    status,
    task_id: existing?.task_id ?? form.task_id ?? null,
    journal_entry_id: form.journal_entry_id ? Number(form.journal_entry_id) : (existing?.journal_entry_id ?? null),
    habit_id: form.habit_id ? Number(form.habit_id) : (existing?.habit_id ?? null)
  }
}

export async function getWorkoutCategories() {
  return workoutRepo.listWorkoutCategories()
}

export async function saveWorkoutCategory(name, color = '#D8D3D6') {
  const category = await workoutRepo.createWorkoutCategory({ name, color })
  uiRef().bump()
  return category
}

export async function saveWorkout(form, { id = null } = {}) {
  const existing = id ? await workoutRepo.getWorkoutSession(id) : null
  if (id && !existing) throw new Error('Workout not found.')
  const payload = buildWorkoutData(form, existing)
  const exercises = Array.isArray(form.exercises)
    ? form.exercises.map(normalizeExercise).filter(item => item.exercise_name)
    : undefined
  if (!exercises || !exercises.length) throw new Error('Add at least one exercise to this workout.')

  let workoutId = id
  if (existing) await workoutRepo.updateWorkoutSession(id, payload, exercises)
  else workoutId = await workoutRepo.createWorkoutSession(payload, exercises)

  if (payload.status === 'completed' && payload.habit_id) {
    await ensureHabitCompletion(payload.habit_id, payload.workout_date)
  }
  await syncWorkoutActivity(workoutId, payload)
  uiRef().notify(existing ? 'Workout updated' : 'Workout saved')
  uiRef().bump()
  return workoutId
}

async function syncWorkoutActivity(workoutId, session) {
  if (!workoutId || !session) return
  if (session.status === 'completed') {
    await trackActivity({
      activityType: 'workout_completed',
      sourceType: 'workout',
      sourceId: workoutId,
      title: `Workout: ${session.name || 'Workout'} · ${session.workout_date || ''}`
    })
    await evaluateAchievements()
  } else {
    await revokeActivity({
      activityType: 'workout_completed',
      sourceType: 'workout',
      sourceId: workoutId
    })
  }
}

export async function getWorkoutWithExercises(id) {
  const session = await workoutRepo.getWorkoutSession(id)
  if (!session) return null
  return { ...session, exercises: await workoutRepo.listExercisesForSession(id) }
}

export async function deleteWorkout(id) {
  await revokeActivity({
    activityType: 'workout_completed',
    sourceType: 'workout',
    sourceId: id
  })
  await workoutRepo.deleteWorkoutSession(id)
  uiRef().notify('Workout deleted', 'info')
  uiRef().bump()
}

export async function completeWorkout(id) {
  const session = await workoutRepo.getWorkoutSession(id)
  if (!session) throw new Error('Workout not found.')
  if (session.status === 'completed') return session
  await workoutRepo.updateWorkoutSession(id, { status: 'completed' })
  if (session.habit_id) await ensureHabitCompletion(session.habit_id, session.workout_date)
  await syncWorkoutActivity(id, { ...session, status: 'completed' })
  uiRef().notify('Workout completed')
  uiRef().bump()
  return workoutRepo.getWorkoutSession(id)
}

export async function listWorkoutHistory({ term = '', categoryId = '', from = '', to = '' } = {}) {
  const sessions = await workoutRepo.listWorkoutSessions({ startDate: from || null, endDate: to || null, limit: 400 })
  const exercises = await workoutRepo.listExercisesForSessions(sessions.map(item => item.id))
  const grouped = new Map()
  for (const exercise of exercises) {
    if (!grouped.has(exercise.workout_session_id)) grouped.set(exercise.workout_session_id, [])
    grouped.get(exercise.workout_session_id).push(exercise)
  }
  const withExercises = sessions.map(session => ({ ...session, exercises: grouped.get(session.id) || [] }))
  const search = String(term || '').trim().toLowerCase()
  return withExercises.filter(session => {
    if (categoryId && Number(session.category_id) !== Number(categoryId)) return false
    if (!search) return true
    if (String(session.name || '').toLowerCase().includes(search)) return true
    if (String(session.category_name || '').toLowerCase().includes(search)) return true
    return (session.exercises || []).some(item => String(item.exercise_name || '').toLowerCase().includes(search))
  })
}

export async function getWorkoutRoutinesWithExercises() {
  const routines = await workoutRepo.listWorkoutRoutines()
  const exercises = await workoutRepo.listExercisesForRoutines(routines.map(item => item.id))
  const grouped = new Map()
  for (const exercise of exercises) {
    if (!grouped.has(exercise.routine_id)) grouped.set(exercise.routine_id, [])
    grouped.get(exercise.routine_id).push(exercise)
  }
  return routines.map(routine => ({ ...routine, exercises: grouped.get(routine.id) || [] }))
}

export async function saveWorkoutRoutine(form, { id = null } = {}) {
  const existing = id ? await workoutRepo.getWorkoutRoutine(id) : null
  if (id && !existing) throw new Error('Routine not found.')
  const name = String(form.name || '').trim()
  if (!name) throw new Error('Routine name is required.')
  const weekday = form.weekday === '' || form.weekday === null || form.weekday === undefined ? null : Number(form.weekday)
  if (weekday !== null && (Number.isNaN(weekday) || weekday < 0 || weekday > 6)) throw new Error('Choose a valid weekday.')
  const exercises = Array.isArray(form.exercises)
    ? form.exercises.map(item => ({ ...normalizeExercise(item), configuration: '{}' })).filter(item => item.exercise_name)
    : []
  if (!exercises.length) throw new Error('Add at least one exercise to the routine.')
  const payload = {
    name,
    description: String(form.description || '').trim(),
    category_id: form.category_id ? Number(form.category_id) : null,
    weekday
  }
  let routineId = id
  if (existing) await workoutRepo.updateWorkoutRoutine(id, payload, exercises)
  else routineId = await workoutRepo.createWorkoutRoutine(payload, exercises)
  uiRef().notify(existing ? 'Routine updated' : 'Routine created')
  uiRef().bump()
  return routineId
}

export async function deleteWorkoutRoutine(id) {
  await workoutRepo.deleteWorkoutRoutine(id)
  uiRef().notify('Routine deleted', 'info')
  uiRef().bump()
}

export async function duplicateWorkoutRoutine(id) {
  const copyId = await workoutRepo.duplicateWorkoutRoutine(id)
  uiRef().notify('Routine duplicated')
  uiRef().bump()
  return copyId
}

// Starting a routine creates an in-progress session. It is never auto-completed.
export async function startWorkoutFromRoutine(routineId, date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Choose a valid workout date.')
  const routine = await workoutRepo.getWorkoutRoutine(routineId)
  if (!routine) throw new Error('Routine not found.')
  const exercises = await workoutRepo.listRoutineExercises(routineId)
  if (!exercises.length) throw new Error('Add exercises to this routine first.')
  const sessionId = await workoutRepo.createWorkoutSession(
    {
      name: routine.name,
      category_id: routine.category_id,
      workout_date: date,
      start_time: null,
      end_time: null,
      duration_minutes: 0,
      intensity: 'moderate',
      description: routine.description,
      status: 'in_progress'
    },
    exercises
  )
  uiRef().notify('Workout started. Finish it when you are ready.')
  uiRef().bump()
  return sessionId
}

export async function getWorkoutDashboard(date = todayISO()) {
  const settings = settingsRef()
  const weekStart = startOfWeek(date, settings.weekStart)
  const weekEnd = addDays(weekStart, 6)
  const monthStart = startOfMonth(date)
  const monthEnd = endOfMonth(date)
  const sessions = await workoutRepo.listWorkoutSessions({ limit: 600 })
  const exercises = await workoutRepo.listExercisesForSessions(sessions.map(item => item.id))
  const grouped = new Map()
  for (const exercise of exercises) {
    if (!grouped.has(exercise.workout_session_id)) grouped.set(exercise.workout_session_id, [])
    grouped.get(exercise.workout_session_id).push(exercise)
  }
  const withExercises = sessions.map(session => ({ ...session, exercises: grouped.get(session.id) || [] }))
  const week = workoutSummary(withExercises, { start: weekStart, end: weekEnd })
  const month = workoutSummary(withExercises, { start: monthStart, end: monthEnd })
  const completed = withExercises.filter(session => session.status === 'completed')
  let protectedDates = []
  try {
    const usage = await listProtectionUsage()
    protectedDates = usage
      .filter(row => row.streak_type === 'workout' && row.streak_key === 'workout')
      .map(row => row.protected_date)
  } catch {
    protectedDates = []
  }
  const streak = workoutStreak([...completed.map(session => session.workout_date), ...protectedDates], date)
  return {
    date,
    todaySessions: withExercises.filter(session => session.workout_date === date && session.status !== 'cancelled'),
    inProgress: withExercises.filter(session => session.status === 'in_progress'),
    weekStart,
    weekEnd,
    week,
    month,
    streak,
    weeklySeries: datesInRange(weekStart, weekEnd).map(day => ({
      date: day,
      minutes: week.byDate[day] || 0
    })),
    recent: completed.slice(0, 5),
    personalRecords: personalRecords(completed).slice(0, 8),
    favorites: favoriteExercises(completed)
  }
}

export async function createWorkoutTask(sessionId) {
  const session = await workoutRepo.getWorkoutSession(sessionId)
  if (!session) throw new Error('Workout not found.')
  const key = `wellness:workout:${sessionId}`
  const existing = await getTaskByIdempotencyKey(key)
  const taskId = await saveTask(
    {
      title: existing ? existing.title : `Workout: ${session.name}`,
      description: session.description || session.notes || '',
      due_date: existing?.due_date || session.workout_date,
      start_time: session.start_time || null,
      category: 'Health',
      status: 'pending',
      notes: 'Created from Workout Tracker'
    },
    { id: existing?.id ?? null, idempotencyKey: key, dedupeWindowMs: 0 }
  )
  if (Number(session.task_id) !== Number(taskId)) {
    await workoutRepo.updateWorkoutSession(sessionId, { task_id: taskId })
  }
  uiRef().notify(existing ? 'Task already exists' : 'Task created')
  return taskId
}
