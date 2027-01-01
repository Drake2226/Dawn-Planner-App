<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Calendar" subtitle="Events, tasks and reminders together.">
      <template #actions>
        <button type="button" class="icon-btn" aria-label="Calendar settings" @click="router.push({ name: 'calendar-settings' })">
          <Settings :size="19" />
        </button>
        <button type="button" class="icon-btn" aria-label="Scheduling conflicts" @click="router.push({ name: 'calendar-conflicts' })">
          <TriangleAlert :size="19" />
        </button>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add event" @click="openNewEvent()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <SegmentedControl v-model="viewMode" :options="viewOptions" aria-label="Calendar view" style="margin-bottom: 14px" />

    <ClayCard padding="sm" class="cal-nav">
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous period" @click="shiftPeriod(-1)">
        <ChevronLeft :size="18" />
      </button>
      <div class="grow center">
        <p class="cal-period-label">{{ rangeLabel }}</p>
        <button v-if="!isAtToday" type="button" class="text-link tiny" @click="goToday">Jump to today</button>
        <span v-else class="tiny" style="color: var(--clay-strong)">Today in view</span>
      </div>
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Next period" @click="shiftPeriod(1)">
        <ChevronRight :size="18" />
      </button>
    </ClayCard>

    <div class="cal-toolbar">
      <div class="chip-row grow" role="group" aria-label="Show or hide item types">
        <button type="button" class="chip" :class="{ 'chip--active': filters.events }" :aria-pressed="filters.events" @click="filters.events = !filters.events">
          <CalendarDays :size="13" /> Events
        </button>
        <button type="button" class="chip" :class="{ 'chip--active': filters.tasks }" :aria-pressed="filters.tasks" @click="filters.tasks = !filters.tasks">
          <ListTodo :size="13" /> Tasks
        </button>
        <button type="button" class="chip" :class="{ 'chip--active': filters.reminders }" :aria-pressed="filters.reminders" @click="filters.reminders = !filters.reminders">
          <Bell :size="13" /> Reminders
        </button>
        <button type="button" class="chip" :class="{ 'chip--active': filters.memories }" :aria-pressed="filters.memories" @click="filters.memories = !filters.memories">
          <Images :size="13" /> Memories
        </button>
        <button type="button" class="chip" :class="{ 'chip--active': filters.wellness }" :aria-pressed="filters.wellness" @click="filters.wellness = !filters.wellness">
          Wellness
        </button>
        <button type="button" class="chip" :class="{ 'chip--active': filters.growth }" :aria-pressed="filters.growth" @click="filters.growth = !filters.growth">
          <Target :size="13" /> Growth
        </button>
      </div>
      <button type="button" class="icon-btn icon-btn--sm filter-btn" :class="{ active: filters.categories.length }" aria-label="Filter categories" @click="filterSheetOpen = true">
        <SlidersHorizontal :size="18" />
        <span v-if="filters.categories.length" class="filter-count">{{ filters.categories.length }}</span>
      </button>
    </div>

    <div v-if="externalCalendars.length" class="chip-row wrap calendar-source-chips" role="group" aria-label="Filter by connected calendar">
      <button
        v-for="calendar in externalCalendars"
        :key="calendar.id"
        type="button"
        class="chip"
        :class="{ 'chip--active': filters.calendars.includes(Number(calendar.id)) }"
        :aria-pressed="filters.calendars.includes(Number(calendar.id))"
        @click="toggleCalendarFilter(calendar.id)"
      >
        <span class="calendar-chip-dot" :style="{ background: calendar.color || '#C9E1FA' }"></span>
        {{ calendar.name }}
      </button>
    </div>

    <div v-if="conflictCount || conflictStore.unresolvedCount" class="conflict-banner">
      <TriangleAlert :size="16" />
      <span class="grow">
        <template v-if="conflictCount">{{ conflictCount }} overlapping {{ conflictCount === 1 ? 'item' : 'items' }} in this view.</template>
        <template v-if="conflictCount && conflictStore.unresolvedCount"> · </template>
        <template v-if="conflictStore.unresolvedCount">{{ conflictStore.unresolvedCount }} unresolved conflict{{ conflictStore.unresolvedCount === 1 ? '' : 's' }}.</template>
      </span>
      <button type="button" class="text-link tiny" @click="router.push({ name: 'calendar-conflicts' })">Review</button>
    </div>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Opening your calendar…</p>
    </div>

    <!-- Month view -->
    <template v-else-if="viewMode === 'month'">
      <div class="month-view">
        <ClayCard padding="md">
          <div class="weekday-row">
            <span v-for="label in weekdayLabels" :key="label">{{ label.slice(0, 1) }}</span>
          </div>
          <div class="month-grid">
            <button
              v-for="cell in calendarCells"
              :key="cell.iso"
              type="button"
              class="month-cell"
              :class="{
                'is-outside': !cell.inMonth,
                'is-today': cell.iso === today,
                'is-selected': cell.iso === selectedDate
              }"
              :aria-label="`${formatLongDate(cell.iso, false)}${itemsOn(cell.iso).length ? ', ' + itemsOn(cell.iso).length + ' items' : ''}`"
              :aria-pressed="cell.iso === selectedDate"
              @click="selectMonthCell(cell)"
            >
              <span class="month-day">{{ cell.day }}</span>
              <span class="month-dots" aria-hidden="true">
                <i v-for="item in itemsOn(cell.iso).slice(0, 4)" :key="item.key" :style="{ background: item.color || '#DCD2FF' }"></i>
              </span>
            </button>
          </div>
        </ClayCard>

        <ClayCard padding="md">
          <div class="row-between" style="margin-bottom: 8px">
            <div>
              <p class="eyebrow">{{ relativeDay(selectedDate) }}</p>
              <h2 class="section-title" style="margin-top: 2px">{{ formatLongDate(selectedDate) }}</h2>
            </div>
            <button type="button" class="icon-btn icon-btn--primary" aria-label="Add event on this date" @click="openNewEvent(selectedDate)">
              <Plus :size="20" />
            </button>
          </div>
          <div v-if="selectedDayItems.length" class="stack-sm">
            <CalendarItem v-for="item in selectedDayItems" :key="item.key" :item="item" @select="openItem" />
          </div>
          <EmptyState
            v-else
            :icon="CalendarDays"
            title="A clear day"
            text="Nothing is scheduled here yet."
            action-label="Add event"
            @action="openNewEvent(selectedDate)"
          />
        </ClayCard>
      </div>
    </template>

    <!-- Week view -->
    <template v-else-if="viewMode === 'week'">
      <div class="week-list">
        <ClayCard v-for="day in weekDays" :key="day.iso" padding="sm" class="week-day-card" :class="{ 'is-today': day.iso === today, 'is-selected': day.iso === selectedDate }">
          <div class="week-day-head">
            <div class="grow">
              <p class="week-day-name">{{ weekdayLong(day.iso) }}<template v-if="day.iso === today"> · Today</template></p>
              <p class="tiny">{{ formatLongDate(day.iso, false) }}</p>
            </div>
            <span v-if="itemsOn(day.iso).length" class="badge">{{ itemsOn(day.iso).length }} {{ itemsOn(day.iso).length === 1 ? 'item' : 'items' }}</span>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Add event" @click="openNewEvent(day.iso)">
              <Plus :size="17" />
            </button>
          </div>
          <div v-if="itemsOn(day.iso).length" class="stack-sm" style="margin-top: 8px">
            <CalendarItem v-for="item in itemsOn(day.iso)" :key="item.key" :item="item" @select="openItem" />
          </div>
          <EmptyState v-else :icon="CalendarDays" title="No items" text="Nothing scheduled for this day." :show-plus="false" />
        </ClayCard>
      </div>
    </template>

    <!-- Day view -->
    <template v-else-if="viewMode === 'day'">
      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 10px">
          <div>
            <p class="eyebrow">{{ relativeDay(selectedDate) }}</p>
            <h2 class="section-title">{{ formatLongDate(selectedDate) }}</h2>
          </div>
          <button type="button" class="icon-btn icon-btn--primary" aria-label="Add event on this date" @click="openNewEvent(selectedDate)">
            <Plus :size="20" />
          </button>
        </div>
        <div v-if="selectedDayItems.length" class="stack-sm">
          <CalendarItem v-for="item in selectedDayItems" :key="item.key" :item="item" @select="openItem" />
        </div>
        <EmptyState v-else :icon="CalendarDays" title="A clear day" text="Nothing is scheduled here yet." action-label="Add event" @action="openNewEvent(selectedDate)" />
      </ClayCard>
    </template>

    <!-- Agenda view -->
    <template v-else>
      <div v-if="agendaGroups.length" class="stack">
        <ClayCard v-for="group in agendaGroups" :key="group.iso" padding="md">
          <div class="row-between" style="margin-bottom: 8px">
            <div>
              <p class="eyebrow">{{ relativeDay(group.iso) }}</p>
              <h2 class="section-title" style="font-size: 1rem">{{ formatLongDate(group.iso, false) }}</h2>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Add event" @click="openNewEvent(group.iso)">
              <Plus :size="17" />
            </button>
          </div>
          <div class="stack-sm">
            <CalendarItem v-for="item in group.items" :key="item.key" :item="item" @select="openItem" />
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="lg">
        <EmptyState :icon="CalendarDays" title="Nothing coming up" text="The next 30 days are open. Add an event when you need one." action-label="Add event" @action="openNewEvent(anchorDate)" />
      </ClayCard>
    </template>

    <!-- Filter sheet -->
    <ClaySheet v-model="filterSheetOpen" title="Calendar filters" subtitle="Choose what appears on your calendar.">
      <div class="stack-sm">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Events</span>
            <span class="tiny">Show events and reminders from your schedule.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="filters.events" aria-label="Show events" @click="filters.events = !filters.events"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Tasks</span>
            <span class="tiny">Show tasks on their due dates.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="filters.tasks" aria-label="Show tasks" @click="filters.tasks = !filters.tasks"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Reminders</span>
            <span class="tiny">Show local notification reminders.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="filters.reminders" aria-label="Show reminders" @click="filters.reminders = !filters.reminders"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Memories</span>
            <span class="tiny">Show journal entries with photos on their dates.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="filters.memories" aria-label="Show journal memories" @click="filters.memories = !filters.memories"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Wellness</span>
            <span class="tiny">Show workouts, planned meals, medication and self-care schedules.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="filters.wellness" aria-label="Show wellness items" @click="filters.wellness = !filters.wellness"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Growth</span>
            <span class="tiny">Show roadmap milestones and goal deadlines.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="filters.growth" aria-label="Show growth items" @click="filters.growth = !filters.growth"></button>
        </div>
      </div>
      <template v-if="externalCalendars.length">
        <p class="field-label" style="margin: 14px 0 8px">Connected calendars</p>
        <div class="stack-sm">
          <div v-for="calendar in externalCalendars" :key="calendar.id" class="switch-row" style="padding: 6px 0">
            <div class="switch-copy">
              <span class="switch-title">{{ calendar.name }}</span>
              <span class="tiny">{{ providerLabel(calendar.account_provider) }} · {{ calendar.visible ? 'Visible in calendar' : 'Hidden' }}</span>
            </div>
            <button
              type="button"
              class="switch"
              role="switch"
              :aria-checked="Boolean(calendar.visible)"
              :aria-label="`Show ${calendar.name}`"
              @click="setCalendarVisible(calendar, !calendar.visible)"
            ></button>
          </div>
        </div>
      </template>
      <p class="field-label" style="margin: 14px 0 8px">Categories</p>
      <div class="chip-row wrap" role="group" aria-label="Filter by category">
        <button type="button" class="chip" :class="{ 'chip--active': !filters.categories.length }" :aria-pressed="!filters.categories.length" @click="filters.categories = []">All categories</button>
        <button
          v-for="category in categoryFilters"
          :key="category"
          type="button"
          class="chip"
          :class="{ 'chip--active': filters.categories.includes(category) }"
          :aria-pressed="filters.categories.includes(category)"
          @click="toggleCategory(category)"
        >
          {{ category }}
        </button>
      </div>
      <button type="button" class="text-link" style="margin-top: 12px" @click="resetFilters">Reset filters</button>
      <template #footer>
        <button type="button" class="btn btn-primary btn-block" @click="filterSheetOpen = false">Done</button>
      </template>
    </ClaySheet>

    <!-- Event editor -->
    <EventEditorSheet v-model="eventEditorOpen" :event="editingEvent" :default-date="eventDefaultDate" @saved="onEventSaved" />

    <!-- Task editor -->
    <TaskEditorSheet v-model="taskEditorOpen" :task="editingTask" :default-date="taskDefaultDate" />
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, ChevronLeft, ChevronRight, CalendarDays, ListTodo, Bell, SlidersHorizontal, TriangleAlert, Images, Target, Settings
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import CalendarItem from 'src/components/CalendarItem.vue'
import EventEditorSheet from 'src/components/EventEditorSheet.vue'
import TaskEditorSheet from 'src/components/TaskEditorSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useCalendarIntegrationStore } from 'src/stores/calendarIntegration'
import { useCalendarConflictsStore } from 'src/stores/calendarConflicts'
import { useFormat } from 'src/composables/useFormat'
import { WEEKDAYS_LONG, WEEKDAYS_SHORT } from 'src/utils/constants'
import { addDays, addMonths, buildMonthGrid, formatLongDate, formatRelativeDay as relativeDay, isValidISO, monthKey, startOfWeek, todayISO } from 'src/utils/dates'
import { getCalendarItems } from 'src/services/EventService'
import { getEvent } from 'src/database/repositories/eventRepository'
import { getTaskWithSubtasks } from 'src/services/TaskService'
import { listAllEvents } from 'src/database/repositories/eventRepository'
import { listCategories } from 'src/database/repositories/categoryRepository'

