<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Habits" subtitle="Tiny actions, repeated gently.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Create habit" @click="openEditor()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div class="stack">
      <!-- Summary hero -->
      <ClayCard tone="mint" padding="lg" class="habit-hero">
        <span class="hero-blob" aria-hidden="true"></span>
        <div class="habit-hero-top">
          <ProgressRing :value="summary.percent" :size="80" :stroke="8" color="#A97862" aria-label="Habits completed today">
            <span class="hero-ring-text">{{ summary.done }}<small>/{{ summary.total }}</small></span>
          </ProgressRing>
          <div class="grow">
            <p class="eyebrow">Today's rituals</p>
            <h2 class="hero-heading">{{ heroMessage }}</h2>
            <p class="hero-sub">{{ summary.done }} of {{ summary.total }} {{ summary.total === 1 ? 'habit' : 'habits' }} complete today</p>
          </div>
        </div>
        <div class="hero-stats">
          <div class="hero-stat">
            <strong>{{ summary.active }}</strong>
            <span>Active habits</span>
          </div>
          <div class="hero-stat">
            <strong>{{ summary.bestStreak }}</strong>
            <span>Best current streak</span>
          </div>
          <div class="hero-stat">
            <strong>{{ summary.totalCheckins }}</strong>
            <span>Total check-ins</span>
          </div>
        </div>
      </ClayCard>

      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Habit view" />

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading your habits…</p>
      </div>

      <template v-else>
        <!-- Habit list -->
        <div v-if="visibleHabits.length" class="stack">
          <ClayCard
            v-for="habit in visibleHabits"
            :key="habit.id"
            padding="md"
            interactive
            role="button"
            tabindex="0"
            :class="{ 'habit-card--paused': Number(habit.paused) || Number(habit.archived) }"
            @click="openDetail(habit)"
            @keydown.enter="openDetail(habit)"
          >
            <div class="habit-card-head">
              <span class="habit-icon" :style="{ background: habit.color || '#C9EBD9', color: 'var(--tone-ink)' }">
                <AppIcon :name="habit.icon" :size="23" />
              </span>
              <div class="grow">
                <p class="habit-name">
                  {{ habit.name }}
                  <span v-if="Number(habit.archived)" class="badge">Archived</span>
                  <span v-else-if="Number(habit.paused)" class="badge">Paused</span>
                </p>
                <p class="habit-sub">{{ habit.category }} · {{ scheduleSummary(habit) }}</p>
              </div>
              <button
                v-if="!Number(habit.archived)"
                type="button"
                class="check check--round habit-check"
                role="checkbox"
                :aria-checked="Boolean(Number(habit.stats.completedToday))"
                :disabled="!canToggleToday(habit)"
                :aria-label="`Toggle habit ${habit.name} for today`"
                @click.stop="toggleToday(habit)"
              >
                <Check :size="16" :stroke-width="3" />
              </button>
            </div>

            <p v-if="habit.description" class="habit-desc clamp-2">{{ habit.description }}</p>

            <div class="habit-stats">
              <div class="habit-stat">
                <Flame :size="15" />
                <strong>{{ habit.stats.currentStreak }}</strong>
                <span>{{ habit.frequency_type === 'weekly' ? (habit.stats.currentStreak === 1 ? 'week streak' : 'week streak') : 'day streak' }}</span>
              </div>
              <div class="habit-stat">
                <Trophy :size="15" />
                <strong>{{ habit.stats.longestStreak }}</strong>
                <span>best</span>
              </div>
              <div class="habit-stat">
                <CalendarCheck :size="15" />
                <strong>{{ habit.stats.weekRate }}%</strong>
                <span>this week</span>
              </div>
            </div>

            <div class="row-between tiny" style="margin-top: 11px">
              <span>{{ progressLabel(habit) }}</span>
              <span class="strong">{{ progressValueLabel(habit) }}</span>
            </div>
            <ProgressBar
              :value="progressValue(habit)"
              :height="8"
              :color="habit.color || 'var(--mint)'"
              :aria-label="`${habit.name} progress`"
              style="margin-top: 5px"
            />
          </ClayCard>
        </div>

        <!-- Empty states -->
        <ClayCard v-else padding="lg">
          <EmptyState
            v-if="!habits.length"
            :icon="Sprout"
            title="Plant your first habit"
            text="Start tiny: a glass of water, two minutes of stretching, one page read. You can change it anytime."
            action-label="Create a habit"
            @action="openEditor()"
          />
          <EmptyState
            v-else-if="tab === 'today'"
            :icon="Coffee"
            title="A rest day for habits"
            text="Nothing is scheduled for today. Rest is part of the rhythm too."
            action-label="See all habits"
            :show-plus="false"
            @action="tab = 'all'"
          />
          <EmptyState
            v-else-if="tab === 'archived'"
            :icon="Archive"
            title="No archived habits"
            text="Habits you archive will wait quietly here. Their history stays safe."
            :show-plus="false"
          />
          <EmptyState
            v-else
            :icon="Sprout"
            title="No habits here yet"
            text="Create a new habit to start building your rhythm."
            action-label="Create a habit"
            @action="openEditor()"
          />
        </ClayCard>
      </template>
    </div>

    <!-- Habit editor -->
    <HabitEditorSheet v-model="editorOpen" :habit="editingHabit" />

    <!-- Habit detail sheet -->
    <ClaySheet
      v-model="detailOpen"
      :title="detailHabit?.name || 'Habit details'"
      :subtitle="detailHabit ? `${detailHabit.category} · ${scheduleSummary(detailHabit)}` : ''"
    >
      <template v-if="detailHabit">
        <div class="badge-row" style="margin-bottom: 12px">
          <span v-if="Number(detailHabit.archived)" class="badge">Archived</span>
          <span v-else-if="Number(detailHabit.paused)" class="badge">Paused</span>
          <span v-else class="badge badge--pastel">{{ detailHabit.stats.dueToday ? 'Due today' : 'On track' }}</span>
          <span v-if="detailHabit.reminder_time" class="badge"><Bell :size="11" /> {{ time(detailHabit.reminder_time) }}</span>
        </div>

        <p v-if="detailHabit.description" class="detail-desc">{{ detailHabit.description }}</p>

        <div class="detail-stats">
          <div class="detail-stat">
            <span class="tiny">Current streak</span>
            <strong>{{ detailHabit.stats.currentStreak }}</strong>
            <span class="tiny">{{ detailHabit.frequency_type === 'weekly' ? 'weeks' : 'days' }}</span>
          </div>
          <div class="detail-stat">
            <span class="tiny">Longest streak</span>
            <strong>{{ detailHabit.stats.longestStreak }}</strong>
            <span class="tiny">{{ detailHabit.frequency_type === 'weekly' ? 'weeks' : 'days' }}</span>
          </div>
          <div class="detail-stat">
            <span class="tiny">This week</span>
            <strong>{{ detailHabit.stats.weekRate }}%</strong>
            <span class="tiny">{{ detailHabit.stats.frequency_type === 'weekly' ? `${detailHabit.stats.weekCount}/${detailHabit.stats.weekTarget}` : `${detailHabit.stats.completedThisWeek}/${detailHabit.stats.scheduledThisWeek}` }}</span>
          </div>
          <div class="detail-stat">
            <span class="tiny">This month</span>
            <strong>{{ detailHabit.stats.monthRate }}%</strong>
            <span class="tiny">{{ detailHabit.stats.missedThisMonth }} missed</span>
          </div>
        </div>
        <p class="tiny" style="margin: 8px 2px 14px">
          {{ detailHabit.stats.total }} total {{ detailHabit.stats.total === 1 ? 'completion' : 'completions' }} since {{ date(detailHabit.start_date) }}.
          Tap a past or today's scheduled day below to update it.
        </p>

        <!-- Monthly calendar -->
        <div class="calendar-head">
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous month" @click="detailMonth = shiftMonth(detailMonth, -1)">
            <ChevronLeft :size="18" />
          </button>
          <strong class="calendar-title">{{ detailMonthLabel }}</strong>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Next month" @click="detailMonth = shiftMonth(detailMonth, 1)">
            <ChevronRight :size="18" />
          </button>
        </div>
        <div class="habit-calendar" role="grid" :aria-label="`Habit calendar for ${detailMonthLabel}`">
          <span v-for="label in weekdayLabels" :key="label" class="cal-weekday">{{ label.slice(0, 1) }}</span>
          <template v-for="cell in detailCalendar" :key="cell.key">
            <span v-if="!cell.iso" class="cal-day cal-day--blank"></span>
            <button
              v-else
              type="button"
              class="cal-day"
              :class="[`cal-day--${cell.state}`, { 'cal-day--today': cell.isToday }]"
              :disabled="cell.disabled"
              :aria-label="`${date(cell.iso)}: ${cell.stateLabel}`"
              :aria-pressed="cell.state === 'done'"
              @click="toggleCalendarDay(cell)"
            >
              <span>{{ cell.day }}</span>
              <Check v-if="cell.state === 'done'" :size="11" :stroke-width="3.4" />
              <span v-else-if="cell.state === 'missed'" class="cal-missed-dot"></span>
            </button>
          </template>
        </div>
        <div class="cal-legend">
          <span><i class="cal-legend-dot done"></i> Done</span>
          <span><i class="cal-legend-dot missed"></i> Missed</span>
          <span><i class="cal-legend-dot off"></i> Not scheduled</span>
        </div>

        <!-- Actions -->
        <div v-if="!Number(detailHabit.archived)" class="detail-actions">
          <button type="button" class="btn btn-soft btn-sm" @click="editDetailHabit">
            <Pencil :size="15" /> Edit
          </button>
          <button type="button" class="btn btn-soft btn-sm" @click="togglePaused">
            <component :is="Number(detailHabit.paused) ? Play : Pause" :size="15" />
            {{ Number(detailHabit.paused) ? 'Resume' : 'Pause' }}
          </button>
          <button type="button" class="btn btn-soft btn-sm" @click="archiveHabit(false)">
            <Archive :size="15" /> Archive
          </button>
          <button type="button" class="btn btn-soft btn-sm btn-danger-soft" @click="askDelete">
            <Trash2 :size="15" /> Delete
          </button>
        </div>
        <div v-else class="detail-actions">
          <button type="button" class="btn btn-soft btn-sm" @click="archiveHabit(true)">
            <RotateCcw :size="15" /> Restore habit
          </button>
          <button type="button" class="btn btn-soft btn-sm btn-danger-soft" @click="askDelete">
            <Trash2 :size="15" /> Delete
          </button>
        </div>
      </template>

      <template #footer>
        <button type="button" class="btn btn-primary btn-block" @click="detailOpen = false">Close</button>
      </template>
    </ClaySheet>

    <!-- Confirm sheet -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          {{ confirmState.confirmLabel }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import {
  Plus, Check, Flame, Trophy, CalendarCheck, Sprout, Coffee, Archive, Bell, ChevronLeft, ChevronRight,
  Pencil, Play, Pause, Trash2, RotateCcw, LoaderCircle
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import HabitEditorSheet from 'src/components/HabitEditorSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { WEEKDAYS_SHORT } from 'src/utils/constants'
import { habitDayState, parseScheduleDays } from 'src/utils/habitStats'
import { dayOfWeek, monthDates, monthKey, shiftMonth, todayISO } from 'src/utils/dates'
import { deleteHabitById, getHabitsWithStats, setHabitArchived, setHabitPaused, toggleHabitLog } from 'src/services/HabitService'

const ui = useUiStore()
const settings = useSettingsStore()
const { date, time } = useFormat()

const tabOptions = [
  { value: 'today', label: 'Today' },
  { value: 'all', label: 'All habits' },
  { value: 'archived', label: 'Archived' }
]

const tab = ref('today')
const loading = ref(true)
const loaded = ref(false)
const habits = ref([])
const today = ref(todayISO())

const editorOpen = ref(false)
const editingHabit = ref(null)

const detailOpen = ref(false)
const detailHabitId = ref(null)
const detailMonth = ref(monthKey(today.value))

const confirmState = reactive({ open: false, title: '', text: '', confirmLabel: 'Confirm', action: null })
const confirmBusy = ref(false)

const detailHabit = computed(() => habits.value.find(habit => habit.id === detailHabitId.value) || null)

const activeHabits = computed(() => habits.value.filter(habit => !Number(habit.archived) && !Number(habit.paused)))
const dueHabits = computed(() => activeHabits.value.filter(habit => habit.frequency_type === 'weekly' || habit.stats.scheduledToday || habit.stats.completedToday))

const summary = computed(() => {
  const active = activeHabits.value
  const due = dueHabits.value
  const done = due.filter(isDoneToday).length
  return {
    active: active.length,
    done,
    total: due.length,
    percent: due.length ? Math.round((done / due.length) * 100) : 0,
    bestStreak: active.reduce((best, habit) => Math.max(best, habit.stats.currentStreak), 0),
    totalCheckins: habits.value.reduce((sum, habit) => sum + Number(habit.stats.total || 0), 0)
  }
})

const heroMessage = computed(() => {
  if (!summary.value.total) return 'A gentle beginning'
  if (summary.value.percent >= 100) return 'All rituals complete'
  if (summary.value.percent > 0) return 'Building your rhythm'
  return 'Ready when you are'
})

const visibleHabits = computed(() => {
  if (tab.value === 'today') {
    return activeHabits.value
      .filter(habit => habit.frequency_type === 'weekly' || habit.stats.scheduledToday || habit.stats.completedToday)
      .slice()
      .sort((a, b) => Number(isDoneToday(a)) - Number(isDoneToday(b)) || Number(b.stats.dueToday) - Number(a.stats.dueToday) || a.id - b.id)
  }
  if (tab.value === 'archived') {
    return habits.value.filter(habit => Number(habit.archived))
  }
  return habits.value.filter(habit => !Number(habit.archived))
})

const weekdayLabels = computed(() =>
  Array.from({ length: 7 }, (_, index) => WEEKDAYS_SHORT[(Number(settings.weekStart) + index) % 7])
)

const detailMonthLabel = computed(() => {
  const d = new Date(`${detailMonth.value}-01T12:00:00`)
  return Number.isNaN(d.getTime()) ? detailMonth.value : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
})

const detailCalendar = computed(() => {
  const habit = detailHabit.value
  if (!habit) return []
  const [year, month] = detailMonth.value.split('-').map(Number)
  const firstISO = `${detailMonth.value}-01`
  const leading = (dayOfWeek(firstISO) - Number(settings.weekStart) + 7) % 7
  const cells = []
  for (let i = 0; i < leading; i += 1) cells.push({ key: `blank-${i}`, iso: '' })
  const logs = habit.logs || []
  const startDate = habit.start_date || today.value
  for (const iso of monthDates(year, month - 1)) {
    const state = habitDayState(habit, iso, logs, { today: today.value })
    const disabled = iso > today.value || iso < startDate || state === 'off' || state === 'upcoming'
    const stateLabel = {
      done: 'completed',
      missed: 'missed',
      due: 'due today',
      upcoming: 'upcoming',
      off: 'not scheduled',
      none: 'not scheduled'
    }[state] || state
    cells.push({
      key: iso,
      iso,
      day: Number(iso.slice(8, 10)),
      state,
      disabled,
      stateLabel,
      isToday: iso === today.value
    })
  }
  return cells
})

function isDoneToday(habit) {
  if (Number(habit.stats.completedToday)) return true
  return habit.frequency_type === 'weekly' && habit.stats.weekCount >= habit.stats.weekTarget
}

function canToggleToday(habit) {
  if (Number(habit.archived) || Number(habit.paused)) return false
  if (Number(habit.stats.completedToday)) return true
  if (habit.frequency_type === 'weekly') return habit.stats.weekCount < habit.stats.weekTarget
  return Boolean(habit.stats.scheduledToday)
}

function scheduleSummary(habit) {
  if (habit.frequency_type === 'weekly') return `${habit.target_frequency}× per week`
  if (habit.frequency_type === 'daily') return 'Every day'
  const days = parseScheduleDays(habit)
  if (days.length === 7) return 'Every day'
  return days.map(day => WEEKDAYS_SHORT[day]).join(', ')
}

function progressValue(habit) {
  if (Number(habit.paused) || Number(habit.archived)) return 0
  return Number(habit.stats.progressToday) || 0
}

function progressLabel(habit) {
  if (Number(habit.archived)) return 'Archived — history preserved'
  if (Number(habit.paused)) return 'Paused — resume when ready'
  if (habit.frequency_type === 'weekly') return 'Weekly target'
  if (habit.stats.completedToday) return 'Completed today'
  if (habit.stats.scheduledToday) return 'Scheduled today'
  return 'Rest day'
}

function progressValueLabel(habit) {
  if (Number(habit.archived) || Number(habit.paused)) return ''
  if (habit.frequency_type === 'weekly') return `${habit.stats.weekCount} of ${habit.stats.weekTarget}`
  return habit.stats.completedToday ? '100%' : '0%'
}

async function loadHabits() {
  try {
    today.value = todayISO()
    const rows = await getHabitsWithStats({ includeArchived: true })
    habits.value = rows
    loaded.value = true
  } catch (err) {
    console.error('[Dawn Planner] Habits failed to load:', err)
    ui.notify(err?.message || 'Habits could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

function openEditor(habit = null) {
  editingHabit.value = habit || null
  editorOpen.value = true
}

function openDetail(habit) {
  detailHabitId.value = habit.id
  detailMonth.value = monthKey(today.value)
  detailOpen.value = true
}

async function toggleToday(habit) {
  if (!canToggleToday(habit)) return
  try {
    await toggleHabitLog(habit.id, today.value, !Number(habit.stats.completedToday))
  } catch (err) {
    ui.notify(err?.message || 'The habit could not be updated.', 'error')
  }
}

async function toggleCalendarDay(cell) {
  if (!detailHabit.value || cell.disabled) return
  try {
    const isDone = cell.state === 'done'
    await toggleHabitLog(detailHabit.value.id, cell.iso, !isDone)
  } catch (err) {
    ui.notify(err?.message || 'That day could not be updated.', 'error')
  }
}

function editDetailHabit() {
  const habit = detailHabit.value
  detailOpen.value = false
  if (habit) openEditor(habit)
}

async function togglePaused() {
  const habit = detailHabit.value
  if (!habit) return
  try {
    await setHabitPaused(habit.id, !Number(habit.paused))
  } catch (err) {
    ui.notify(err?.message || 'The habit could not be updated.', 'error')
  }
}

async function archiveHabit(restore) {
  const habit = detailHabit.value
  if (!habit) return
  try {
    await setHabitArchived(habit.id, !restore)
    detailOpen.value = false
  } catch (err) {
    ui.notify(err?.message || 'The habit could not be updated.', 'error')
  }
}

function askDelete() {
  const habit = detailHabit.value
  if (!habit) return
  detailOpen.value = false
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this habit?',
    text: `“${habit.name}” and all of its check-in history will be removed from this device. This cannot be undone.`,
    confirmLabel: 'Delete habit',
    action: async () => {
      await deleteHabitById(habit.id)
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

onMounted(loadHabits)
watch(() => ui.tick, loadHabits)
watch(detailHabit, habit => {
  if (detailOpen.value && !habit) detailOpen.value = false
})
</script>

<style scoped>
.habit-hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

.hero-blob {
  position: absolute;
  width: 160px;
  height: 160px;
  border-radius: 50%;
  right: -56px;
  top: -70px;
  background: rgba(255, 255, 255, 0.25);
  pointer-events: none;
  z-index: 0;
}

.habit-hero-top {
  display: flex;
  align-items: center;
  gap: 13px;
  position: relative;
  z-index: 1;
}

.hero-ring-text {
  font-size: 1.25rem;
  font-weight: 800;
  line-height: 1;
}

.hero-ring-text small {
  font-size: 0.65em;
  font-weight: 800;
  opacity: 0.8;
}

.habit-hero :deep(.progress-ring__label) {
  color: var(--tone-ink);
}

.habit-hero :deep(.progress-ring__track) {
  stroke: rgba(255, 255, 255, 0.45);
}

.hero-heading {
  font-size: 1.22rem;
  font-weight: 800;
  line-height: 1.2;
  letter-spacing: -0.015em;
  margin-top: 3px;
}

.hero-sub {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--tone-ink-soft);
  margin-top: 4px;
}

.hero-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 16px;
  position: relative;
  z-index: 1;
}

.hero-stat {
  background: rgba(255, 255, 255, 0.32);
  border-radius: 15px;
  padding: 9px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 1px;
  color: var(--tone-ink);
}

.hero-stat strong {
  font-size: 1.15rem;
  font-weight: 800;
  line-height: 1.15;
}

.hero-stat span {
  font-size: 0.65rem;
  font-weight: 800;
  color: var(--tone-ink-soft);
  line-height: 1.25;
}

.habit-card--paused {
  opacity: 0.78;
}

.habit-card-head {
  display: flex;
  align-items: center;
  gap: 11px;
}

.habit-icon {
  width: 48px;
  height: 48px;
  border-radius: 17px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 4px 5px 11px rgba(169, 120, 98, 0.16), -2px -2px 6px rgba(255, 255, 255, 0.6), inset 1px 1px 2px rgba(255, 255, 255, 0.5);
}

.habit-name {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.3;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  overflow-wrap: anywhere;
}

.habit-sub {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 2px;
}

.habit-check {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
}

.habit-check:disabled {
  opacity: 0.42;
  cursor: default;
}

.habit-desc {
  font-size: 0.82rem;
  line-height: 1.45;
  color: var(--text-soft);
  margin-top: 9px;
}

.habit-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 11px;
}

.habit-stat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 9px;
  border-radius: 11px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--text-soft);
}

.habit-stat strong {
  font-size: 0.78rem;
  font-weight: 800;
  color: var(--text);
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 16px;
}

.detail-desc {
  font-size: 0.86rem;
  line-height: 1.5;
  color: var(--text-soft);
  margin-bottom: 12px;
}

.detail-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 7px;
}

.detail-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  text-align: center;
  background: var(--surface-muted);
  border-radius: 15px;
  padding: 9px 4px;
  box-shadow: var(--clay-inset);
}

