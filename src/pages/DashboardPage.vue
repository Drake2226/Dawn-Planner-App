<template>
  <q-page class="page page--with-fab">
    <header class="home-header">
      <div class="row grow" style="min-width: 0">
        <BrandMark :size="46" />
        <div class="grow">
          <p class="eyebrow">Your day at a glance</p>
          <h1 class="home-title">{{ greetingText }}{{ settings.name ? `, ${settings.name}` : '' }}</h1>
        </div>
      </div>
      <div class="row" style="gap: 8px; flex-shrink: 0">
        <button type="button" class="icon-btn" aria-label="Search everything" @click="router.push('/search')">
          <Search :size="19" />
        </button>
        <button
          type="button"
          class="icon-btn"
          :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
          @click="toggleTheme"
        >
          <Sun v-if="isDark" :size="19" />
          <Moon v-else :size="19" />
        </button>
      </div>
    </header>

    <p class="home-date">{{ formatLongDate(today) }}</p>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering your day…</p>
    </div>

    <ClayCard v-else-if="error && !loaded" padding="lg" class="center">
      <div class="empty-state">
        <div class="empty-state__icon" style="background: var(--rose); color: var(--tone-ink)">
          <CircleAlert :size="28" />
        </div>
        <p class="empty-state__title">We could not load your day</p>
        <p class="empty-state__text">{{ error }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="loadData">Try again</button>
      </div>
    </ClayCard>

    <div v-else class="stack">
      <!-- Hero -->
      <ClayCard tone="lavender" padding="lg" class="hero-card">
        <span class="hero-blob hero-blob--one" aria-hidden="true"></span>
        <span class="hero-blob hero-blob--two" aria-hidden="true"></span>

        <div class="hero-top">
          <div class="grow">
            <p class="eyebrow">Daily progress</p>
            <h2 class="hero-heading">{{ heroMessage }}</h2>
            <p class="hero-sub">
              {{ completedToday }} of {{ totalToday }} {{ totalToday === 1 ? 'task' : 'tasks' }} complete
              <template v-if="overdueCount"> · {{ overdueCount }} overdue</template>
            </p>
          </div>
          <ProgressRing :value="taskPercent" :size="88" :stroke="9" color="#A97862" aria-label="Today's task completion">
            <span class="hero-ring-text">{{ taskPercent }}<small>%</small></span>
          </ProgressRing>
        </div>

        <div class="quick-actions">
          <button
            v-for="action in quickActions"
            :key="action.type"
            type="button"
            class="quick-action"
            @click="ui.quickAdd(action.type)"
          >
            <span class="quick-action__icon"><component :is="action.icon" :size="19" /></span>
            <span>{{ action.label }}</span>
          </button>
        </div>

        <button v-if="data.level" type="button" class="hero-level" @click="router.push('/achievements')">
          <div class="row-between">
            <span class="row" style="gap: 6px"><Sparkles :size="15" /> Level {{ data.level.level }} · {{ data.level.xp }} XP</span>
            <span>{{ data.level.xpRemaining }} XP to next</span>
          </div>
          <ProgressBar :value="data.level.progressPercent" :height="6" color="rgba(68, 59, 64, 0.5)" />
        </button>
      </ClayCard>

      <!-- Overdue -->
      <ClayCard v-if="overdueCount" tone="peach" padding="sm" interactive role="button" tabindex="0" @click="router.push('/planner?overdue=1')" @keydown.enter="router.push('/planner?overdue=1')">
        <div class="row">
          <span class="icon-bubble icon-bubble--sm" style="background: rgba(255,255,255,.45); color: var(--tone-ink); box-shadow: none">
            <AlarmClock :size="18" />
          </span>
          <div class="grow">
            <p class="strong" style="font-size: 0.9rem">{{ overdueCount }} overdue {{ overdueCount === 1 ? 'task needs' : 'tasks need' }} a new day</p>
            <p class="tiny">Give them a fresh date in Planner.</p>
          </div>
          <ChevronRight :size="18" />
        </div>
      </ClayCard>

      <!-- Mood + Journal -->
      <div class="dash-grid-2">
        <ClayCard tone="butter" padding="sm" interactive role="button" tabindex="0" @click="moodSheetOpen = true" @keydown.enter="moodSheetOpen = true">
          <div class="row-between">
            <span class="eyebrow">Today's mood</span>
            <span class="mini-emoji">{{ moodInfo?.emoji || '🙂' }}</span>
          </div>
          <p class="mini-title">{{ moodInfo ? moodInfo.label : 'How are you?' }}</p>
          <p class="mini-sub">{{ moodInfo ? 'Tap to update your mood' : 'Tap to log how you feel' }}</p>
        </ClayCard>

        <ClayCard tone="mint" padding="sm" interactive role="button" tabindex="0" @click="openJournal" @keydown.enter="openJournal">
          <div class="row-between">
            <span class="eyebrow">Journal</span>
            <span class="mini-icon"><NotebookPen :size="19" /></span>
          </div>
          <p class="mini-title">{{ journalTitle }}</p>
          <p class="mini-sub">{{ data.journalEntries.length ? 'Tap to continue writing' : 'A few private lines help' }}</p>
        </ClayCard>
      </div>

      <!-- Today's schedule -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 8px">
          <h2 class="section-title">Today's schedule</h2>
          <router-link to="/calendar" class="text-link">Calendar <ChevronRight :size="14" /></router-link>
        </div>
        <div v-if="scheduleItems.length" class="stack-sm">
          <button
            v-for="item in visibleSchedule"
            :key="item.key"
            type="button"
            class="timeline-row"
            :class="{ done: item.done }"
            @click="openScheduleItem(item)"
          >
            <span class="timeline-time">{{ item.timeLabel }}</span>
            <span class="timeline-dot" :style="{ background: item.color || '#DCD2FF' }"></span>
            <span class="grow">
              <span class="timeline-title truncate">{{ item.title }}</span>
              <span class="timeline-sub">{{ item.type === 'event' ? 'Event' : 'Task' }} · {{ item.category }}</span>
            </span>
            <ChevronRight :size="16" class="muted" />
          </button>
          <button
            v-if="scheduleItems.length > visibleSchedule.length"
            type="button"
            class="text-link"
            style="align-self: flex-start"
            @click="router.push('/planner')"
          >
            +{{ scheduleItems.length - visibleSchedule.length }} more today
          </button>
        </div>
        <EmptyState
          v-else
          :icon="CalendarClock"
          title="A clear page for today"
          text="No events or timed tasks yet. Add something only if it matters."
          action-label="Add event"
          @action="ui.quickAdd('event')"
        />
      </ClayCard>

      <!-- Daily priorities -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 6px">
          <h2 class="section-title">Daily priorities</h2>
          <button type="button" class="text-link" @click="ui.quickAdd('task')"><Plus :size="14" /> Add</button>
        </div>
        <div v-if="priorityTasks.length">
          <div v-for="task in priorityTasks" :key="task.id" class="list-item">
            <button
              type="button"
              class="check check--round"
              role="checkbox"
              :aria-checked="false"
              :aria-label="`Complete task ${task.title}`"
              @click="completeTask(task)"
            >
              <Check :size="15" :stroke-width="3" />
            </button>
            <button type="button" class="list-main priority-main" style="border: 0; background: transparent; text-align: left; padding: 0; cursor: pointer" @click="router.push({ path: '/planner', query: { task: task.id } })">
              <span class="list-title">{{ task.title }}</span>
              <span class="list-sub">{{ task.category }}<template v-if="task.start_time"> · {{ time(task.start_time) }}</template></span>
            </button>
            <span class="badge" :class="`badge--${task.priority}`">{{ priorityLabel(task.priority) }}</span>
          </div>
        </div>
        <EmptyState
          v-else-if="totalToday > 0"
          :icon="CheckCircle2"
          title="All priorities complete"
          text="Enjoy the breathing room. You showed up today."
          :show-plus="false"
        />
        <EmptyState
          v-else
          :icon="ListTodo"
          title="No priorities yet"
          text="Choose one to three things that would make today feel good."
          action-label="Add a task"
          @action="ui.quickAdd('task')"
        />
      </ClayCard>

      <!-- Habits overview -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 8px">
          <h2 class="section-title">Habits</h2>
          <router-link to="/habits" class="text-link">All habits <ChevronRight :size="14" /></router-link>
        </div>
        <template v-if="activeHabits.length">
          <div class="habit-overview-head">
            <ProgressRing :value="habitSummary.percent" :size="54" :stroke="6" color="var(--clay)" aria-label="Habit completion today" />
            <div class="grow">
              <p class="strong">{{ habitSummary.done }} of {{ habitSummary.total }} habits done</p>
              <p class="tiny">Small steps, repeated gently.</p>
            </div>
          </div>
          <div class="stack-sm">
            <div v-for="habit in activeHabits" :key="habit.id" class="habit-row">
              <span class="icon-bubble icon-bubble--sm" :style="{ background: habit.color, color: 'var(--tone-ink)' }">
                <AppIcon :name="habit.icon" :size="17" />
              </span>
              <div class="grow">
                <p class="list-title">{{ habit.name }}</p>
                <p class="list-sub">{{ habitSubtitle(habit) }}</p>
              </div>
              <button
                type="button"
                class="check check--round"
                role="checkbox"
                :aria-checked="Boolean(Number(habit.stats.completedToday))"
                :disabled="!canToggleHabit(habit)"
                :aria-label="`Toggle habit ${habit.name} for today`"
                @click="toggleHabit(habit)"
              >
                <Check :size="15" :stroke-width="3" />
              </button>
            </div>
          </div>
        </template>
        <EmptyState
          v-else
          :icon="Sprout"
          title="Plant your first habit"
          text="Start tiny: a glass of water, a short walk, a page read."
          action-label="Create a habit"
          @action="router.push('/habits')"
        />
      </ClayCard>

      <!-- Upcoming events -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 8px">
          <h2 class="section-title">Upcoming events</h2>
          <router-link to="/calendar" class="text-link">See calendar <ChevronRight :size="14" /></router-link>
        </div>
        <div v-if="data.upcoming.length" class="stack-sm">
          <button
            v-for="event in data.upcoming"
            :key="event.occurrence_key || `event-${event.id}`"
            type="button"
            class="upcoming-row"
            @click="router.push({ path: '/calendar', query: { event: event.id, date: event.occurrence_date } })"
          >
            <span class="date-chip">
              <strong>{{ dayNumber(event.start_at) }}</strong>
              <small>{{ monthShort(event.start_at) }}</small>
            </span>
            <span class="grow">
              <span class="list-title truncate">{{ event.title }}</span>
              <span class="list-sub">{{ relativeDay(event.occurrence_date) }} · {{ eventTimeLabel(event) }}</span>
            </span>
            <span class="dot" :style="{ background: event.color || '#DCD2FF' }"></span>
          </button>
        </div>
        <EmptyState
          v-else
          :icon="CalendarDays"
          title="Nothing coming up"
          text="Your next seven days are open."
          action-label="Add event"
          @action="ui.quickAdd('event')"
        />
      </ClayCard>

      <!-- Finance overview -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 6px">
          <h2 class="section-title">Money this month</h2>
          <router-link to="/finance" class="text-link">Details <ChevronRight :size="14" /></router-link>
        </div>
        <template v-if="data.finance">
          <p class="money-balance" :class="{ negative: data.finance.summary.balance < 0 }">{{ money(data.finance.summary.balance) }}</p>
          <p class="tiny">Net this month · {{ monthLabel }}</p>
          <div class="money-grid">
            <div class="money-cell">
              <span class="tiny">Income</span>
              <strong class="positive">{{ money(data.finance.summary.income) }}</strong>
            </div>
            <div class="money-cell">
              <span class="tiny">Expenses</span>
              <strong>{{ money(data.finance.summary.expenses) }}</strong>
            </div>
            <div class="money-cell">
              <span class="tiny">Budget left</span>
              <strong>{{ data.finance.summary.budget > 0 ? money(data.finance.summary.remainingBudget) : 'Not set' }}</strong>
            </div>
          </div>
          <template v-if="data.finance.summary.budget > 0">
            <div class="row-between tiny" style="margin-top: 10px">
              <span>Monthly budget used</span>
              <span class="strong">{{ Math.round(data.finance.summary.budgetUsedPercent) }}%</span>
            </div>
            <ProgressBar
              :value="Math.min(100, data.finance.summary.budgetUsedPercent)"
              :color="data.finance.summary.budgetUsedPercent > 100 ? 'var(--danger)' : 'var(--mint)'"
              :height="8"
              style="margin-top: 5px"
            />
          </template>
        </template>
      </ClayCard>

      <!-- Weekly productivity -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 8px">
          <h2 class="section-title">This week's rhythm</h2>
          <router-link to="/weekly" class="text-link">Weekly plan <ChevronRight :size="14" /></router-link>
        </div>
        <div class="row-between" style="margin-bottom: 8px">
          <div>
            <p class="mini-title">{{ data.weekly.completed }} of {{ data.weekly.total }} tasks done</p>
            <p class="tiny">{{ data.weekly.percent }}% complete this week</p>
          </div>
          <span class="badge badge--pastel">{{ data.weekly.percent }}%</span>
        </div>
        <ProgressBar :value="data.weekly.percent" :height="8" color="var(--lavender)" />
        <div class="week-bars" aria-label="Completed tasks per day this week">
          <div v-for="day in data.weekly.days" :key="day.iso" class="week-bar-col">
            <div class="week-bar-track">
              <div class="week-bar-fill" :class="{ today: day.isToday }" :style="{ height: day.height + '%' }"></div>
            </div>
            <span class="week-bar-label" :class="{ today: day.isToday }">{{ day.label }}</span>
          </div>
        </div>
      </ClayCard>

      <!-- Quote -->
      <ClayCard tone="butter" padding="md" class="quote-card">
        <Quote :size="24" class="quote-icon" />
        <p class="quote-text">{{ quote.text }}</p>
        <p class="quote-author">— {{ quote.author }}</p>
      </ClayCard>

      <div class="privacy-note">
        <ShieldCheck :size="15" />
        <span>All of this lives only on your device. No cloud, no tracking.</span>
      </div>
    </div>

    <MoodSheet
      v-model="moodSheetOpen"
      :date="today"
      :current-mood="data.moodLog?.mood || ''"
      :current-note="data.moodLog?.note || ''"
      :current-intensity="data.moodLog?.intensity ?? null"
    />
    <JournalEditorSheet v-model="journalSheetOpen" :entry="journalEntry" :default-date="today" />
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import {
  Search, Sun, Moon, Sparkles, AlarmClock, NotebookPen, ChevronRight, CalendarClock, Plus, Check,
  CircleAlert, CheckCircle2, ListTodo, Sprout, CalendarDays, Quote, ShieldCheck, Receipt
} from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import BrandMark from 'src/components/BrandMark.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import MoodSheet from 'src/components/MoodSheet.vue'
import JournalEditorSheet from 'src/components/JournalEditorSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { getDayTasks, toggleTaskComplete } from 'src/services/TaskService'
import { getEventsForRange } from 'src/services/EventService'
import { getHabitsWithStats, toggleHabitLog } from 'src/services/HabitService'
import { getJournalEntriesByDate, getMoodByDate } from 'src/database/repositories/journalRepository'
import { getMonthFinance } from 'src/services/FinanceService'
import { getProgress } from 'src/database/repositories/gamificationRepository'
import { listAllTasks, listTasksInRange } from 'src/database/repositories/taskRepository'
import { levelInfo } from 'src/utils/gamification'
import { PRIORITIES, WEEKDAYS_SHORT } from 'src/utils/constants'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { quoteForDate } from 'src/utils/quotes'
import {
  addDays, datesInRange, endOfWeek, formatLongDate, formatRelativeDay, greeting, monthKey,
  startOfWeek, todayISO
} from 'src/utils/dates'

const router = useRouter()
const $q = useQuasar()
const ui = useUiStore()
const settings = useSettingsStore()
const moodStore = useMoodStore()
const { money, time } = useFormat()

const today = ref(todayISO())
const loading = ref(true)
const loaded = ref(false)
const error = ref('')
const moodSheetOpen = ref(false)
const journalSheetOpen = ref(false)

const data = reactive({
  tasks: [],
  eventsToday: [],
  schedule: [],
  upcoming: [],
  habits: [],
  moodLog: null,
  journalEntries: [],
  finance: null,
  weekly: { completed: 0, total: 0, percent: 0, days: [] },
  level: null,
  overdueCount: 0
})

const quickActions = [
  { type: 'task', label: 'Task', icon: ListTodo },
  { type: 'event', label: 'Event', icon: CalendarClock },
  { type: 'journal', label: 'Journal', icon: NotebookPen },
  { type: 'expense', label: 'Expense', icon: Receipt }
]

const isDark = computed(() => $q.dark.isActive)
const greetingText = computed(() => greeting())

const totalToday = computed(() => data.tasks.filter(task => task.status !== 'cancelled').length)
const completedToday = computed(() => data.tasks.filter(task => task.status === 'completed').length)
const taskPercent = computed(() => (totalToday.value ? Math.round((completedToday.value / totalToday.value) * 100) : 0))

const heroMessage = computed(() => {
  if (totalToday.value > 0 && taskPercent.value >= 100) return 'Everything is done. Beautiful.'
  if (taskPercent.value >= 50) return 'More than halfway there.'
  if (totalToday.value > 0) return 'One gentle step at a time.'
  return 'A fresh page for today.'
})

const overdueCount = computed(() => data.overdueCount)
const moodInfo = computed(() => (data.moodLog ? moodStore.meta(data.moodLog.mood) : null))
const journalEntry = computed(() => data.journalEntries[0] || null)
const journalTitle = computed(() => {
  const count = data.journalEntries.length
  if (!count) return 'Write today’s page'
  return count === 1 ? '1 page today' : `${count} pages today`
})
const monthLabel = computed(() => {
  const d = new Date()
  return d.toLocaleDateString('en-US', { month: 'long' })
})

const scheduleItems = computed(() => data.schedule)
const visibleSchedule = computed(() => data.schedule.slice(0, 5))

const priorityOrder = { urgent: 0, high: 1, medium: 2, low: 3 }
const priorityTasks = computed(() =>
  data.tasks
    .filter(task => ['pending', 'in_progress'].includes(task.status))
    .slice()
    .sort((a, b) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2) || String(a.start_time || '99:99').localeCompare(String(b.start_time || '99:99')))
    .slice(0, 3)
)

