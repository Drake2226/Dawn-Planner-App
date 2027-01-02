<template>
  <component :is="embedded ? 'div' : 'q-page'" :class="embedded ? '' : 'page page--with-fab'">
    <template v-if="!embedded">
      <PageHeader title="Journal & Mood" subtitle="A private space for your thoughts.">
        <template #actions>
          <button type="button" class="icon-btn icon-btn--primary" aria-label="New journal entry" @click="openNewEntry()">
            <Plus :size="21" />
          </button>
        </template>
      </PageHeader>

      <JournalNav />
    </template>

    <div class="stack">
      <!-- Mood today -->
      <ClayCard tone="butter" padding="md" class="mood-hero">
        <span class="mood-blob" aria-hidden="true"></span>
        <div class="mood-top">
          <span class="mood-bubble" :style="moodToday ? { background: moodMeta(moodToday.mood)?.color || '#FFF' } : {}">
            {{ moodToday ? moodMeta(moodToday.mood)?.emoji : '🌤️' }}
          </span>
          <div class="grow">
            <p class="eyebrow">Mood today</p>
            <p class="mood-title">{{ moodToday ? (moodMeta(moodToday.mood)?.label || moodToday.mood) : 'How are you feeling?' }}</p>
            <p class="mood-note clamp-2">
              {{ moodToday?.note || (moodToday ? 'Tap edit to add a note about your day.' : 'A one-tap check-in helps you notice patterns.') }}
            </p>
          </div>
          <button type="button" class="btn btn-soft btn-sm mood-edit-btn" @click="openMoodSheet(today)">
            {{ moodToday ? 'Edit' : 'Log' }}
          </button>
        </div>

        <div class="mood-week" aria-label="Mood over the last seven days">
          <button
            v-for="day in lastSevenDays"
            :key="day.iso"
            type="button"
            class="mood-day"
            :class="{ 'is-today': day.isToday, 'has-mood': Boolean(day.mood) }"
            :style="day.mood ? { background: day.color } : {}"
            :aria-label="`Mood for ${date(day.iso)}: ${day.label}`"
            @click="openMoodSheet(day.iso)"
          >
            <span class="mood-day__emoji">{{ day.mood ? day.emoji : '·' }}</span>
            <span class="mood-day__label">{{ day.label }}</span>
          </button>
        </div>

        <button type="button" class="text-link" style="margin-top: 11px" @click="moodHistoryOpen = true">
          <History :size="14" /> Mood history ({{ moodLogs.length }})
        </button>
      </ClayCard>

      <!-- Reflection prompt -->
      <ClayCard padding="md" class="prompt-card">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--lavender); color: var(--tone-ink)">
            <Lightbulb :size="17" />
          </span>
          <div class="grow">
            <p class="eyebrow">Today's reflection</p>
            <p class="prompt-text">{{ prompt }}</p>
          </div>
        </div>
        <button type="button" class="btn btn-soft btn-sm" style="margin-top: 10px" @click="openNewEntry()">
          <NotebookPen :size="15" /> Write about this
        </button>
      </ClayCard>

      <!-- Journal calendar -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 4px">
          <h2 class="section-title">Journal calendar</h2>
          <button type="button" class="text-link" @click="goCalendarToday">Today</button>
        </div>
        <div class="calendar-nav">
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous month" @click="changeCalendarMonth(-1)">
            <ChevronLeft :size="18" />
          </button>
          <strong class="calendar-month">{{ calendarMonthLabel }}</strong>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Next month" @click="changeCalendarMonth(1)">
            <ChevronRight :size="18" />
          </button>
        </div>
        <div class="journal-calendar" role="grid" :aria-label="`Journal calendar for ${calendarMonthLabel}`">
          <span v-for="label in weekdayLabels" :key="label" class="cal-weekday">{{ label.slice(0, 1) }}</span>
          <button
            v-for="cell in calendarCells"
            :key="cell.iso"
            type="button"
            class="journal-cal-day"
            :class="{
              'is-outside': !cell.inMonth,
              'is-today': cell.iso === today,
              'is-selected': dateFilter === cell.iso
            }"
            :aria-label="`${formatLongDate(cell.iso, false)}${entriesByDate.has(cell.iso) ? ', has journal entries' : ''}${moodsByDate.has(cell.iso) ? ', has a mood log' : ''}`"
            :aria-pressed="dateFilter === cell.iso"
            aria-haspopup="dialog"
            :aria-expanded="daySheetOpen && daySheetDate === cell.iso"
            @click="selectCalendarDate(cell)"
          >
            <span>{{ cell.day }}</span>
            <span class="cal-dots" aria-hidden="true">
              <i v-if="entriesByDate.has(cell.iso)" class="cal-dot cal-dot--entry"></i>
              <i v-if="moodsByDate.has(cell.iso)" class="cal-dot" :style="{ background: moodsByDate.get(cell.iso).color || '#DCD2FF' }"></i>
            </span>
          </button>
        </div>
        <div class="cal-legend">
          <span><i class="cal-legend-dot entry"></i> Journal entry</span>
          <span><i class="cal-legend-dot mood"></i> Mood check-in</span>
          <span><i class="cal-legend-dot today"></i> Today</span>
        </div>
      </ClayCard>

      <!-- Entries -->
      <div ref="entriesSectionEl" class="section-head" style="margin-top: 2px">
        <h2 class="section-title">Your entries</h2>
        <span v-if="entriesTotal" class="tiny">{{ entriesTotal }} {{ entriesTotal === 1 ? 'entry' : 'entries' }}</span>
      </div>

      <label class="search-box">
        <Search :size="17" class="search-icon" />
        <input
          v-model="searchTerm"
          type="search"
          placeholder="Search titles, words, tags…"
          aria-label="Search journal entries"
          autocomplete="off"
        />
        <button v-if="searchTerm" type="button" class="icon-btn icon-btn--sm" aria-label="Clear search" @click="searchTerm = ''">
          <X :size="15" />
        </button>
      </label>

      <div class="chip-row" role="group" aria-label="Filter journal entries">
        <button type="button" class="chip" :class="{ 'chip--active': filters.favoritesOnly }" :aria-pressed="filters.favoritesOnly" @click="toggleFavoritesFilter">
          <Star :size="13" :fill="filters.favoritesOnly ? 'currentColor' : 'none'" /> Favorites
        </button>
        <button type="button" class="chip" :class="{ 'chip--active': !filters.category && !dateFilter }" :aria-pressed="!filters.category && !dateFilter" @click="setCategory('')">
          All
        </button>
        <button
          v-for="cat in categoryFilters"
          :key="cat.name"
          type="button"
          class="chip"
          :class="{ 'chip--active': filters.category === cat.name }"
          :aria-pressed="filters.category === cat.name"
          @click="setCategory(cat.name)"
        >
          {{ cat.name }}
        </button>
        <button v-if="dateFilter" type="button" class="chip chip--active" @click="clearDateFilter">
          <CalendarDays :size="13" /> {{ relativeDay(dateFilter) }} <X :size="13" />
        </button>
      </div>

      <div v-if="hasActiveFilters" class="row-between" style="margin-top: -4px">
        <span class="tiny">{{ activeFilterText }}</span>
        <button type="button" class="text-link" @click="clearAllFilters">Clear all</button>
      </div>

      <div v-if="entries.length" class="stack">
        <ClayCard
          v-for="entry in entries"
          :key="entry.id"
          padding="md"
          interactive
          role="button"
          tabindex="0"
          class="entry-card"
          @click="openEditEntry(entry)"
          @keydown.enter="openEditEntry(entry)"
        >
          <div class="entry-head">
            <span class="date-chip">
              <strong>{{ entryDay(entry) }}</strong>
              <small>{{ entryMonth(entry) }}</small>
            </span>
            <div class="grow">
              <p class="entry-title">{{ entry.title }}</p>
              <p class="entry-sub">{{ relativeDay(entry.entry_date) }} · {{ entry.category }}</p>
            </div>
            <button
              type="button"
              class="icon-btn icon-btn--sm entry-star"
              :class="{ 'is-favorite': Number(entry.is_favorite) }"
              :aria-label="Number(entry.is_favorite) ? `Remove ${entry.title} from favorites` : `Favorite ${entry.title}`"
              :aria-pressed="Boolean(Number(entry.is_favorite))"
              @click.stop="toggleFavorite(entry)"
            >
              <Star :size="17" :fill="Number(entry.is_favorite) ? 'currentColor' : 'none'" />
            </button>
            <button type="button" class="icon-btn icon-btn--sm" :aria-label="`More actions for ${entry.title}`" @click.stop="openEntryMenu(entry)">
              <EllipsisVertical :size="17" />
            </button>
          </div>

          <p v-if="excerpt(entry)" class="entry-excerpt">{{ excerpt(entry) }}</p>

          <div v-if="entry.mood || tagsOf(entry).length || (entry.entry_type && entry.entry_type !== 'text')" class="entry-meta wrap">
            <span v-if="entry.entry_type && entry.entry_type !== 'text'" class="badge badge--pastel">{{ entryTypeLabel(entry.entry_type) }}</span>
            <span v-if="entry.mood && moodMeta(entry.mood)" class="badge" :style="{ background: moodMeta(entry.mood).color }">
              {{ moodMeta(entry.mood).emoji }} {{ moodMeta(entry.mood).label }}
            </span>
            <span v-for="tag in tagsOf(entry)" :key="tag" class="badge">#{{ tag }}</span>
          </div>
        </ClayCard>

        <button
          v-if="entriesHasMore"
          type="button"
          class="btn btn-soft btn-block"
          :disabled="loadingEntries"
          @click="loadEntries(false)"
        >
          <LoaderCircle v-if="loadingEntries" :size="16" class="spin" />
          {{ loadingEntries ? 'Loading…' : `Load more (${entries.length} of ${entriesTotal})` }}
        </button>
      </div>

      <div v-else-if="loadingEntries" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Opening your journal…</p>
      </div>

      <ClayCard v-else padding="lg">
        <EmptyState
          v-if="hasActiveFilters"
          :icon="SearchX"
          title="No entries match"
          text="Try a different word, category, or clear the filters to see all your pages."
          action-label="Clear filters"
          :show-plus="false"
          @action="clearAllFilters"
        />
        <EmptyState
          v-else
          :icon="NotebookPen"
          title="Your journal is waiting"
          text="Write a few honest lines. No one else can read them — they stay on this device."
          action-label="Write first entry"
          @action="openNewEntry()"
        />
      </ClayCard>
    </div>

    <!-- Mood sheet -->
    <MoodSheet
      v-model="moodSheetOpen"
      :date="moodSheetDate"
      :current-mood="selectedMoodLog?.mood || ''"
      :current-note="selectedMoodLog?.note || ''"
      :current-intensity="selectedMoodLog?.intensity ?? null"
    />

    <!-- Day detail sheet -->
    <ClaySheet v-model="daySheetOpen" :title="formatLongDate(daySheetDate)" :subtitle="daySheetSubtitle">
      <div class="stack-sm">
        <button
          v-if="dayMood"
          type="button"
          class="mood-log-row day-mood-row"
          :aria-label="`Edit mood for ${formatLongDate(daySheetDate, false)}`"
          @click="openMoodSheet(daySheetDate)"
        >
          <span class="mood-log-emoji" :style="{ background: moodMeta(dayMood.mood)?.color || '#E3DEE2' }">
            {{ moodMeta(dayMood.mood)?.emoji || '🙂' }}
          </span>
          <div class="grow">
            <p class="list-title">{{ moodMeta(dayMood.mood)?.label || dayMood.mood }}</p>
            <p class="list-sub">{{ dayMood.note || 'Mood check-in logged' }}</p>
          </div>
          <Pencil :size="15" class="day-mood-edit" />
        </button>
        <button v-else type="button" class="day-mood-empty" @click="openMoodSheet(daySheetDate)">
          <SmilePlus :size="17" />
          <span>Log how you felt that day</span>
        </button>

        <p class="day-section-label">
          {{ dayEntries.length ? `${dayEntries.length} ${dayEntries.length === 1 ? 'entry' : 'entries'}` : 'Journal' }}
        </p>

        <div v-if="dayLoading" class="page-loading" style="padding: 6px 0">
          <div class="boot-spinner"></div>
        </div>

        <div v-else-if="dayEntries.length" class="stack-sm">
          <ClayCard
            v-for="entry in dayEntries"
            :key="entry.id"
            padding="md"
            interactive
            role="button"
            tabindex="0"
            class="entry-card"
            @click="openEditEntry(entry)"
            @keydown.enter="openEditEntry(entry)"
          >
            <div class="entry-head">
              <div class="grow">
                <p class="entry-title">{{ entry.title }}</p>
                <p class="entry-sub">
                  {{ entry.category }}<template v-if="entry.mood && moodMeta(entry.mood)"> · {{ moodMeta(entry.mood).emoji }} {{ moodMeta(entry.mood).label }}</template>
                </p>
              </div>
              <button
                type="button"
                class="icon-btn icon-btn--sm entry-star"
                :class="{ 'is-favorite': Number(entry.is_favorite) }"
                :aria-label="Number(entry.is_favorite) ? `Remove ${entry.title} from favorites` : `Favorite ${entry.title}`"
                :aria-pressed="Boolean(Number(entry.is_favorite))"
                @click.stop="toggleFavorite(entry)"
              >
                <Star :size="17" :fill="Number(entry.is_favorite) ? 'currentColor' : 'none'" />
              </button>
            </div>
            <p v-if="excerpt(entry)" class="entry-excerpt entry-excerpt--tight">{{ excerpt(entry) }}</p>
          </ClayCard>
        </div>

        <div v-else class="day-empty">
          <p class="day-empty-title">Nothing written for this day</p>
          <p class="tiny">A few honest lines are worth more than a perfect page.</p>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="showDayInList">Show in list</button>
        <button type="button" class="btn btn-primary" @click="openNewEntry(daySheetDate)">
          <NotebookPen :size="16" /> Write
        </button>
      </template>
    </ClaySheet>

    <!-- Mood history sheet -->
    <ClaySheet v-model="moodHistoryOpen" title="Mood history" subtitle="Your recent check-ins, newest first.">
      <div v-if="moodLogs.length" class="stack-sm">
        <div v-for="log in moodLogs" :key="log.id" class="mood-log-row">
          <span class="mood-log-emoji" :style="{ background: moodMeta(log.mood)?.color || '#E3DEE2' }">
            {{ moodMeta(log.mood)?.emoji || '🙂' }}
          </span>
          <div class="grow">
            <p class="list-title">{{ moodMeta(log.mood)?.label || log.mood }}</p>
            <p class="list-sub">{{ formatLongDate(log.log_date, false) }}<template v-if="log.note"> · {{ log.note }}</template></p>
          </div>
          <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Remove mood for ${formatLongDate(log.log_date, false)}`" @click="askRemoveMood(log)">
            <Trash2 :size="15" />
          </button>
        </div>
      </div>
      <EmptyState v-else :icon="SmilePlus" title="No moods logged yet" text="Your mood check-ins will collect here." :show-plus="false" />
    </ClaySheet>

    <!-- Entry actions sheet -->
    <ClaySheet v-model="entryMenuOpen" :title="menuEntry?.title || 'Entry actions'" :subtitle="menuEntry ? `${relativeDay(menuEntry.entry_date)} · ${menuEntry.category}` : ''">
      <div v-if="menuEntry" class="stack-sm">
        <button type="button" class="action-row" @click="menuEditEntry">
          <Pencil :size="18" /> <span>Edit entry</span>
        </button>
        <button type="button" class="action-row" @click="menuToggleFavorite">
          <Star :size="18" /> <span>{{ Number(menuEntry.is_favorite) ? 'Remove from favorites' : 'Add to favorites' }}</span>
        </button>
        <button type="button" class="action-row action-row--danger" @click="menuDeleteEntry">
          <Trash2 :size="18" /> <span>Delete entry</span>
        </button>
      </div>
    </ClaySheet>

    <!-- Journal editor -->
    <JournalEditorSheet v-model="editorOpen" :entry="editingEntry" :default-date="editorDefaultDate" />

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
  </component>
</template>

<script setup>
import { ref, reactive, computed, inject, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  Plus, History, Lightbulb, NotebookPen, ChevronLeft, ChevronRight, Search, X, Star, CalendarDays,
  EllipsisVertical, LoaderCircle, SearchX, SmilePlus, Pencil, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import MoodSheet from 'src/components/MoodSheet.vue'
import JournalEditorSheet from 'src/components/JournalEditorSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { PAGE_SIZE, WEEKDAYS_SHORT, JOURNAL_CATEGORIES_FALLBACK } from 'src/utils/constants'
import { buildMonthGrid, formatLongDate, formatRelativeDay as relativeDay, monthKey, shiftMonth, startOfWeek, addDays, todayISO } from 'src/utils/dates'
import { richExcerpt } from 'src/utils/html'
import { journalPromptFor } from 'src/utils/journal'
import { listCategories } from 'src/database/repositories/categoryRepository'
import {
  countJournalEntries, getJournalEntriesByDate, getJournalEntry, getMoodByDate, listJournalEntries, listJournalEntriesInRange, listMoods, listMoodsInRange
} from 'src/database/repositories/journalRepository'
import { deleteJournalEntryById, removeMood, toggleJournalFavorite, JOURNAL_ENTRY_TYPE_LABELS } from 'src/services/JournalService'
import { useMoodStore } from 'src/services/MoodSettingsService'

defineProps({
  embedded: { type: Boolean, default: false }
})

const ui = useUiStore()
const settings = useSettingsStore()
const moodStore = useMoodStore()
const route = useRoute()
const journalTabs = inject('journalTabs', null)
const { date } = useFormat()

const today = ref(todayISO())
const loadingEntries = ref(false)
const entries = ref([])
const entriesTotal = ref(0)
const entriesHasMore = ref(false)
const entriesSectionEl = ref(null)

const searchTerm = ref('')
const filters = reactive({ category: '', favoritesOnly: false })
const dateFilter = ref('')

const moodLogs = ref([])
const moodSheetOpen = ref(false)
const moodSheetDate = ref(today.value)
const moodHistoryOpen = ref(false)

const calendarMonth = ref(monthKey(today.value))
const calendarEntries = ref([])
const calendarMoods = ref([])

const daySheetOpen = ref(false)
const daySheetDate = ref(today.value)
const dayEntries = ref([])
const dayMood = ref(null)
const dayLoading = ref(false)

const categories = ref(JOURNAL_CATEGORIES_FALLBACK.map(name => ({ name })))

const editorOpen = ref(false)
const editingEntry = ref(null)
const editorDefaultDate = ref(today.value)

const entryMenuOpen = ref(false)
const menuEntry = ref(null)

const confirmState = reactive({ open: false, title: '', text: '', confirmLabel: 'Confirm', action: null })
const confirmBusy = ref(false)

let searchTimer = null
let entryLoadSeq = 0

const prompt = computed(() => journalPromptFor(today.value))
const moodToday = computed(() => moodLogs.value.find(log => log.log_date === today.value) || null)
const selectedMoodLog = computed(() => moodLogs.value.find(log => log.log_date === moodSheetDate.value) || null)

const lastSevenDays = computed(() => {
  const byDate = new Map(moodLogs.value.map(log => [log.log_date, log]))
  return Array.from({ length: 7 }, (_, index) => {
    const iso = addDays(today.value, index - 6)
    const log = byDate.get(iso)
    const meta = log ? moodStore.meta(log.mood) : null
    return {
      iso,
      mood: log?.mood || '',
      emoji: meta?.emoji || '',
      color: meta?.color || '',
      label: meta?.label || 'No mood',
      isToday: iso === today.value
    }
  })
})

const categoryFilters = computed(() => {
  if (categories.value.length) return categories.value
  return JOURNAL_CATEGORIES_FALLBACK.map(name => ({ name }))
})

const weekdayLabels = computed(() =>
  Array.from({ length: 7 }, (_, index) => WEEKDAYS_SHORT[(Number(settings.weekStart) + index) % 7])
)

const calendarMonthLabel = computed(() => {
  const d = new Date(`${calendarMonth.value}-01T12:00:00`)
  return Number.isNaN(d.getTime()) ? calendarMonth.value : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
})

const calendarCells = computed(() => {
  const [year, month] = calendarMonth.value.split('-').map(Number)
  if (!year || !month) return []
  return buildMonthGrid(year, month - 1, settings.weekStart)
})

const entriesByDate = computed(() => new Set(calendarEntries.value.map(entry => entry.entry_date)))

const moodsByDate = computed(() => {
  const map = new Map()
  for (const log of calendarMoods.value) {
    map.set(log.log_date, { ...log, ...moodStore.meta(log.mood) })
  }
  return map
})

const daySheetSubtitle = computed(() => {
  const parts = [relativeDay(daySheetDate.value)]
  if (dayEntries.value.length) {
    parts.push(`${dayEntries.value.length} ${dayEntries.value.length === 1 ? 'entry' : 'entries'}`)
  }
  if (dayMood.value) parts.push('mood logged')
  return parts.join(' · ')
})

const hasActiveFilters = computed(() => Boolean(filters.category || filters.favoritesOnly || dateFilter.value || searchTerm.value.trim()))

const activeFilterText = computed(() => {
  const parts = []
  if (searchTerm.value.trim()) parts.push(`“${searchTerm.value.trim()}”`)
  if (filters.category) parts.push(filters.category)
  if (filters.favoritesOnly) parts.push('Favorites')
  if (dateFilter.value) parts.push(relativeDay(dateFilter.value))
  return parts.length ? `Showing: ${parts.join(' · ')}` : ''
})

function moodMeta(mood) {
  return mood ? moodStore.meta(mood) : null
}

function entryTypeLabel(type) {
  return JOURNAL_ENTRY_TYPE_LABELS[type] || ''
}

function openMoodSheet(iso) {
  moodSheetDate.value = iso || today.value
  moodSheetOpen.value = true
}

function entryDay(entry) {
  return String(Number(String(entry.entry_date).slice(8, 10)) || '')
}

function entryMonth(entry) {
  const d = new Date(`${String(entry.entry_date).slice(0, 10)}T12:00:00`)
  return d.toLocaleDateString('en-US', { month: 'short' })
}

function excerpt(entry) {
  return richExcerpt(entry.content || '', 170)
}

function tagsOf(entry) {
  return String(entry.tags || '')
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean)
}

async function loadMoods() {
  try {
    today.value = todayISO()
    const [todayLog, logs] = await Promise.all([getMoodByDate(today.value), listMoods(60)])
    if (todayLog && !logs.some(log => log.log_date === todayLog.log_date)) logs.unshift(todayLog)
    moodLogs.value = logs
  } catch (err) {
    console.error('[Dawn Planner] Moods failed to load:', err)
  }
}

async function loadCalendar() {
  try {
    const [year, month] = calendarMonth.value.split('-').map(Number)
    const gridStart = startOfWeek(`${calendarMonth.value}-01`, settings.weekStart)
    const gridEnd = addDays(gridStart, 41)
    const [entryRows, moodRows] = await Promise.all([
      listJournalEntriesInRange(gridStart, gridEnd),
      listMoodsInRange(gridStart, gridEnd)
    ])
    calendarEntries.value = entryRows
    calendarMoods.value = moodRows
  } catch (err) {
    console.error('[Dawn Planner] Journal calendar failed to load:', err)
    ui.notify(err?.message || 'The journal calendar could not be loaded.', 'error')
  }
}

async function loadEntries(reset = true) {
  const seq = ++entryLoadSeq
  loadingEntries.value = true
  try {
    const filter = {
      search: searchTerm.value.trim(),
      category: filters.category,
      favoritesOnly: filters.favoritesOnly,
      date: dateFilter.value
    }
    const offset = reset ? 0 : entries.value.length
    const [rows, total] = await Promise.all([
      listJournalEntries({ ...filter, limit: PAGE_SIZE, offset }),
      countJournalEntries(filter)
    ])
    if (seq !== entryLoadSeq) return
    entries.value = reset ? rows : [...entries.value, ...rows]
    entriesTotal.value = total
    entriesHasMore.value = entries.value.length < total
  } catch (err) {
    console.error('[Dawn Planner] Journal entries failed to load:', err)
    if (seq === entryLoadSeq) ui.notify(err?.message || 'Journal entries could not be loaded.', 'error')
  } finally {
    if (seq === entryLoadSeq) loadingEntries.value = false
  }
}

async function loadCategories() {
  try {
    const rows = await listCategories('journal')
    if (rows.length) categories.value = rows.map(row => ({ name: row.name, color: row.color }))
  } catch {
    // Fallback category list already loaded.
  }
}

function refreshAll() {
  today.value = todayISO()
  loadMoods()
  loadCalendar()
  loadEntries(true)
  if (daySheetOpen.value) loadDayDetails(daySheetDate.value)
}

function openNewEntry(iso) {
  editingEntry.value = null
  editorDefaultDate.value = iso || dateFilter.value || today.value
  editorOpen.value = true
}

function openEditEntry(entry) {
  editingEntry.value = entry
  editorDefaultDate.value = entry.entry_date || today.value
  editorOpen.value = true
}

async function toggleFavorite(entry) {
  try {
    await toggleJournalFavorite(entry.id, !Number(entry.is_favorite))
  } catch (err) {
    ui.notify(err?.message || 'The favorite could not be updated.', 'error')
  }
}

function openEntryMenu(entry) {
  menuEntry.value = entry
  entryMenuOpen.value = true
}

function menuEditEntry() {
  const entry = menuEntry.value
  entryMenuOpen.value = false
  if (entry) openEditEntry(entry)
}

async function menuToggleFavorite() {
  const entry = menuEntry.value
  entryMenuOpen.value = false
  if (entry) await toggleFavorite(entry)
}

function menuDeleteEntry() {
  const entry = menuEntry.value
  entryMenuOpen.value = false
  if (!entry) return
  openConfirm(
    'Delete this journal entry?',
    `“${entry.title}” will be removed from this device. This cannot be undone.`,
    'Delete entry',
    async () => {
      await deleteJournalEntryById(entry.id)
    }
  )
}

function askRemoveMood(log) {
  openConfirm(
    'Remove this mood check-in?',
    `Your mood for ${formatLongDate(log.log_date, false)} will be removed. Journal entries stay.`,
    'Remove mood',
    async () => {
      await removeMood(log.log_date)
    }
  )
}

function openConfirm(title, text, confirmLabel, action) {
  Object.assign(confirmState, { open: true, title, text, confirmLabel, action })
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

function toggleFavoritesFilter() {
  filters.favoritesOnly = !filters.favoritesOnly
}

function setCategory(name) {
  filters.category = filters.category === name ? '' : name
  if (name === '') filters.category = ''
}

function clearDateFilter() {
  dateFilter.value = ''
}

function clearAllFilters() {
  searchTerm.value = ''
  filters.category = ''
  filters.favoritesOnly = false
  dateFilter.value = ''
}

function changeCalendarMonth(amount) {
  calendarMonth.value = shiftMonth(calendarMonth.value, amount)
}

function goCalendarToday() {
  calendarMonth.value = monthKey(today.value)
  dateFilter.value = ''
}

function selectCalendarDate(cell) {
  if (monthKey(cell.iso) !== calendarMonth.value) {
    calendarMonth.value = monthKey(cell.iso)
  }
  dateFilter.value = cell.iso
  openDaySheet(cell.iso)
}

async function openDaySheet(iso) {
  daySheetDate.value = iso || today.value
  daySheetOpen.value = true
  await loadDayDetails(daySheetDate.value)
}

async function loadDayDetails(iso) {
  const target = iso || daySheetDate.value
  dayLoading.value = true
  try {
    const [rows, mood] = await Promise.all([getJournalEntriesByDate(target), getMoodByDate(target)])
    if (daySheetDate.value !== target) return
    dayEntries.value = rows
    dayMood.value = mood
  } catch (err) {
    console.error('[Dawn Planner] Day details failed to load:', err)
    if (daySheetDate.value === target) {
      dayEntries.value = []
      dayMood.value = null
      ui.notify(err?.message || 'That day could not be loaded.', 'error')
    }
  } finally {
    if (daySheetDate.value === target) dayLoading.value = false
  }
}

function showDayInList() {
  daySheetOpen.value = false
  nextTick(() => {
    entriesSectionEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

watch(searchTerm, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => loadEntries(true), 220)
})

watch(
  () => [filters.category, filters.favoritesOnly, dateFilter.value],
  () => loadEntries(true)
)

watch(calendarMonth, () => {
  if (dateFilter.value && monthKey(dateFilter.value) !== calendarMonth.value) {
    dateFilter.value = ''
  }
  loadCalendar()
})

async function applyEntryIntent(intent) {
  const queryDate = String(intent?.date || '')
  if (queryDate) {
    dateFilter.value = queryDate
    calendarMonth.value = monthKey(queryDate)
  }
  const queryEntry = Number(intent?.entry)
  if (queryEntry) {
    try {
      const entry = await getJournalEntry(queryEntry)
      if (entry) openEditEntry(entry)
    } catch {
      // Ignore a stale link.
    }
  } else if (intent?.new && queryDate) {
    openNewEntry(queryDate)
  }
}

async function applyRouteQuery() {
  await applyEntryIntent({
    entry: route.query.entry,
    date: route.query.date,
    new: route.query.new ? '1' : ''
  })
}

watch(
  () => journalTabs?.entryIntent?.value,
  intent => {
    if (intent) applyEntryIntent(intent)
  },
  { immediate: true }
)

onMounted(async () => {
  today.value = todayISO()
  loadCategories()
  moodStore.load()
  refreshAll()
  if (!journalTabs) await applyRouteQuery()
})

watch(() => ui.tick, refreshAll)

defineExpose({ openNewEntry })

onBeforeUnmount(() => {
  clearTimeout(searchTimer)
})
</script>

<style scoped>
.mood-hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

.mood-blob {
  position: absolute;
  width: 140px;
  height: 140px;
  border-radius: 50%;
  right: -48px;
  top: -64px;
  background: rgba(255, 255, 255, 0.3);
  pointer-events: none;
  z-index: 0;
}

.mood-top {
  display: flex;
  align-items: center;
  gap: 11px;
  position: relative;
  z-index: 1;
}

.mood-bubble {
  width: 52px;
  height: 52px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.5);
  box-shadow: 4px 5px 11px rgba(169, 120, 98, 0.15);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.65rem;
  line-height: 1;
  flex-shrink: 0;
}

.mood-title {
  font-size: 1.1rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--tone-ink);
  margin-top: 2px;
}

.mood-note {
  font-size: 0.76rem;
  font-weight: 700;
  line-height: 1.35;
  color: var(--tone-ink-soft);
  margin-top: 3px;
}

.mood-hero .mood-edit-btn {
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.5);
  color: var(--tone-ink);
}

.mood-week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
  margin-top: 15px;
  position: relative;
  z-index: 1;
}

.mood-day {
  border: 0;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.32);
  color: var(--tone-ink-soft);
  font: inherit;
  padding: 6px 0 5px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  cursor: pointer;
  transition: transform 0.12s ease;
  min-height: 48px;
  justify-content: center;
}

.mood-day:active {
  transform: scale(0.93);
}

.mood-day.has-mood {
  color: var(--tone-ink);
  box-shadow: 2px 3px 7px rgba(169, 120, 98, 0.14);
}

.mood-day.is-today {
  outline: 2px solid rgba(69, 67, 74, 0.55);
  outline-offset: 1px;
  color: var(--tone-ink);
}

.mood-day__emoji {
  font-size: 1.08rem;
  line-height: 1.1;
  min-height: 19px;
}

.mood-day__label {
  font-size: 0.58rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  line-height: 1.1;
  opacity: 0.85;
}

.prompt-card {
  background: var(--surface-strong);
}

.prompt-text {
  font-size: 0.95rem;
  font-weight: 800;
  line-height: 1.4;
  color: var(--text);
  margin-top: 2px;
}

.calendar-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 6px 0 10px;
}

.calendar-month {
  font-size: 0.92rem;
  font-weight: 800;
}

.journal-calendar {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}

.cal-weekday {
  text-align: center;
  font-size: 0.64rem;
  font-weight: 800;
  color: var(--text-faint);
  text-transform: uppercase;
  padding-bottom: 2px;
}

.journal-cal-day {
  border: 0;
  border-radius: 12px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--text);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 800;
  aspect-ratio: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  cursor: pointer;
  padding: 2px;
  transition: transform 0.12s ease, background 0.15s ease;
}

.journal-cal-day:active {
  transform: scale(0.93);
}

.journal-cal-day.is-outside {
  opacity: 0.38;
}

.journal-cal-day.is-today {
  color: var(--tone-ink);
  background: var(--butter);
}

.journal-cal-day.is-selected {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay), 2px 3px 6px rgba(169, 120, 98, 0.18);
  opacity: 1;
}

.cal-dots {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 5px;
}

.cal-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  display: inline-block;
}

.cal-dot--entry {
  background: var(--clay);
}

.cal-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 11px;
  margin-top: 10px;
  font-size: 0.66rem;
  font-weight: 700;
  color: var(--text-soft);
}

.cal-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.cal-legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.cal-legend-dot.entry {
  background: var(--clay);
}

.cal-legend-dot.mood {
  background: var(--lavender);
}

.cal-legend-dot.today {
  background: var(--butter);
  box-shadow: 0 0 0 1px var(--clay);
}

.search-box {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 48px;
  padding: 0 12px 0 14px;
  border-radius: 18px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
}

.search-box:focus-within {
  box-shadow: var(--clay-inset), 0 0 0 2px var(--clay);
}

.search-icon {
  color: var(--text-faint);
  flex-shrink: 0;
}

.search-box input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  outline: none;
  padding: 10px 0;
}

.search-box input::placeholder {
  color: var(--text-faint);
}

.entry-card {
  border-radius: 22px;
}

.entry-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.entry-title {
  font-size: 0.98rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--text);
  overflow-wrap: anywhere;
}

.entry-sub {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 2px;
}

.date-chip {
  width: 42px;
  height: 46px;
  border-radius: 14px;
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
  font-size: 1.02rem;
  font-weight: 800;
}

.date-chip small {
  font-size: 0.6rem;
  font-weight: 800;
  text-transform: uppercase;
  color: var(--text-soft);
  letter-spacing: 0.04em;
}

.entry-star.is-favorite {
  color: #D99A2B;
}

.entry-excerpt {
  font-size: 0.84rem;
  line-height: 1.55;
  color: var(--text-soft);
  margin-top: 9px;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.entry-meta {
  margin-top: 9px;
  row-gap: 5px;
}

.entry-meta .badge {
  font-size: 0.66rem;
  padding: 3px 8px;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.mood-log-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 17px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.mood-log-emoji {
  width: 40px;
  height: 40px;
  border-radius: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.3rem;
  flex-shrink: 0;
}

.mood-log-row .list-title {
  font-size: 0.88rem;
}

.mood-log-row .list-sub {
  font-size: 0.72rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.day-mood-row {
  width: 100%;
  border: 0;
  text-align: left;
  font: inherit;
  color: var(--text);
  cursor: pointer;
}

.day-mood-row:active {
  transform: scale(0.99);
}

.day-mood-edit {
  color: var(--text-soft);
  flex-shrink: 0;
}

.day-mood-empty {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 48px;
  padding: 10px 12px;
  border: 1.5px dashed var(--border-soft);
  border-radius: 17px;
  background: var(--input-bg);
  color: var(--text-soft);
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
}

.day-mood-empty:active {
  transform: scale(0.99);
}

.day-section-label {
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-soft);
  margin: 4px 2px 0;
}

.day-empty {
  text-align: center;
  padding: 12px 8px 18px;
}

.day-empty-title {
  font-size: 0.9rem;
  font-weight: 800;
  color: var(--text);
  margin-bottom: 4px;
}

.entry-excerpt--tight {
  -webkit-line-clamp: 2;
}

.action-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  border: 0;
  border-radius: 18px;
  background: var(--surface-muted);
  color: var(--text);
  font: inherit;
  font-weight: 800;
  font-size: 0.92rem;
  padding: 0 16px;
  cursor: pointer;
  text-align: left;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.action-row:active {
  transform: translateY(2px) scale(0.985);
  box-shadow: var(--clay-pressed);
}

.action-row--danger {
  background: rgba(207, 101, 101, 0.12);
  color: var(--danger);
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