.detail-stat strong {
  font-size: 1.08rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--text);
}

.detail-stat .tiny {
  font-size: 0.62rem;
  line-height: 1.2;
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.calendar-title {
  font-size: 0.92rem;
  font-weight: 800;
}

.habit-calendar {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 5px;
}

.cal-weekday {
  text-align: center;
  font-size: 0.66rem;
  font-weight: 800;
  color: var(--text-faint);
  text-transform: uppercase;
  padding-bottom: 2px;
}

.cal-day {
  aspect-ratio: 1;
  border: 0;
  border-radius: 12px;
  background: var(--surface-muted);
  color: var(--text-soft);
  font: inherit;
  font-size: 0.74rem;
  font-weight: 800;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  cursor: pointer;
  box-shadow: var(--clay-inset);
  transition: transform 0.12s ease, background 0.15s ease;
  position: relative;
  min-width: 0;
}

.cal-day:active:not(:disabled) {
  transform: scale(0.92);
}

.cal-day--blank {
  background: transparent;
  box-shadow: none;
  cursor: default;
}

.cal-day:disabled {
  cursor: default;
  opacity: 0.55;
}

.cal-day--done {
  background: var(--mint);
  color: var(--tone-ink);
  box-shadow: 2px 3px 6px rgba(169, 120, 98, 0.16), inset 1px 1px 2px rgba(255, 255, 255, 0.45);
  opacity: 1 !important;
}

.cal-day--missed {
  background: rgba(245, 201, 217, 0.55);
  color: var(--tone-ink);
  opacity: 1 !important;
}

.cal-day--due {
  background: var(--butter);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay), 2px 3px 6px rgba(169, 120, 98, 0.18);
  opacity: 1 !important;
}

.cal-day--today {
  outline: 2px solid var(--clay);
  outline-offset: 1px;
}

.cal-day--today:not(.cal-day--done):not(.cal-day--due) {
  color: var(--clay-strong);
  opacity: 1;
}

.cal-missed-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--clay);
}

.cal-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 10px;
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--text-soft);
}

.cal-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.cal-legend-dot {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  display: inline-block;
}

.cal-legend-dot.done {
  background: var(--mint);
}

.cal-legend-dot.missed {
  background: rgba(245, 201, 217, 0.85);
}

.cal-legend-dot.off {
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.detail-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 16px;
}

.btn-danger-soft {
  color: var(--danger);
  background: rgba(207, 101, 101, 0.1);
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
