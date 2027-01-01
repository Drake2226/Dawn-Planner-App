import test from 'node:test'
import assert from 'node:assert/strict'
import {
  adherenceStats,
  aggregateShoppingItems,
  computeWorkoutDuration,
  deriveDoseStatus,
  expectedDosesForDate,
  favoriteExercises,
  frequentActivities,
  generateIntervalTimes,
  isScheduleOnDay,
  nutritionSeriesByDate,
  parseScheduleTimes,
  personalRecords,
  routineConsistency,
  routineScheduledOn,
  routineStreak,
  scaleNutrition,
  selfCareTimeTotal,
  sumNutrition,
  workoutStreak,
  workoutSummary
} from '../../src/utils/wellness.js'

test('parseScheduleTimes normalizes, splits and deduplicates times', () => {
  assert.deepEqual(parseScheduleTimes('8:00, 20:00\n14:30; 8:00'), ['08:00', '14:30', '20:00'])
  assert.deepEqual(parseScheduleTimes(''), [])
  assert.deepEqual(parseScheduleTimes('25:99, abc, 07:5'), [])
})

test('generateIntervalTimes builds a sorted daily cycle of times', () => {
  assert.deepEqual(generateIntervalTimes('08:00', 8), ['00:00', '08:00', '16:00'])
  assert.deepEqual(generateIntervalTimes('08:00', 12), ['08:00', '20:00'])
  assert.deepEqual(generateIntervalTimes('08:00', 6).length, 4)
  assert.deepEqual(generateIntervalTimes('08:00', 0), [])
  assert.deepEqual(generateIntervalTimes('bad', 8), [])
})

test('computeWorkoutDuration handles same day, midnight crossing and manual entry', () => {
  assert.equal(computeWorkoutDuration({ start_time: '06:15', end_time: '07:00' }), 45)
  assert.equal(computeWorkoutDuration({ start_time: '23:30', end_time: '00:30' }), 60)
  assert.equal(computeWorkoutDuration({ duration_minutes: 30 }), 30)
  assert.equal(computeWorkoutDuration({ start_time: '', end_time: '', duration_minutes: '' }), 0)
})

test('scaleNutrition and sumNutrition keep missing values unknown', () => {
  const scaled = scaleNutrition({ calories: 200, protein: 10, carbohydrates: null, fat: 5, fiber: null }, 0.5, 1)
  assert.deepEqual(scaled, { calories: 100, protein: 5, carbohydrates: null, fat: 2.5, fiber: null })
  assert.deepEqual(scaleNutrition({ calories: 200 }, 0, 1).calories, 0)

  const totals = sumNutrition([
    { calories: 300, protein: 20, carbohydrates: null, fat: 10, fiber: null },
    { calories: 150, protein: null, carbohydrates: 30, fat: null, fiber: 4 }
  ])
  assert.equal(totals.calories, 450)
  assert.equal(totals.protein, 20)
  assert.equal(totals.carbohydrates, 30)
  assert.equal(totals.fiber, 4)
  assert.equal(totals.count, 2)
  assert.equal(totals.unknown.calories, false)
  assert.equal(totals.unknown.protein, false)

  const allUnknown = sumNutrition([{ calories: null, protein: null, carbohydrates: null, fat: null, fiber: null }])
  assert.equal(allUnknown.unknown.calories, true)
  assert.equal(allUnknown.calories, 0)
  assert.equal(sumNutrition([]).unknown.calories, false)
})

test('nutritionSeriesByDate fills every day and groups entries', () => {
  const series = nutritionSeriesByDate(
    [
      { consumed_at: '2025-01-20T08:00', calories: 300, protein: 10, carbohydrates: 40, fat: 8, fiber: 3 },
      { consumed_at: '2025-01-20T12:30', calories: 500, protein: null, carbohydrates: 55, fat: null, fiber: null },
      { consumed_at: '2025-01-21T09:00', calories: null, protein: null, carbohydrates: null, fat: null, fiber: null }
    ],
    '2025-01-20',
    '2025-01-22'
  )
  assert.equal(series.length, 3)
  assert.equal(series[0].entries, 2)
  assert.equal(series[0].calories, 800)
  assert.equal(series[0].protein, 10)
  assert.equal(series[1].entries, 1)
  assert.equal(series[1].unknown.calories, true)
  assert.equal(series[2].entries, 0)
})