const router = useRouter()
const ui = useUiStore()
const settings = useSettingsStore()
const integration = useCalendarIntegrationStore()
const conflictStore = useCalendarConflictsStore()
const { date, time } = useFormat()

const viewOptions = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
  { value: 'agenda', label: 'Agenda' }
]

const today = ref(todayISO())
const viewMode = ref('month')
const anchorDate = ref(today.value)
const selectedDate = ref(today.value)
const filters = reactive({ events: true, tasks: true, reminders: true, memories: true, wellness: true, growth: true, categories: [], calendars: [] })
const externalCalendars = computed(() => integration.calendars || [])
const items = ref([])
const loading = ref(true)
const categories = ref([])
const filterSheetOpen = ref(false)
const eventEditorOpen = ref(false)
const editingEvent = ref(null)
const eventDefaultDate = ref(today.value)
const taskEditorOpen = ref(false)
const editingTask = ref(null)
const taskDefaultDate = ref(today.value)

const range = computed(() => {
  if (viewMode.value === 'day') return { start: selectedDate.value, end: selectedDate.value }
  if (viewMode.value === 'week') {
    const start = startOfWeek(anchorDate.value, settings.weekStart)
    return { start, end: addDays(start, 6) }
  }
  if (viewMode.value === 'agenda') {
    return { start: anchorDate.value, end: addDays(anchorDate.value, 29) }
  }
  const monthStart = `${monthKey(anchorDate.value)}-01`
  const start = startOfWeek(monthStart, settings.weekStart)
  return { start, end: addDays(start, 41) }
})

