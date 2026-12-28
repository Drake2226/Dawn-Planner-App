<template>
  <q-page class="page">
    <PageHeader title="Weekly Planner" subtitle="Shape your week, then let it breathe." />

    <ClayCard padding="sm" class="week-nav">
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous week" @click="shiftWeek(-1)">
        <ChevronLeft :size="18" />
      </button>
      <div class="grow center">
        <p class="cal-period-label">{{ weekRangeLabel }}</p>
        <button v-if="!isCurrentWeek" type="button" class="text-link tiny" @click="goCurrentWeek">Jump to this week</button>
        <span v-else class="tiny" style="color: var(--clay-strong)">This week</span>
      </div>
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Next week" @click="shiftWeek(1)">
        <ChevronRight :size="18" />
      </button>
    </ClayCard>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering your week…</p>
    </div>

    <template v-else>
      <div class="stack">
      <!-- Summary -->
      <ClayCard padding="md">
        <div class="week-summary">
          <ProgressRing :value="taskPercent" :size="74" :stroke="7" color="var(--clay)" aria-label="Tasks completed this week" />
          <div class="grow">
            <p class="strong" style="font-size: 1.05rem">{{ taskDone }} of {{ taskTotal }} tasks done</p>
            <p class="tiny">{{ taskPercent }}% of planned tasks complete</p>
            <div class="week-summary-stats">
              <span><strong>{{ unfinishedTasks.length }}</strong> unfinished</span>
              <span><strong>{{ habitDone }}</strong> of {{ habitTotal }} habits on target</span>
              <span><strong>{{ waterMetDays }}</strong> water-goal days</span>
            </div>
          </div>
        </div>
        <ProgressBar :value="taskPercent" :height="8" color="var(--lavender)" style="margin-top: 12px" />
      </ClayCard>

      <!-- Weekly focus -->
      <ClayCard padding="md">
        <h2 class="section-title" style="margin-bottom: 10px">Weekly focus</h2>
        <label class="field">
          <span class="field-label">Weekly goal</span>
          <textarea v-model="plan.goal" class="field-textarea" style="min-height: 72px" maxlength="600" placeholder="What would make this week feel meaningful?" @blur="savePlan"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Top priorities (one per line)</span>
          <textarea v-model="plan.priorities" class="field-textarea" style="min-height: 80px" maxlength="1000" placeholder="e.g. Finish report&#10;Call doctor&#10;Walk 3 times" @blur="savePlan"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Weekly reflection</span>
          <textarea v-model="plan.reflection" class="field-textarea" style="min-height: 90px" maxlength="1500" placeholder="What went well? What felt heavy? What will you carry forward?" @blur="savePlan"></textarea>
        </label>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Next week preparation</span>
          <textarea v-model="plan.nextPrep" class="field-textarea" style="min-height: 72px" maxlength="1000" placeholder="What can you set up now to make next week easier?" @blur="savePlan"></textarea>
        </label>
      </ClayCard>

      <!-- Week at a glance -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Week at a glance</h2>
        <span class="tiny">{{ weekDays.length }} days</span>
      </div>
      <div class="week-glance">
        <ClayCard
          v-for="day in weekDays"
          :key="day.iso"
          padding="sm"
          class="glance-card"
          :class="{ 'is-today': day.iso === today }"
        >
          <div class="glance-head">
            <div class="grow">
              <p class="glance-day">{{ weekdayShort(day.iso) }}</p>
              <p class="glance-date">{{ fmtShortDate(day.iso) }}</p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Open this day in Planner" @click="router.push({ path: '/planner', query: { date: day.iso } })">
              <ChevronRight :size="16" />
            </button>
          </div>
          <div class="glance-counts">
            <span class="badge"><ListTodo :size="11" /> {{ dayTasks(day.iso).length }}</span>
            <span class="badge"><CalendarDays :size="11" /> {{ dayEvents(day.iso).length }}</span>
          </div>
          <div v-if="dayTasks(day.iso).length || dayEvents(day.iso).length" class="glance-items">
            <p v-for="task in dayTasks(day.iso).slice(0, 3)" :key="`task-${task.id}`" class="glance-item">
              <span class="glance-dot" :style="{ background: task.color || '#FFC9B5' }"></span>
              <span class="truncate">{{ task.title }}</span>
            </p>
            <p v-for="event in dayEvents(day.iso).slice(0, 2)" :key="`event-${event.occurrence_key || event.id}`" class="glance-item">
              <span class="glance-dot" :style="{ background: event.color || '#C9E1FA' }"></span>
              <span class="truncate">{{ event.title }}</span>
            </p>
            <p v-if="dayTasks(day.iso).length + dayEvents(day.iso).length > 5" class="tiny">
              +{{ dayTasks(day.iso).length + dayEvents(day.iso).length - 5 }} more
            </p>
          </div>
          <EmptyState v-else :icon="CalendarDays" title="Open day" text="Nothing planned yet." :show-plus="false" />
        </ClayCard>
      </div>

      <!-- Unfinished tasks -->
      <ClayCard v-if="unfinishedTasks.length" padding="md" class="unfinished-card">
        <div class="row-between" style="margin-bottom: 8px">
          <div>
            <h2 class="section-title">Unfinished tasks</h2>
            <p class="tiny">{{ unfinishedTasks.length }} {{ unfinishedTasks.length === 1 ? 'task' : 'tasks' }} need a new day.</p>
          </div>
          <button type="button" class="btn btn-soft btn-sm" :disabled="movingUnfinished" @click="moveUnfinishedToNextWeek">
            <LoaderCircle v-if="movingUnfinished" :size="15" class="spin" />
            {{ movingUnfinished ? 'Moving…' : 'Move to next week' }}
          </button>
        </div>
        <div class="stack-sm">
          <div v-for="task in unfinishedTasks" :key="task.id" class="unfinished-row">
            <span class="glance-dot" :style="{ background: task.color || '#FFC9B5' }"></span>
            <div class="grow">
              <p class="list-title">{{ task.title }}</p>
              <p class="list-sub">{{ task.category }} · due {{ date(task.due_date) }}</p>
            </div>
          </div>
        </div>
      </ClayCard>

      <!-- Completed this week -->
      <ClayCard v-if="completedTasks.length" padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <h2 class="section-title">Completed this week</h2>
          <button type="button" class="text-link" @click="router.push('/planner?tab=history')">History</button>
        </div>
        <div class="stack-sm">
          <div v-for="task in completedTasks.slice(0, 6)" :key="task.id" class="completed-row">
            <CheckCircle2 :size="16" class="completed-icon" />
            <span class="truncate">{{ task.title }}</span>
          </div>
          <p v-if="completedTasks.length > 6" class="tiny">+{{ completedTasks.length - 6 }} more completed</p>
        </div>
      </ClayCard>

      <!-- Weekly wellness -->
      <ClayCard padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Weekly wellness</h2>
        <div class="week-summary-stats">
          <span><strong>{{ wellnessTotals.waterMetDays }}</strong> water-goal days</span>
          <span><strong>{{ formatDuration(wellnessTotals.avgSleepMinutes) }}</strong> avg sleep</span>
          <span><strong>{{ wellnessTotals.meditationMinutes }}</strong> min meditation</span>
          <span><strong>{{ wellnessTotals.breathingSessions }}</strong> breathing sessions</span>
        </div>
        <button type="button" class="btn btn-soft btn-sm" style="margin-top: 10px" @click="router.push('/wellness')">
          Open wellness
        </button>
      </ClayCard>
      </div>
    </template>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ChevronLeft, ChevronRight, ListTodo, CalendarDays, CheckCircle2, LoaderCircle
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { addDays, datesInRange, endOfWeek, formatDuration, formatLongDate, isValidISO, monthKey, startOfWeek, todayISO } from 'src/utils/dates'
import { getTasksWithSubtasksInRange } from 'src/services/TaskService'
import { getEventsForRange } from 'src/services/EventService'
import { getHabitsWithStats } from 'src/services/HabitService'
import { getWellnessTrend } from 'src/services/WellnessService'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import { moveIncompleteTasks } from 'src/services/TaskService'