test('workoutSummary only counts completed sessions inside the range', () => {
  const summary = workoutSummary([
    { workout_date: '2025-01-20', duration_minutes: 40, status: 'completed', category_name: 'Cardio' },
    { workout_date: '2025-01-21', duration_minutes: 20, status: 'in_progress', category_name: 'Cardio' },
    { workout_date: '2025-01-22', duration_minutes: 30, status: 'completed', category_name: 'Yoga' },
    { workout_date: '2025-01-10', duration_minutes: 60, status: 'completed', category_name: 'Yoga' }
  ], { start: '2025-01-20', end: '2025-01-22' })
  assert.equal(summary.count, 2)
  assert.equal(summary.totalMinutes, 70)
  assert.equal(summary.byCategory.Cardio, 40)
  assert.equal(summary.byCategory.Yoga, 30)
  assert.equal(summary.byDate['2025-01-20'], 40)
})

test('workoutStreak counts consecutive active days up to today', () => {
  assert.equal(workoutStreak(['2025-01-18', '2025-01-19', '2025-01-20'], '2025-01-20'), 3)
  assert.equal(workoutStreak(['2025-01-18', '2025-01-20'], '2025-01-20'), 1)
  assert.equal(workoutStreak([], '2025-01-20'), 0)
})

test('personalRecords ignore incomplete exercise data and compute best pace', () => {
  const records = personalRecords([
    {
      workout_date: '2025-01-19',
      exercises: [
        { exercise_name: 'Bench press', weight: 40, repetitions: 8 },
        { exercise_name: 'Run', distance_km: 5, duration_minutes: 30 },
        { exercise_name: 'Row', weight: null, repetitions: 10 }
      ]
    },
    {
      workout_date: '2025-01-21',
      exercises: [
        { exercise_name: 'Bench press', weight: 50, repetitions: 6 },
        { exercise_name: 'Run', distance_km: 5, duration_minutes: 25 },
        { exercise_name: 'Row', weight: '', repetitions: 12 }
      ]
    }
  ])
  const byKey = Object.fromEntries(records.map(item => [`${item.exercise}|${item.metric}`, item]))
  assert.equal(byKey['Bench press|weight'].value, 50)
  assert.equal(byKey['Bench press|weight'].date, '2025-01-21')
  assert.equal(byKey['Bench press|reps'].value, 8)
  assert.equal(byKey['Run|pace'].value, 5)
  assert.equal(byKey['Row|weight'], undefined)
  assert.equal(byKey['Row|reps'].value, 12)
})

test('favoriteExercises ranks most used exercises', () => {
  const favorites = favoriteExercises([
    { exercises: [{ exercise_name: 'Squat' }, { exercise_name: 'Row' }] },
    { exercises: [{ exercise_name: 'Squat' }] }
  ])
  assert.deepEqual(favorites[0], { name: 'Squat', count: 2 })
  assert.deepEqual(favorites[1], { name: 'Row', count: 1 })
})

test('aggregateShoppingItems combines duplicates and falls back to ingredient text', () => {
  const fromItems = aggregateShoppingItems([
    { items: [{ food_name: 'Oats', quantity: 50, serving_unit: 'g' }] },
    { items: [{ food_name: 'oats', quantity: 60, serving_unit: 'G' }, { food_name: 'Banana', quantity: 2, serving_unit: 'piece' }] }
  ])
  const oats = fromItems.find(item => item.name.toLowerCase() === 'oats')
  assert.equal(oats.quantity, 110)
  assert.equal(oats.occurrences, 2)
  assert.equal(fromItems.length, 2)

  const fromText = aggregateShoppingItems([
    { ingredients: 'Milk\nEggs; Bread', items: [] },
    { ingredients: 'milk\n', items: [] }
  ])
  assert.equal(fromText.length, 3)
  assert.equal(fromText.find(item => item.name.toLowerCase() === 'milk').occurrences, 2)
  assert.equal(fromText.find(item => item.name.toLowerCase() === 'milk').quantity, 0)
})

test('medication course, schedule day and expected doses are computed from saved rules', () => {
  const medication = { id: 1, is_active: 1, start_date: '2025-01-01', end_date: '2025-01-31' }
  const schedules = [
    { id: 10, medication_id: 1, reminder_time: '20:00', recurrence_type: 'weekdays', recurrence_config: '{"days":[1]}', is_enabled: 1 },
    { id: 11, medication_id: 1, reminder_time: '08:00', recurrence_type: 'daily', recurrence_config: '{}', is_enabled: 1 },
    { id: 12, medication_id: 1, reminder_time: '12:00', recurrence_type: 'daily', recurrence_config: '{}', is_enabled: 0 }
  ]
  assert.equal(isScheduleOnDay(schedules[0], '2025-01-20'), true)
  assert.equal(isScheduleOnDay(schedules[0], '2025-01-21'), false)
  assert.equal(isScheduleOnDay(schedules[2], '2025-01-20'), false)

  assert.deepEqual(expectedDosesForDate(medication, schedules, '2025-01-20').map(dose => dose.time), ['08:00', '20:00'])
  assert.deepEqual(expectedDosesForDate(medication, schedules, '2025-01-21').map(dose => dose.time), ['08:00'])
  assert.deepEqual(expectedDosesForDate(medication, schedules, '2025-02-01'), [])
  assert.deepEqual(expectedDosesForDate({ ...medication, is_active: 0 }, schedules, '2025-01-20'), [])
  assert.equal(expectedDosesForDate({ ...medication, is_active: 0 }, schedules, '2025-01-20', { includeInactive: true }).length, 2)
})