const rangeLabel = computed(() => {
  const { start, end } = range.value
  if (viewMode.value === 'month') {
    const d = new Date(`${monthKey(anchorDate.value)}-01T12:00:00`)
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  }
  if (viewMode.value === 'day') return formatLongDate(selectedDate.value)
  if (viewMode.value === 'week') return `${formatShortDateSafe(start)} – ${formatShortDateSafe(end)}`
  return `${formatShortDateSafe(start)} – ${formatShortDateSafe(end)}`
})

const weekdayLabels = computed(() =>
  Array.from({ length: 7 }, (_, index) => WEEKDAYS_SHORT[(Number(settings.weekStart) + index) % 7])
)

const calendarCells = computed(() => {
  const [year, month] = monthKey(anchorDate.value).split('-').map(Number)
  if (!year || !month) return []
  return buildMonthGrid(year, month - 1, settings.weekStart)
})

const isAtToday = computed(() => {
  if (viewMode.value === 'day') return selectedDate.value === today.value
  if (viewMode.value === 'week') return today.value >= range.value.start && today.value <= range.value.end
  if (viewMode.value === 'agenda') return anchorDate.value === today.value
  return monthKey(anchorDate.value) === monthKey(today.value)
})

const itemsByDate = computed(() => {
  const map = new Map()
  const { start, end } = range.value
  for (const item of items.value) {
    const itemStart = String(item.date || item.start_at || '').slice(0, 10)
    const itemEnd = item.item_type === 'event' ? String(item.end_at || itemStart).slice(0, 10) : itemStart
    let cursor = itemStart < start ? start : itemStart
    const limit = itemEnd > end ? end : itemEnd
    let guard = 0
    while (cursor <= limit && guard < 50) {
      if (!map.has(cursor)) map.set(cursor, [])
      map.get(cursor).push(item)
      cursor = addDays(cursor, 1)
      guard += 1
    }
  }
  return map
})