const router = useRouter()
const ui = useUiStore()
const settings = useSettingsStore()
const { date, formatShortDate: fmtShortDate } = useFormat()

const today = ref(todayISO())
const anchorDate = ref(today.value)
const loading = ref(true)
const tasks = ref([])
const events = ref([])
const habits = ref([])
const wellness = ref({ totals: { waterMetDays: 0, avgSleepMinutes: 0, meditationMinutes: 0, breathingSessions: 0 } })
const movingUnfinished = ref(false)

const plan = reactive({ goal: '', priorities: '', reflection: '', nextPrep: '' })
let savingPlan = false
let loadingPlan = false

const weekStart = computed(() => startOfWeek(anchorDate.value, settings.weekStart))
const weekEnd = computed(() => endOfWeek(anchorDate.value, settings.weekStart))
const weekDays = computed(() => datesInRange(weekStart.value, weekEnd.value).map(iso => ({ iso })))
const isCurrentWeek = computed(() => today.value >= weekStart.value && today.value <= weekEnd.value)
const weekRangeLabel = computed(() => `${fmtShortDate(weekStart.value)} – ${fmtShortDate(weekEnd.value)}`)

const taskTotal = computed(() => tasks.value.filter(task => task.status !== 'cancelled').length)
const taskDone = computed(() => tasks.value.filter(task => task.status === 'completed').length)
const taskPercent = computed(() => (taskTotal.value ? Math.round((taskDone.value / taskTotal.value) * 100) : 0))
const unfinishedTasks = computed(() => tasks.value.filter(task => ['pending', 'in_progress'].includes(task.status)).sort((a, b) => a.due_date.localeCompare(b.due_date)))
const completedTasks = computed(() => tasks.value.filter(task => task.status === 'completed').sort((a, b) => String(b.completed_at || '').localeCompare(String(a.completed_at || ''))))
const habitTotal = computed(() => habits.value.filter(habit => !Number(habit.archived) && !Number(habit.paused)).length)
const habitDone = computed(() => habits.value.filter(habit => !Number(habit.archived) && !Number(habit.paused) && habit.stats.weekCount >= habit.stats.weekTarget).length)
const waterMetDays = computed(() => wellness.value?.totals?.waterMetDays || 0)
const wellnessTotals = computed(() => wellness.value?.totals || { waterMetDays: 0, avgSleepMinutes: 0, meditationMinutes: 0, breathingSessions: 0 })

