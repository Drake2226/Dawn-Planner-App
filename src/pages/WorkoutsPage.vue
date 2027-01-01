<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Workout Tracker" subtitle="Move at your pace and keep the record.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add workout" @click="openWorkoutForm()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading your workouts…</p>
    </div>

    <div v-else class="stack">
      <div class="stat-grid">
        <StatTile label="This week" :value="dashboard.week.count" :icon="Dumbbell" icon-bg="var(--peach)" :hint="`${dashboard.week.totalMinutes} min total`" />
        <StatTile label="Streak" :value="`${dashboard.streak}d`" :icon="Flame" icon-bg="var(--butter)" hint="Consecutive workout days" />
        <StatTile label="This month" :value="dashboard.month.count" :icon="CalendarDays" icon-bg="var(--sky)" :hint="`${dashboard.month.totalMinutes} min total`" />
        <StatTile label="Today" :value="dashboard.todaySessions.length" :icon="Check" icon-bg="var(--mint)" hint="Workouts logged today" />
      </div>

      <ClayCard v-if="dashboard.inProgress.length" tone="butter" padding="md">
        <div class="row-between">
          <div class="grow">
            <p class="strong">Workout in progress</p>
            <p class="tiny">{{ dashboard.inProgress[0].name }} · {{ dashboard.inProgress[0].workout_date }} · {{ dashboard.inProgress[0].exercises.length }} exercises</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" @click="openWorkoutForm(dashboard.inProgress[0])">Resume</button>
        </div>
      </ClayCard>

      <ClayCard v-if="dashboard.todaySessions.length" padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Today's workouts</h2>
        <div class="stack-sm">
          <button v-for="session in dashboard.todaySessions" :key="session.id" type="button" class="recent-row" @click="openWorkoutForm(session)">
            <span class="grow" style="text-align: left">
              <span class="strong">{{ session.name }}</span>
              <span class="tiny"> · {{ session.duration_minutes }} min · {{ session.exercises.length }} {{ session.exercises.length === 1 ? 'exercise' : 'exercises' }}</span>
            </span>
            <span class="badge" :class="session.status === 'completed' ? 'badge--mint' : 'badge--butter'">{{ session.status === 'completed' ? 'Done' : 'In progress' }}</span>
          </button>
        </div>
      </ClayCard>

      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <h2 class="section-title">Start from a routine</h2>
          <RouterLink class="text-link tiny" to="/wellness">Wellness hub</RouterLink>
        </div>
        <div class="row">
          <select v-model="startRoutineId" class="field-select grow" aria-label="Choose a workout routine">
            <option value="">Choose a routine…</option>
            <option v-for="routine in routines" :key="routine.id" :value="routine.id">{{ routine.name }}</option>
          </select>
          <button type="button" class="btn btn-primary btn-sm" :disabled="!startRoutineId || busy" @click="startRoutine">
            <Play :size="15" /> Start
          </button>
        </div>
        <p class="tiny" style="margin-top: 6px">Starting a routine opens a session. Nothing counts as finished until you complete it.</p>
      </ClayCard>

      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Workout view" />

      <template v-if="tab === 'history'">
        <ClayCard padding="md">
          <div class="stack-sm">
            <input v-model.trim="filters.term" class="field-input" type="search" placeholder="Search workouts or exercises" aria-label="Search workouts" />
            <div class="field-row">
              <label class="field">
                <span class="field-label">Category</span>
                <select v-model="filters.categoryId" class="field-select">
                  <option value="">All categories</option>
                  <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">From</span>
                <input v-model="filters.from" class="field-input" type="date" />
              </label>
              <label class="field">
                <span class="field-label">To</span>
                <input v-model="filters.to" class="field-input" type="date" />
              </label>
            </div>
          </div>
        </ClayCard>

        <div v-if="history.length" class="stack-sm">
          <ClayCard v-for="session in history" :key="session.id" padding="md">
            <div class="row-between">
              <div class="grow" role="button" tabindex="0" @click="openWorkoutForm(session)" @keydown.enter="openWorkoutForm(session)">
                <p class="strong">{{ session.name }}</p>
                <p class="tiny">{{ session.workout_date }}<template v-if="session.start_time"> · {{ session.start_time }}<template v-if="session.end_time">–{{ session.end_time }}</template></template> · {{ session.duration_minutes }} min</p>
                <div class="chip-row" style="margin-top: 6px">
                  <span class="badge badge--pastel">{{ session.category_name || 'Uncategorized' }}</span>
                  <span class="badge">{{ intensityLabel(session.intensity) }}</span>
                  <span v-if="session.status === 'in_progress'" class="badge badge--butter">In progress</span>
                  <span v-if="session.status === 'cancelled'" class="badge">Cancelled</span>
                  <span class="badge">{{ session.exercises.length }} {{ session.exercises.length === 1 ? 'exercise' : 'exercises' }}</span>
                </div>
                <p v-if="session.exercises.length" class="tiny" style="margin-top: 5px">{{ exerciseLine(session.exercises) }}</p>
              </div>
              <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete ${session.name}`" @click="askDeleteWorkout(session)">
                <Trash2 :size="16" />
              </button>
            </div>
          </ClayCard>
        </div>
        <ClayCard v-else padding="lg">
          <EmptyState :icon="Dumbbell" title="No workouts yet" text="Log a session or start from a routine. Your history will show here." action-label="Add workout" @action="openWorkoutForm()" />
        </ClayCard>
      </template>

      <template v-else-if="tab === 'routines'">
        <button type="button" class="btn btn-primary btn-block" @click="openRoutineForm()">
          <Plus :size="16" /> New routine
        </button>
        <ClayCard v-for="routine in routines" :key="routine.id" padding="md">
          <div class="row-between">
            <div class="grow">
              <p class="strong">{{ routine.name }}</p>
              <p class="tiny">{{ weekdayLabel(routine.weekday) }} · {{ routine.category_name || 'Uncategorized' }} · {{ routine.exercises.length }} exercises</p>
              <p v-if="routine.description" class="tiny" style="margin-top: 3px">{{ routine.description }}</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" @click="startRoutineById(routine.id)">Start</button>
          </div>
          <div class="row" style="margin-top: 8px">
            <button type="button" class="btn btn-soft btn-sm" @click="openRoutineForm(routine)">Edit</button>
            <button type="button" class="btn btn-soft btn-sm" @click="duplicateRoutine(routine.id)">Duplicate</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="askDeleteRoutine(routine)">Delete</button>
          </div>
        </ClayCard>
        <ClayCard v-if="!routines.length" padding="lg">
          <EmptyState :icon="ListChecks" title="No routines yet" text="Save a reusable set of exercises and assign it to a weekday." action-label="New routine" @action="openRoutineForm()" />
        </ClayCard>
      </template>

      <template v-else>
        <ClayCard v-if="dashboard.recent.length" padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Recent workouts</h2>
          <div class="stack-sm">
            <button v-for="session in dashboard.recent" :key="session.id" type="button" class="recent-row" @click="openWorkoutForm(session)">
              <span class="grow" style="text-align: left">
                <span class="strong">{{ session.name }}</span>
                <span class="tiny"> · {{ session.workout_date }} · {{ session.duration_minutes }} min</span>
              </span>
              <span class="badge badge--pastel">{{ session.category_name || 'Workout' }}</span>
            </button>
          </div>
        </ClayCard>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">This week · minutes</h2>
          <ClayChart v-if="chartHasData" type="bar" :data="chartData" :height="180" aria-label="Workout minutes over the last seven days" />
          <p v-else class="tiny">No completed workouts this week yet.</p>
        </ClayCard>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Personal records</h2>
          <div v-if="dashboard.personalRecords.length" class="stack-sm">
            <div v-for="record in dashboard.personalRecords" :key="`${record.exercise}-${record.metric}`" class="list-item">
              <div class="list-main">
                <p class="list-title">{{ record.exercise }}</p>
                <p class="list-sub">{{ record.label }}: {{ record.value }} {{ record.unit }}<template v-if="record.date"> · {{ record.date }}</template></p>
              </div>
            </div>
          </div>
          <p v-else class="tiny">Add sets, reps, weight, distance or duration to your exercises to see records.</p>
          <p class="tiny" style="margin-top: 6px">Records only use exercises with complete values.</p>
        </ClayCard>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Favorite exercises</h2>
          <div v-if="dashboard.favorites.length" class="chip-row wrap">
            <span v-for="item in dashboard.favorites" :key="item.name" class="badge badge--pastel">{{ item.name }} · {{ item.count }}×</span>
          </div>
          <p v-else class="tiny">No exercise history yet.</p>
        </ClayCard>
      </template>
    </div>

    <!-- Workout form sheet -->
    <ClaySheet v-model="workoutFormOpen" :title="workoutForm.id ? 'Edit workout' : 'New workout'" subtitle="Record the session and its exercises.">
      <form id="workout-form" novalidate class="stack-sm" @submit.prevent="saveWorkoutForm()">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <label class="field">
          <span class="field-label">Workout name</span>
          <input v-model.trim="workoutForm.name" class="field-input" type="text" maxlength="120" placeholder="e.g. Upper body strength" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="workoutForm.category_id" class="field-select">
              <option value="">Uncategorized</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="workoutForm.workout_date" class="field-input" type="date" />
          </label>
        </div>
        <div class="row">
          <input v-model.trim="newCategoryName" class="field-input grow" type="text" maxlength="60" placeholder="New category name" aria-label="New workout category" />
          <button type="button" class="btn btn-soft btn-sm" :disabled="!newCategoryName" @click="addCategory">Add category</button>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Start time</span>
            <input v-model="workoutForm.start_time" class="field-input" type="time" />
          </label>
          <label class="field">
            <span class="field-label">End time</span>
            <input v-model="workoutForm.end_time" class="field-input" type="time" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Duration (min)</span>
            <input :value="durationPreview" class="field-input" type="number" min="0" step="1" @input="workoutForm.duration_minutes = $event.target.value" />
          </label>
          <label class="field">
            <span class="field-label">Intensity</span>
            <select v-model="workoutForm.intensity" class="field-select">
              <option v-for="item in WORKOUT_INTENSITIES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Mood after workout</span>
            <select v-model="workoutForm.mood" class="field-select">
              <option value="">No mood</option>
              <option v-for="mood in MOODS" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Linked habit</span>
            <select v-model="workoutForm.habit_id" class="field-select">
              <option value="">None</option>
              <option v-for="habit in habits" :key="habit.id" :value="habit.id">{{ habit.name }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Journal entry</span>
          <select v-model="workoutForm.journal_entry_id" class="field-select">
            <option value="">None</option>
            <option v-for="entry in journals" :key="entry.id" :value="entry.id">{{ entry.entry_date }} · {{ entry.title || 'Untitled' }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Description</span>
          <textarea v-model.trim="workoutForm.description" class="field-textarea" style="min-height: 60px" maxlength="600" placeholder="How did it feel? (optional)"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Notes</span>
          <textarea v-model.trim="workoutForm.notes" class="field-textarea" style="min-height: 60px" maxlength="1000" placeholder="Optional notes"></textarea>
        </label>
        <div class="field">
          <span class="field-label">Photo (optional)</span>
          <div v-if="workoutForm.photo_path" class="photo-preview">
            <img :src="workoutForm.photo_path" alt="Workout photo" />
            <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Remove workout photo" @click="workoutForm.photo_path = ''"><X :size="15" /></button>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="pickWorkoutPhoto"><ImagePlus :size="15" /> {{ workoutForm.photo_path ? 'Change photo' : 'Add photo' }}</button>
        </div>
        <div class="field" style="margin-bottom: 0">
          <span class="field-label">Exercises</span>
          <WorkoutExerciseFields v-model="workoutForm.exercises" />
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="workoutFormOpen = false">Cancel</button>
        <button v-if="workoutForm.status === 'in_progress'" type="button" class="btn btn-soft" :disabled="saving" @click="saveWorkoutForm('in_progress')">Save progress</button>
        <button type="submit" form="workout-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : workoutForm.status === 'in_progress' ? 'Finish workout' : workoutForm.id ? 'Save changes' : 'Add workout' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Routine form sheet -->
    <ClaySheet v-model="routineFormOpen" :title="routineForm.id ? 'Edit routine' : 'New routine'" subtitle="Save a reusable workout template.">
      <form id="routine-form" novalidate class="stack-sm" @submit.prevent="saveRoutineForm">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <label class="field">
          <span class="field-label">Routine name</span>
          <input v-model.trim="routineForm.name" class="field-input" type="text" maxlength="120" placeholder="e.g. Monday upper body" />
        </label>
        <label class="field">
          <span class="field-label">Description</span>
          <textarea v-model.trim="routineForm.description" class="field-textarea" style="min-height: 56px" maxlength="400"></textarea>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="routineForm.category_id" class="field-select">
              <option value="">Uncategorized</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Weekday</span>
            <select v-model="routineForm.weekday" class="field-select">
              <option v-for="day in WORKOUT_WEEKDAYS" :key="String(day.value)" :value="day.value">{{ day.label }}</option>
            </select>
          </label>
        </div>
        <div class="field" style="margin-bottom: 0">
          <span class="field-label">Exercises</span>
          <WorkoutExerciseFields v-model="routineForm.exercises" />
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="routineFormOpen = false">Cancel</button>
        <button type="submit" form="routine-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : routineForm.id ? 'Save routine' : 'Create routine' }}
        </button>
      </template>
    </ClaySheet>

    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          {{ confirmState.label }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Plus, Trash2, Flame, CalendarDays, Check, LoaderCircle, CircleAlert, X, ImagePlus, Play, Dumbbell, ListChecks } from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ClayChart from 'src/components/ClayChart.vue'
import EmptyState from 'src/components/EmptyState.vue'
import StatTile from 'src/components/StatTile.vue'
import WorkoutExerciseFields from 'src/components/WorkoutExerciseFields.vue'
import { useUiStore } from 'src/stores/ui'
import { MOODS } from 'src/utils/constants'
import { isValidISO, todayISO } from 'src/utils/dates'
import { WORKOUT_INTENSITIES, WORKOUT_WEEKDAYS, computeWorkoutDuration } from 'src/utils/wellness'
import { pickImageFile } from 'src/utils/files'
import { listHabits } from 'src/database/repositories/habitRepository'
import { listRecentJournalEntries } from 'src/services/wellnessShared'
import {
  deleteWorkout,
  deleteWorkoutRoutine,
  duplicateWorkoutRoutine,
  getWorkoutCategories,
  getWorkoutDashboard,
  getWorkoutRoutinesWithExercises,
  listWorkoutHistory,
  saveWorkout,
  saveWorkoutCategory,
  saveWorkoutRoutine,
  startWorkoutFromRoutine
} from 'src/services/WorkoutService'

const route = useRoute()
const ui = useUiStore()

const tabOptions = [
  { value: 'history', label: 'History' },
  { value: 'routines', label: 'Routines' },
  { value: 'progress', label: 'Progress' }
]

const loading = ref(true)
const busy = ref(false)
const saving = ref(false)
const tab = ref('history')
const categories = ref([])
const routines = ref([])
const habits = ref([])
const journals = ref([])
const history = ref([])
const startRoutineId = ref('')
const selectedDate = ref(todayISO())
const filters = reactive({ term: '', categoryId: '', from: '', to: '' })
const dashboard = ref({
  todaySessions: [], inProgress: [], streak: 0,
  week: { count: 0, totalMinutes: 0 }, month: { count: 0, totalMinutes: 0 },
  weeklySeries: [], recent: [], personalRecords: [], favorites: []
})

const workoutFormOpen = ref(false)
const workoutForm = reactive(blankWorkout())
const newCategoryName = ref('')
const formError = ref('')

const routineFormOpen = ref(false)
const routineForm = reactive(blankRoutine())

const confirmState = reactive({ open: false, title: '', text: '', label: 'Delete', action: null })
const confirmBusy = ref(false)

function blankExercise() {
  return {
    exercise_name: '', exercise_type: 'strength', sets: null, repetitions: null, weight: null,
    distance_km: null, duration_minutes: null, rest_seconds: null, steps: null, heart_rate: null, notes: ''
  }
}

function blankWorkout() {
  return {
    id: null, name: '', category_id: '', workout_date: todayISO(), start_time: '', end_time: '',
    duration_minutes: '', intensity: 'moderate', description: '', notes: '', mood: '',
    photo_path: '', journal_entry_id: '', habit_id: '', status: 'completed', exercises: [blankExercise()], task_id: null
  }
}

function blankRoutine() {
  return { id: null, name: '', description: '', category_id: '', weekday: null, exercises: [blankExercise()] }
}

const durationPreview = computed(() => computeWorkoutDuration({
  start_time: workoutForm.start_time,
  end_time: workoutForm.end_time,
  duration_minutes: workoutForm.duration_minutes
}))

const chartHasData = computed(() => dashboard.value.weeklySeries.some(day => day.minutes > 0))
const chartData = computed(() => ({
  labels: dashboard.value.weeklySeries.map(day => new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })),
  datasets: [{ label: 'Minutes', data: dashboard.value.weeklySeries.map(day => day.minutes), backgroundColor: '#DCD2FF', borderRadius: 8 }]
}))

function intensityLabel(value) {
  return (WORKOUT_INTENSITIES.find(item => item.value === value) || WORKOUT_INTENSITIES[1]).label
}

function weekdayLabel(value) {
  const match = WORKOUT_WEEKDAYS.find(item => Number(item.value) === Number(value) && value !== null && value !== '')
  if (value === null || value === undefined || value === '') return 'Any day'
  return match ? match.label : 'Any day'
}

function exerciseLine(exercises) {
  return (exercises || []).map(item => {
    if (item.weight) return `${item.exercise_name} ${item.sets || 1}×${item.repetitions || '?'} @ ${item.weight}kg`
    if (item.distance_km) return `${item.exercise_name} ${item.distance_km} km`
    if (item.duration_minutes) return `${item.exercise_name} ${item.duration_minutes} min`
    return item.exercise_name
  }).join(' · ')
}

async function load() {
  try {
    const [catRows, routineRows, habitRows, journalRows] = await Promise.all([
      getWorkoutCategories(),
      getWorkoutRoutinesWithExercises(),
      listHabits(),
      listRecentJournalEntries()
    ])
    categories.value = catRows
    routines.value = routineRows
    habits.value = habitRows
    journals.value = journalRows
    dashboard.value = await getWorkoutDashboard(selectedDate.value)
    history.value = await listWorkoutHistory(filters)
  } catch (err) {
    ui.notify(err?.message || 'Workouts could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

async function refreshHistory() {
  try {
    history.value = await listWorkoutHistory(filters)
  } catch (err) {
    ui.notify(err?.message || 'Workouts could not be loaded.', 'error')
  }
}

function openWorkoutForm(session = null) {
  formError.value = ''
  if (session) {
    Object.assign(workoutForm, {
      id: session.id,
      name: session.name || '',
      category_id: session.category_id || '',
      workout_date: session.workout_date || todayISO(),
      start_time: session.start_time || '',
      end_time: session.end_time || '',
      duration_minutes: session.start_time && session.end_time ? '' : (Number(session.duration_minutes) || ''),
      intensity: session.intensity || 'moderate',
      description: session.description || '',
      notes: session.notes || '',
      mood: session.mood || '',
      photo_path: session.photo_path || '',
      journal_entry_id: session.journal_entry_id || '',
      habit_id: session.habit_id || '',
      status: session.status || 'completed',
      task_id: session.task_id ?? null,
      exercises: (session.exercises || []).map(item => ({ ...item }))
    })
    if (!workoutForm.exercises.length) workoutForm.exercises = [blankExercise()]
  } else {
    Object.assign(workoutForm, blankWorkout())
    workoutForm.workout_date = selectedDate.value
  }
  workoutFormOpen.value = true
}

async function saveWorkoutForm(statusOverride = null) {
  if (saving.value) return
  formError.value = ''
  if (statusOverride === 'in_progress') workoutForm.status = 'in_progress'
  else if (workoutForm.status === 'in_progress' && statusOverride === null) {
    // Footer submit on an in-progress session finishes it.
    workoutForm.status = 'completed'
  }
  saving.value = true
  try {
    await saveWorkout({ ...workoutForm }, { id: workoutForm.id })
    workoutFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The workout could not be saved.'
  } finally {
    saving.value = false
  }
}

async function pickWorkoutPhoto() {
  try {
    const dataUrl = await pickImageFile(900)
    if (dataUrl) workoutForm.photo_path = dataUrl
  } catch (err) {
    formError.value = err?.message || 'The photo could not be added.'
  }
}

async function addCategory() {
  const name = newCategoryName.value.trim()
  if (!name) return
  try {
    const category = await saveWorkoutCategory(name)
    categories.value = await getWorkoutCategories()
    workoutForm.category_id = category.id
    newCategoryName.value = ''
    ui.notify('Category added')
  } catch (err) {
    formError.value = err?.message || 'The category could not be added.'
  }
}

function openRoutineForm(routine = null) {
  formError.value = ''
  if (routine) {
    Object.assign(routineForm, {
      id: routine.id,
      name: routine.name || '',
      description: routine.description || '',
      category_id: routine.category_id || '',
      weekday: routine.weekday ?? null,
      exercises: (routine.exercises || []).map(item => ({ ...item }))
    })
    if (!routineForm.exercises.length) routineForm.exercises = [blankExercise()]
  } else {
    Object.assign(routineForm, blankRoutine())
  }
  routineFormOpen.value = true
}

async function saveRoutineForm() {
  if (saving.value) return
  formError.value = ''
  saving.value = true
  try {
    await saveWorkoutRoutine({ ...routineForm }, { id: routineForm.id })
    routineFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The routine could not be saved.'
  } finally {
    saving.value = false
  }
}

async function duplicateRoutine(id) {
  try {
    await duplicateWorkoutRoutine(id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The routine could not be duplicated.', 'error')
  }
}

async function startRoutineById(id) {
  if (busy.value) return
  busy.value = true
  try {
    const sessionId = await startWorkoutFromRoutine(Number(id), selectedDate.value)
    await load()
    const session = dashboard.value.inProgress.find(item => item.id === sessionId)
    if (session) openWorkoutForm(session)
  } catch (err) {
    ui.notify(err?.message || 'The routine could not be started.', 'error')
  } finally {
    busy.value = false
  }
}

async function startRoutine() {
  if (!startRoutineId.value) return
  await startRoutineById(startRoutineId.value)
  startRoutineId.value = ''
}

function askDeleteWorkout(session) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this workout?',
    text: `“${session.name}” and its exercises will be removed from this device.`,
    label: 'Delete workout',
    action: async () => {
      await deleteWorkout(session.id)
      await load()
    }
  })
}

function askDeleteRoutine(routine) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this routine?',
    text: `“${routine.name}” will be removed. Workouts already started stay in history.`,
    label: 'Delete routine',
    action: async () => {
      await deleteWorkoutRoutine(routine.id)
      await load()
    }
  })
}

async function runConfirm() {
  if (confirmBusy.value || !confirmState.action) return
  confirmBusy.value = true
  try {
    await confirmState.action()
    confirmState.open = false
  } catch (err) {
    ui.notify(err?.message || 'That action could not be completed.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

function applyQueryDate() {
  const date = route.query.date
  selectedDate.value = isValidISO(String(date || '')) ? String(date) : todayISO()
}

watch(() => route.query.date, async () => {
  applyQueryDate()
  await load()
})
watch(filters, refreshHistory, { deep: true })
watch(() => ui.tick, load)

onMounted(async () => {
  applyQueryDate()
  await load()
})
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.spin {
  animation: spin 0.8s linear infinite;
}

.recent-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px;
  cursor: pointer;
  width: 100%;
}

.photo-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.photo-preview img {
  width: 84px;
  height: 84px;
  object-fit: cover;
  border-radius: 16px;
}
</style>