const conflictCount = computed(() => {
  const keys = new Set()
  for (const item of items.value) {
    if (item.conflicts?.length) keys.add(item.key)
  }
  return keys.size
})

const selectedDayItems = computed(() => itemsByDate.value.get(selectedDate.value) || [])
const weekDays = computed(() => {
  const start = startOfWeek(anchorDate.value, settings.weekStart)
  return Array.from({ length: 7 }, (_, index) => {
    const iso = addDays(start, index)
    return { iso }
  })
})
const agendaGroups = computed(() => {
  const groups = []
  const seen = new Set()
  for (const item of items.value) {
    const iso = String(item.date || item.start_at || '').slice(0, 10)
    if (seen.has(iso)) continue
    seen.add(iso)
    groups.push({ iso, items: itemsByDate.value.get(iso) || [] })
  }
  groups.sort((a, b) => a.iso.localeCompare(b.iso))
  return groups.filter(group => group.items.length)
})

const categoryFilters = computed(() => {
  const set = new Set()
  for (const category of categories.value) {
    if (category?.name) set.add(category.name)
  }
  for (const item of items.value) {
    if (item.category && item.category !== 'Reminder') set.add(item.category)
  }
  return [...set].sort()
})

function itemsOn(iso) {
  return itemsByDate.value.get(iso) || []
}