const activeHabits = computed(() => {
  const list = data.habits.filter(habit => !Number(habit.archived) && !Number(habit.paused))
  return list.sort((a, b) => Number(b.stats.dueToday || b.stats.completedToday) - Number(a.stats.dueToday || a.stats.completedToday) || a.id - b.id)
})

const habitSummary = computed(() => {
  const relevant = activeHabits.value.filter(habit => habit.stats.scheduledToday || habit.stats.frequencyType === 'weekly')
  const done = relevant.filter(habit => isHabitDone(habit)).length
  return { done, total: relevant.length, percent: relevant.length ? Math.round((done / relevant.length) * 100) : 0 }
})

const quote = computed(() => quoteForDate(today.value))

function isHabitDone(habit) {
  if (Number(habit.stats.completedToday)) return true
  return habit.stats.frequencyType === 'weekly' && habit.stats.weekCount >= habit.stats.weekTarget
}

function canToggleHabit(habit) {
  if (Number(habit.archived) || Number(habit.paused)) return false
  if (Number(habit.stats.completedToday)) return true
  if (habit.stats.frequencyType === 'weekly') return habit.stats.weekCount < habit.stats.weekTarget
  return Boolean(habit.stats.scheduledToday)
}

function habitSubtitle(habit) {
  const stats = habit.stats
  const streak = stats.currentStreak ? `🔥 ${stats.currentStreak} ${stats.frequencyType === 'weekly' ? (stats.currentStreak === 1 ? 'week' : 'weeks') : (stats.currentStreak === 1 ? 'day' : 'days')}` : 'Start today'
  if (stats.frequencyType === 'weekly') return `${stats.weekCount}/${stats.weekTarget} this week · ${streak}`
  if (!stats.scheduledToday) return `Rest day · ${streak}`
  return stats.completedToday ? `Done today · ${streak}` : `Today · ${streak}`
}