test('dose status and adherence statistics stay tracking-only', () => {
  const now = new Date('2025-01-21T12:00:00')
  assert.equal(deriveDoseStatus({ scheduledDate: '2025-01-21', scheduledTime: '08:00', intake: null, now }), 'missed')
  assert.equal(deriveDoseStatus({ scheduledDate: '2025-01-21', scheduledTime: '20:00', intake: null, now }), 'upcoming')
  assert.equal(deriveDoseStatus({ scheduledDate: '2025-01-21', scheduledTime: '08:00', intake: { status: 'taken' }, now }), 'taken')
  assert.equal(deriveDoseStatus({ scheduledDate: '2025-01-21', scheduledTime: '08:00', intake: { status: 'skipped' }, now }), 'skipped')

  const stats = adherenceStats({
    expected: [
      { date: '2025-01-20', time: '08:00' },
      { date: '2025-01-20', time: '20:00' },
      { date: '2025-01-21', time: '08:00' },
      { date: '2025-01-21', time: '20:00' }
    ],
    intakes: [
      { scheduled_date: '2025-01-20', scheduled_time: '08:00', status: 'taken' },
      { scheduled_date: '2025-01-20', scheduled_time: '20:00', status: 'skipped' }
    ],
    now
  })
  assert.equal(stats.total, 4)
  assert.equal(stats.taken, 1)
  assert.equal(stats.skipped, 1)
  assert.equal(stats.missed, 1)
  assert.equal(stats.upcoming, 1)
  assert.equal(stats.percent, 33)
  assert.equal(adherenceStats({ expected: [], intakes: [], now }).percent, null)
})

test('self-care scheduling, consistency, streaks and time totals use confirmed records', () => {
  assert.equal(routineScheduledOn({ schedule_type: 'daily', is_archived: 0 }, '2025-01-20'), true)
  assert.equal(routineScheduledOn({ schedule_type: 'weekdays', is_archived: 0 }, '2025-01-18'), false)
  assert.equal(routineScheduledOn({ schedule_type: 'weekends', is_archived: 0 }, '2025-01-18'), true)
  assert.equal(routineScheduledOn({ schedule_type: 'weekly', schedule_weekday: 1, is_archived: 0 }, '2025-01-20'), true)
  assert.equal(routineScheduledOn({ schedule_type: 'weekly', schedule_weekday: 2, is_archived: 0 }, '2025-01-20'), false)
  assert.equal(routineScheduledOn({ schedule_type: 'selected_weekdays', schedule_days: '[2,4]', is_archived: 0 }, '2025-01-21'), true)
  assert.equal(routineScheduledOn({ schedule_type: 'daily', is_archived: 1 }, '2025-01-20'), false)

  const routines = [{ id: 1, schedule_type: 'daily', is_archived: 0, itemIds: [10, 11] }]
  const completions = [
    { routine_id: 1, routine_item_id: 10, log_date: '2025-01-20', status: 'completed', actual_duration: 10 },
    { routine_id: 1, routine_item_id: 11, log_date: '2025-01-20', status: 'skipped', actual_duration: 0 }
  ]
  const consistency = routineConsistency(routines, completions, '2025-01-20', '2025-01-20')
  assert.equal(consistency.totalExpected, 2)
  assert.equal(consistency.totalDone, 2)
  assert.equal(consistency.percent, 100)

  const daily = { id: 1, schedule_type: 'daily', is_archived: 0 }
  assert.equal(routineStreak(daily, ['2025-01-18', '2025-01-19', '2025-01-20'], '2025-01-20'), 3)
  assert.equal(routineStreak(daily, ['2025-01-18', '2025-01-19'], '2025-01-20'), 2)
  assert.equal(routineStreak(daily, [], '2025-01-20'), 0)

  assert.equal(selfCareTimeTotal([
    { status: 'completed', actual_duration: 10 },
    { status: 'completed', actual_duration: 5 },
    { status: 'skipped', actual_duration: 20 }
  ]), 15)
  const frequent = frequentActivities([
    { status: 'completed', item_name: 'Stretch' },
    { status: 'completed', item_name: 'Read' },
    { status: 'completed', item_name: 'Stretch' },
    { status: 'skipped', item_name: 'Meditate' }
  ])
  assert.deepEqual(frequent[0], { name: 'Stretch', count: 2 })
  assert.equal(frequent.find(item => item.name === 'Meditate'), undefined)
})