function formatShortDateSafe(iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function weekdayLong(iso) {
  return new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' })
}

async function loadItems() {
  loading.value = true
  try {
    today.value = todayISO()
    const { start, end } = range.value
    if (!integration.lastLoadedAt) {
      try {
        await integration.refresh()
      } catch {
        // External calendar metadata is optional; local items still load.
      }
    }
    const visibleCalendarIds = new Set(integration.visibleCalendarIds)
    const selectedCalendars = (filters.calendars || []).map(Number)
    const rows = await getCalendarItems(start, end, {
      events: filters.events,
      tasks: filters.tasks,
      reminders: filters.reminders,
      memories: filters.memories,
      wellness: filters.wellness,
      growth: filters.growth,
      categories: filters.categories
    })
    items.value = rows.filter(item => {
      if (item.item_type !== 'event' || !item.external) return true
      const calendarId = Number(item.external_calendar_id)
      if (!visibleCalendarIds.has(calendarId)) return false
      if (selectedCalendars.length && !selectedCalendars.includes(calendarId)) return false
      return true
    })
  } catch (err) {
    console.error('[Dawn Planner] Calendar failed to load:', err)
    ui.notify(err?.message || 'Calendar items could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

async function loadCategories() {
  try {
    const [eventCategories, taskCategories] = await Promise.all([
      listCategories('event'),
      listCategories('task')
    ])
    const names = new Set()
    for (const row of [...eventCategories, ...taskCategories]) {
      if (row?.name) names.add(row.name)
    }
    categories.value = [...names].map(name => ({ name }))
  } catch {
    categories.value = []
  }
}

function shiftPeriod(amount) {
  if (viewMode.value === 'month') {
    anchorDate.value = addMonths(anchorDate.value, amount)
    if (monthKey(selectedDate.value) !== monthKey(anchorDate.value)) selectedDate.value = `${monthKey(anchorDate.value)}-01`
  } else if (viewMode.value === 'week') {
    anchorDate.value = addDays(anchorDate.value, 7 * amount)
    selectedDate.value = anchorDate.value
  } else if (viewMode.value === 'day') {
    selectedDate.value = addDays(selectedDate.value, amount)
    anchorDate.value = selectedDate.value
  } else {
    anchorDate.value = addDays(anchorDate.value, 30 * amount)
  }
}

function goToday() {
  anchorDate.value = today.value
  selectedDate.value = today.value
}

function selectMonthCell(cell) {
  selectedDate.value = cell.iso
  if (monthKey(cell.iso) !== monthKey(anchorDate.value)) {
    anchorDate.value = cell.iso
  }
}

function toggleCategory(category) {
  const index = filters.categories.indexOf(category)
  if (index >= 0) filters.categories.splice(index, 1)
  else filters.categories.push(category)
}

function resetFilters() {
  filters.events = true
  filters.tasks = true
  filters.reminders = true
  filters.memories = true
  filters.wellness = true
  filters.growth = true
  filters.categories = []
  filters.calendars = []
}

function providerLabel(provider) {
  if (provider === 'google') return 'Google Calendar'
  if (provider === 'microsoft') return 'Outlook Calendar'
  if (provider === 'apple') return 'Apple Calendar feed'
  if (provider === 'ics') return 'ICS calendar'
  return provider || 'External calendar'
}

function toggleCalendarFilter(calendarId) {
  const id = Number(calendarId)
  filters.calendars = filters.calendars.includes(id)
    ? filters.calendars.filter(value => value !== id)
    : [...filters.calendars, id]
}

async function setCalendarVisible(calendar, visible) {
  try {
    await integration.setCalendarVisibility(calendar.id, visible)
    ui.notify(`${calendar.name} ${visible ? 'shown' : 'hidden'}`, 'info', 2200)
  } catch (error) {
    ui.notify(error?.message || 'Calendar visibility could not be changed.', 'error')
  }
}

function openNewEvent(date = null) {
  editingEvent.value = null
  eventDefaultDate.value = (date && isValidISO(date)) ? date : selectedDate.value || today.value
  eventEditorOpen.value = true
}

function openEditEvent(event) {
  editingEvent.value = event
  eventDefaultDate.value = String(event.start_at || '').slice(0, 10)
  eventEditorOpen.value = true
}

async function openItem(item) {
  if (item.item_type === 'event') {
    try {
      const original = await getEvent(item.id)
      if (original) {
        openEditEvent(original)
        return
      }
    } catch {
      // Fall back to the occurrence data when the original event cannot be loaded.
    }
    openEditEvent(item.source || item)
  } else if (item.item_type === 'task') {
    try {
      const task = await getTaskWithSubtasks(item.id)
      if (task) {
        editingTask.value = task
        taskDefaultDate.value = item.date || selectedDate.value
        taskEditorOpen.value = true
      }
    } catch (err) {
      ui.notify(err?.message || 'The task could not be opened.', 'error')
    }
  } else if (item.item_type === 'reminder') {
    window.location.hash = '#/reminders'
  } else if (item.item_type === 'journal') {
    window.location.hash = `#/journal/entries?entry=${encodeURIComponent(item.id)}&date=${encodeURIComponent(item.date || selectedDate.value)}`
  } else if (['milestone', 'goal-deadline'].includes(item.item_type)) {
    const goalId = item.source?.goal_id || item.id
    window.location.hash = `#/growth/roadmaps?goal=${encodeURIComponent(goalId)}`
  } else if (['workout', 'meal', 'medication', 'self-care'].includes(item.item_type)) {
    const routes = {
      workout: '/wellness/workouts',
      meal: '/wellness/meals',
      medication: '/wellness/medications',
      'self-care': '/wellness/self-care'
    }
    window.location.hash = `#${routes[item.item_type]}?date=${encodeURIComponent(item.date || selectedDate.value)}`
  }
}

async function onEventSaved(result) {
  if (result?.conflicts?.length) {
    const names = [...new Set(result.conflicts.map(item => item.secondary_title || item.primary_title).filter(Boolean))]
    ui.notify(`Event saved anyway. Overlaps: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}.`, 'warning', 4200)
  }
  eventEditorOpen.value = false
  conflictStore.refresh().catch(() => {})
}

onMounted(async () => {
  today.value = todayISO()
  await loadCategories()
  try {
    await integration.refresh()
  } catch {
    // Local calendar still works if integration metadata fails to load.
  }
  conflictStore.refresh().catch(() => {})
  await loadItems()
})

watch([viewMode, anchorDate, selectedDate, filters], () => loadItems(), { deep: true })
watch(() => settings.weekStart, () => loadItems())
watch(() => ui.tick, () => {
  today.value = todayISO()
  conflictStore.refresh().catch(() => {})
  loadItems()
})

onBeforeUnmount(() => {})
</script>

<style scoped>
.cal-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.calendar-source-chips {
  margin-bottom: 10px;
}

.calendar-chip-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.cal-period-label {
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.25;
}

.cal-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.filter-btn {
  flex-shrink: 0;
  position: relative;
}

.filter-btn.active {
  background: var(--lavender);
  color: var(--tone-ink);
}

.filter-count {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--clay);
  color: var(--on-clay);
  font-size: 0.62rem;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.conflict-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 16px;
  background: rgba(226, 174, 74, 0.16);
  color: var(--warning);
  font-size: 0.78rem;
  font-weight: 800;
  margin-bottom: 10px;
}

.weekday-row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-bottom: 8px;
}

.weekday-row span {
  text-align: center;
  font-size: 0.64rem;
  font-weight: 800;
  color: var(--text-faint);
  text-transform: uppercase;
}

.month-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}

.month-cell {
  border: 0;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  border-radius: 13px;
  aspect-ratio: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  cursor: pointer;
  padding: 3px;
  transition: transform 0.12s ease, background 0.15s ease;
}

.month-cell:active {
  transform: scale(0.93);
}

.month-cell.is-outside {
  opacity: 0.36;
}

.month-cell.is-today {
  color: var(--tone-ink);
  background: var(--butter);
}

.month-cell.is-selected {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay), 2px 3px 6px rgba(169, 120, 98, 0.18);
  opacity: 1;
}

.month-day {
  font-size: 0.76rem;
  font-weight: 800;
  line-height: 1;
}

.month-dots {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 5px;
}

.month-dots i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  display: inline-block;
}

.week-list,
.month-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.week-day-card {
  border-radius: 20px;
}

.week-day-card.is-today {
  box-shadow: 0 0 0 2px var(--clay), var(--clay-raised);
}

.week-day-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.week-day-name {
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--text);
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
</style>