function priorityColor(priority) {
  return PRIORITIES.find(item => item.value === priority)?.color || 'var(--surface-muted)'
}

function priorityLabel(priority) {
  return PRIORITIES.find(item => item.value === priority)?.label || 'Medium'
}

function dayNumber(value) {
  return String(Number(String(value).slice(8, 10)) || '')
}

function monthShort(value) {
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`)
  return date.toLocaleDateString('en-US', { month: 'short' })
}

function eventTimeLabel(event) {
  if (Number(event.all_day)) return 'All day'
  return `${time(event.start_at)}`
}

async function loadData() {
  const loadId = Date.now() + Math.random()
  window.__dawnLoadId = loadId
  if (!loaded.value) loading.value = true
  error.value = ''
  try {
    today.value = todayISO()
    const date = today.value
    const yesterday = addDays(date, -1)
    const weekStart = startOfWeek(date, settings.weekStart)
    const weekEnd = endOfWeek(date, settings.weekStart)
    const month = monthKey(date)

    const [
      tasks,
      eventsToday,
      upcoming,
      habits,
      moodLog,
      journalEntries,
      finance,
      progress,
      allTasks,
      weekTasks,
      overdueCandidateTasks
    ] = await Promise.all([
      getDayTasks(date),
      getEventsForRange(date, date),
      getEventsForRange(addDays(date, 1), addDays(date, 7)),
      getHabitsWithStats(),
      getMoodByDate(date),
      getJournalEntriesByDate(date),
      getMonthFinance(month),
      getProgress(),
      listAllTasks(),
      listTasksInRange(weekStart, weekEnd),
      listAllTasks()
    ])

    if (window.__dawnLoadId !== loadId) return

    const taskRows = tasks.map(task => ({ ...task }))
    const schedule = []
    for (const event of eventsToday) {
      schedule.push({
        key: `event-${event.occurrence_key || event.id}`,
        type: 'event',
        id: event.id,
        title: event.title,
        category: event.category || 'Personal',
        color: event.color || '#C9E1FA',
        timeLabel: Number(event.all_day) ? 'All day' : time(event.start_at),
        sortTime: Number(event.all_day) ? '00:00' : String(event.start_at).slice(11, 16),
        allDay: Boolean(Number(event.all_day)),
        done: false,
        date: event.occurrence_date
      })
    }
    for (const task of taskRows) {
      if (task.status === 'cancelled') continue
      const hasTime = Boolean(task.start_time || task.end_time)
      schedule.push({
        key: `task-${task.id}`,
        type: 'task',
        id: task.id,
        title: task.title,
        category: task.category || 'Personal',
        color: task.color || '#FFC9B5',
        timeLabel: task.start_time ? (task.end_time ? `${time(task.start_time)} – ${time(task.end_time)}` : time(task.start_time)) : 'Anytime',
        sortTime: task.start_time || '99:99',
        allDay: !hasTime,
        done: task.status === 'completed',
        date
      })
    }
    schedule.sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? 1 : -1
      return a.sortTime.localeCompare(b.sortTime)
    })

    const weekDays = datesInRange(weekStart, weekEnd)
    const perDay = weekDays.map(iso => {
      const dayTasks = weekTasks.filter(task => task.due_date === iso && task.status !== 'cancelled')
      const done = dayTasks.filter(task => task.status === 'completed').length
      return { iso, label: WEEKDAYS_SHORT[new Date(`${iso}T12:00:00`).getDay()].slice(0, 1), count: done, total: dayTasks.length, isToday: iso === date }
    })
    const maxCount = Math.max(1, ...perDay.map(day => day.count))
    const weeklyDays = perDay.map(day => ({
      ...day,
      height: day.count > 0 ? Math.max(18, Math.round((day.count / maxCount) * 100)) : 0
    }))
    const weekValid = weekTasks.filter(task => task.status !== 'cancelled')
    const weekly = {
      completed: weekValid.filter(task => task.status === 'completed').length,
      total: weekValid.length,
      percent: weekValid.length ? Math.round((weekValid.filter(task => task.status === 'completed').length / weekValid.length) * 100) : 0,
      days: weeklyDays
    }

    const overdue = allTasks.filter(task => task.due_date < date && ['pending', 'in_progress'].includes(task.status))
    const overdueCountValue = overdue.length

    data.tasks = taskRows
    data.eventsToday = eventsToday
    data.schedule = schedule
    data.upcoming = upcoming.slice(0, 3)
    data.habits = habits
    data.moodLog = moodLog
    data.journalEntries = journalEntries
    data.finance = finance
    data.weekly = weekly
    data.overdueCount = overdueCountValue
    data.level = settings.gamification ? levelInfo(progress.xp) : null
    loaded.value = true
    loading.value = false
  } catch (err) {
    console.error('[Dawn Planner] Dashboard failed to load:', err)
    error.value = err?.message || 'Please try again.'
    loading.value = false
  }
}

async function completeTask(task) {
  try {
    await toggleTaskComplete(task.id, true)
  } catch (err) {
    ui.notify(err?.message || 'The task could not be completed.', 'error')
  }
}

async function toggleHabit(habit) {
  try {
    const next = !Number(habit.stats.completedToday)
    await toggleHabitLog(habit.id, today.value, next)
  } catch (err) {
    ui.notify(err?.message || 'The habit could not be updated.', 'error')
  }
}

function openJournal() {
  journalSheetOpen.value = true
}

function openScheduleItem(item) {
  if (item.type === 'event') {
    router.push({ path: '/calendar', query: { event: item.id, date: item.date || today.value } })
  } else {
    router.push({ path: '/planner', query: { task: item.id } })
  }
}

async function toggleTheme() {
  await settings.update({ theme: isDark.value ? 'light' : 'dark' })
}

onMounted(() => {
  moodStore.load()
  loadData()
})
watch(() => ui.tick, loadData)
</script>

<style scoped>
.home-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.home-title {
  font-size: 1.34rem;
  font-weight: 800;
  line-height: 1.18;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.home-date {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--text-soft);
  margin: 10px 2px 16px;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 64px 16px;
}

.hero-card {
  overflow: hidden;
  isolation: isolate;
}

.hero-top {
  display: flex;
  align-items: center;
  gap: 12px;
  position: relative;
  z-index: 1;
}

.hero-heading {
  font-size: 1.28rem;
  line-height: 1.2;
  font-weight: 800;
  letter-spacing: -0.015em;
  margin-top: 3px;
}

.hero-sub {
  font-size: 0.83rem;
  font-weight: 700;
  color: var(--tone-ink-soft);
  margin-top: 5px;
}

.hero-ring-text {
  font-size: 1.32rem;
  font-weight: 800;
  line-height: 1;
}

.hero-ring-text small {
  font-size: 0.62em;
  font-weight: 800;
}

.hero-card :deep(.progress-ring__label) {
  color: var(--tone-ink);
}

.hero-card :deep(.progress-ring__track) {
  stroke: rgba(255, 255, 255, 0.45);
}

.hero-blob {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
  z-index: 0;
}

.hero-blob--one {
  width: 150px;
  height: 150px;
  right: -46px;
  top: -64px;
  background: rgba(255, 255, 255, 0.25);
}

.hero-blob--two {
  width: 100px;
  height: 100px;
  left: -34px;
  bottom: -48px;
  background: rgba(255, 201, 181, 0.35);
}

.quick-actions {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-top: 18px;
  position: relative;
  z-index: 1;
}

.quick-action {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 2px 4px;
  border: 0;
  background: transparent;
  color: var(--tone-ink);
  font-size: 0.71rem;
  font-weight: 800;
  cursor: pointer;
  border-radius: 16px;
  transition: transform 0.12s ease;
}

.quick-action:active {
  transform: scale(0.93);
}

.quick-action__icon {
  width: 42px;
  height: 42px;
  border-radius: 15px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.5);
  color: var(--tone-ink);
  box-shadow: 3px 4px 9px rgba(76, 64, 102, 0.16), -2px -2px 6px rgba(255, 255, 255, 0.55), inset 1px 1px 2px rgba(255, 255, 255, 0.6);
}

.quick-action:active .quick-action__icon {
  box-shadow: inset 2px 2px 5px rgba(76, 64, 102, 0.18);
}

.hero-level {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  margin-top: 14px;
  padding: 10px 12px;
  border: 0;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.3);
  color: var(--tone-ink);
  font-size: 0.75rem;
  font-weight: 800;
  cursor: pointer;
  text-align: left;
  position: relative;
  z-index: 1;
}

.hero-level:active {
  background: rgba(255, 255, 255, 0.45);
}

.dash-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.mini-emoji {
  font-size: 1.6rem;
  line-height: 1;
}

.mini-icon {
  width: 30px;
  height: 30px;
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.45);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--tone-ink);
}

.mini-title {
  font-size: 0.94rem;
  font-weight: 800;
  line-height: 1.25;
  margin-top: 9px;
}

.mini-sub {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--tone-ink-soft, var(--text-soft));
  margin-top: 3px;
  line-height: 1.3;
}

.timeline-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  padding: 7px 2px;
  border-radius: 12px;
  cursor: pointer;
  color: var(--text);
}

.timeline-row:active {
  background: var(--surface-muted);
}

.timeline-row.done .timeline-title {
  text-decoration: line-through;
  opacity: 0.6;
}

.timeline-time {
  width: 66px;
  flex-shrink: 0;
  font-size: 0.72rem;
  font-weight: 800;
  color: var(--text-soft);
  line-height: 1.3;
}

.timeline-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}

.timeline-title {
  display: block;
  font-size: 0.9rem;
  font-weight: 800;
  line-height: 1.3;
}

.timeline-sub {
  display: block;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-soft);
  margin-top: 1px;
}

.priority-main {
  display: block;
}

.priority-main .list-title,
.priority-main .list-sub {
  display: block;
}

.habit-overview-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}

.habit-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 0;
}

.habit-row .list-title,
.habit-row .list-sub {
  display: block;
}

.habit-row .check:disabled {
  opacity: 0.45;
  cursor: default;
}

.upcoming-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  padding: 6px 0;
  color: var(--text);
  cursor: pointer;
  border-radius: 14px;
}

.upcoming-row .list-title,
.upcoming-row .list-sub {
  display: block;
}

.date-chip {
  width: 44px;
  height: 48px;
  border-radius: 15px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 1.05;
}

.date-chip strong {
  font-size: 1.05rem;
  font-weight: 800;
}

.date-chip small {
  font-size: 0.62rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-soft);
}

.money-balance {
  font-size: 1.72rem;
  font-weight: 800;
  letter-spacing: -0.025em;
  line-height: 1.15;
  margin-top: 2px;
}

.money-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 12px;
}

.money-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: var(--surface-muted);
  border-radius: 14px;
  padding: 8px 9px;
  box-shadow: var(--clay-inset);
  min-width: 0;
}

.money-cell strong {
  font-size: 0.82rem;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.week-bars {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 8px;
  margin-top: 14px;
  align-items: end;
}

.week-bar-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.week-bar-track {
  width: 100%;
  height: 58px;
  border-radius: 10px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  display: flex;
  align-items: flex-end;
  overflow: hidden;
  padding: 3px;
  box-sizing: border-box;
}

.week-bar-fill {
  width: 100%;
  border-radius: 8px;
  background: var(--lavender);
  transition: height 0.5s cubic-bezier(0.22, 1, 0.36, 1);
  min-height: 0;
}

.week-bar-fill.today {
  background: var(--clay);
}

.week-bar-label {
  font-size: 0.66rem;
  font-weight: 800;
  color: var(--text-faint);
}

.week-bar-label.today {
  color: var(--clay-strong);
}

.quote-card {
  text-align: left;
  overflow: hidden;
}

.quote-icon {
  opacity: 0.55;
  margin-bottom: 4px;
}

.quote-text {
  font-size: 1.02rem;
  font-weight: 800;
  line-height: 1.45;
  letter-spacing: -0.005em;
}

.quote-author {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--tone-ink-soft);
  margin-top: 7px;
}

.privacy-note {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  font-size: 0.73rem;
  font-weight: 700;
  color: var(--text-soft);
  padding: 2px 10px 4px;
}
</style>