function dayTasks(iso) {
  return tasks.value.filter(task => task.due_date === iso && task.status !== 'cancelled')
}
function dayEvents(iso) {
  return events.value.filter(event => (event.occurrence_date || String(event.start_at).slice(0, 10)) === iso)
}
function weekdayShort(iso) {
  return new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })
}


async function loadWeek() {
  loading.value = true
  try {
    today.value = todayISO()
    const start = weekStart.value
    const end = weekEnd.value
    const [taskRows, eventRows, habitRows, wellnessData, savedPlan] = await Promise.all([
      getTasksWithSubtasksInRange(start, end),
      getEventsForRange(start, end),
      getHabitsWithStats(),
      getWellnessTrend(7, end),
      getSetting(`weekly_plan_${start}`, null)
    ])
    tasks.value = taskRows
    events.value = eventRows
    habits.value = habitRows
    wellness.value = wellnessData
    loadingPlan = true
    Object.assign(plan, {
      goal: savedPlan?.goal || '',
      priorities: savedPlan?.priorities || '',
      reflection: savedPlan?.reflection || '',
      nextPrep: savedPlan?.nextPrep || ''
    })
    loadingPlan = false
  } catch (err) {
    console.error('[Dawn Planner] Weekly planner failed to load:', err)
    ui.notify(err?.message || 'The weekly planner could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

async function savePlan() {
  if (loadingPlan) return
  savingPlan = true
  try {
    await setSetting(`weekly_plan_${weekStart.value}`, { ...plan })
  } catch (err) {
    ui.notify(err?.message || 'The weekly plan could not be saved.', 'error')
  } finally {
    savingPlan = false
  }
}

function shiftWeek(amount) {
  anchorDate.value = addDays(anchorDate.value, 7 * amount)
}

function goCurrentWeek() {
  anchorDate.value = today.value
}

async function moveUnfinishedToNextWeek() {
  if (movingUnfinished.value) return
  movingUnfinished.value = true
  try {
    const nextWeekStart = addDays(weekEnd.value, 1)
    const fromDates = [...new Set(unfinishedTasks.value.map(task => task.due_date))]
    for (const fromDate of fromDates) {
      await moveIncompleteTasks(fromDate, nextWeekStart)
    }
    await loadWeek()
  } catch (err) {
    ui.notify(err?.message || 'The tasks could not be moved.', 'error')
  } finally {
    movingUnfinished.value = false
  }
}

onMounted(loadWeek)
watch(anchorDate, loadWeek)
watch(() => ui.tick, () => {
  today.value = todayISO()
  loadWeek()
})
</script>

<style scoped>
.week-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.week-summary {
  display: flex;
  align-items: center;
  gap: 14px;
}

.week-summary-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 8px;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
}

.week-summary-stats span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--surface-strong);
  border: 1px solid var(--border-soft);
  border-radius: 11px;
  padding: 4px 8px;
  box-shadow: var(--clay-shadow-sm);
}

.week-summary-stats strong {
  color: var(--text);
  font-weight: 800;
}

.week-glance {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.glance-card {
  border-radius: 20px;
}

.glance-card.is-today {
  box-shadow: 0 0 0 2px var(--clay), var(--clay-raised);
}

.glance-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.glance-day {
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--text);
}

.glance-date {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 1px;
}

.glance-counts {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}

.glance-counts .badge {
  font-size: 0.64rem;
  padding: 3px 7px;
}

.glance-items {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 9px;
}

.glance-item {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--text-soft);
  line-height: 1.3;
}

.glance-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.unfinished-card {
  border: 1px solid rgba(226, 174, 74, 0.35);
}

.unfinished-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 0;
}

.completed-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--text-soft);
}

.completed-icon {
  color: var(--mint-strong, var(--mint));
  flex-shrink: 0;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.center {
  text-align: center;
}

.truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
