import * as workoutRepo from 'src/database/repositories/workoutRepository'
import * as mealRepo from 'src/database/repositories/mealPlanRepository'
import * as medRepo from 'src/database/repositories/medicationRepository'
import * as scRepo from 'src/database/repositories/selfCareRepository'
import { getWorkoutDashboard } from 'src/services/WorkoutService'
import { listMealsForDate } from 'src/services/MealPlanService'
import { getDayDiary, getNutritionTargets } from 'src/services/FoodDiaryService'
import { getMedicationDay, getUpcomingDoses } from 'src/services/MedicationService'
import { getSelfCareDay } from 'src/services/SelfCareService'
import { addDays, combineDateTime, isValidISO, todayISO } from 'src/utils/dates'
import { expectedDosesForDate, routineScheduledOn } from 'src/utils/wellness'

export async function getWellnessDashboard(date = todayISO()) {
  if (!isValidISO(date)) throw new Error('Choose a valid date.')
  const [workout, meals, diary, medicationGroups, upcomingDoses, selfCare, targets] = await Promise.all([
    getWorkoutDashboard(date),
    listMealsForDate(date),
    getDayDiary(date),
    getMedicationDay(date),
    getUpcomingDoses(date),
    getSelfCareDay(date),
    getNutritionTargets()
  ])
  const medicationDoses = medicationGroups.flatMap(group => group.doses.map(dose => ({
    ...dose,
    medication: group.medication
  })))
  return {
    date,
    workout,
    meals,
    diary,
    nutritionTargets: targets,
    medication: {
      groups: medicationGroups,
      doses: medicationDoses,
      taken: medicationDoses.filter(dose => dose.status === 'taken').length,
      total: medicationDoses.length,
      upcoming: upcomingDoses
    },
    selfCare,
    summary: {
      mealCount: meals.length,
      calories: diary.totals.unknown.calories ? null : diary.totals.calories,
      foodEntries: diary.entries.length
    }
  }
}

// Builds calendar entries for all wellness modules from saved records only.
export async function getWellnessCalendarItems(rangeStart, rangeEnd) {
  if (!rangeStart || !rangeEnd || rangeStart > rangeEnd) return []
  const items = []
  const [sessions, plans, medications, schedules, routines] = await Promise.all([
    workoutRepo.listWorkoutSessions({ startDate: rangeStart, endDate: rangeEnd, limit: 400 }),
    mealRepo.listMealPlansInRange(rangeStart, rangeEnd),
    medRepo.listMedications(),
    medRepo.listAllSchedules(),
    scRepo.listRoutines({ includeArchived: false })
  ])

  for (const session of sessions) {
    if (session.status === 'cancelled') continue
    const startAt = combineDateTime(session.workout_date, session.start_time || '00:00')
    const endAt = session.end_time ? combineDateTime(session.workout_date, session.end_time) : startAt
    items.push({
      key: `workout-${session.id}`,
      item_type: 'workout',
      id: session.id,
      title: `Workout: ${session.name}`,
      start_at: startAt,
      end_at: endAt,
      all_day: session.start_time ? 0 : 1,
      date: session.workout_date,
      category: 'Workout',
      color: session.category_color || '#FFC9B5',
      status: session.status,
      conflicts: [],
      source: session
    })
  }

  for (const plan of plans) {
    const startAt = combineDateTime(plan.planned_date, plan.planned_time || '00:00')
    items.push({
      key: `meal-${plan.id}`,
      item_type: 'meal',
      id: plan.id,
      title: `Meal: ${plan.meal_name}`,
      start_at: startAt,
      end_at: startAt,
      all_day: plan.planned_time ? 0 : 1,
      date: plan.planned_date,
      category: 'Meal',
      color: '#C9EBD9',
      status: plan.status,
      conflicts: [],
      source: plan
    })
  }

  let cursor = rangeStart
  let dayGuard = 0
  const scheduleMap = new Map()
  for (const schedule of schedules) {
    if (!scheduleMap.has(schedule.medication_id)) scheduleMap.set(schedule.medication_id, [])
    scheduleMap.get(schedule.medication_id).push(schedule)
  }
  const days = []
  while (cursor <= rangeEnd && dayGuard < 120) {
    days.push(cursor)
    cursor = addDays(cursor, 1)
    dayGuard += 1
  }
  for (const day of days) {
    for (const medication of medications) {
      const doses = expectedDosesForDate(medication, scheduleMap.get(medication.id) || [], day)
      for (const dose of doses) {
        items.push({
          key: `medication-${medication.id}-${day}-${dose.time}`,
          item_type: 'medication',
          id: medication.id,
          title: `Medication: ${medication.name}`,
          start_at: `${day}T${dose.time}`,
          end_at: `${day}T${dose.time}`,
          all_day: 0,
          date: day,
          category: 'Medication',
          color: '#DCD2FF',
          conflicts: [],
          source: { medicationId: medication.id, time: dose.time, scheduleId: dose.scheduleId }
        })
      }
    }
    for (const routine of routines) {
      if (!routineScheduledOn(routine, day)) continue
      const startAt = combineDateTime(day, routine.preferred_time || '00:00')
      items.push({
        key: `selfcare-${routine.id}-${day}`,
        item_type: 'self-care',
        id: routine.id,
        title: `Self-care: ${routine.name}`,
        start_at: startAt,
        end_at: startAt,
        all_day: routine.preferred_time ? 0 : 1,
        date: day,
        category: 'Self-care',
        color: '#F5C9D9',
        conflicts: [],
        source: routine
      })
    }
  }

  return items
}
