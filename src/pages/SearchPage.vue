<template>
  <q-page class="page">
    <PageHeader title="Search" subtitle="Find anything you have written down." />

    <div class="stack">
      <label class="search-box">
        <Search :size="19" class="search-icon" />
        <input
          ref="searchInput"
          v-model="term"
          type="search"
          placeholder="Search tasks, events, journal, books, goals…"
          aria-label="Search your planner"
          autocomplete="off"
          enterkeyhint="search"
        />
        <button v-if="term" type="button" class="icon-btn icon-btn--sm" aria-label="Clear search" @click="clearSearch">
          <X :size="16" />
        </button>
      </label>

      <!-- Idle state -->
      <template v-if="!term.trim()">
        <div class="section-head" style="margin: 2px 2px 0">
          <h2 class="section-title">Quick actions</h2>
        </div>

        <div class="quick-grid">
          <button v-for="action in quickActions" :key="action.label" type="button" class="quick-tile" @click="action.run">
            <span class="quick-icon" :style="{ background: action.bg, color: 'var(--tone-ink)' }">
              <component :is="action.icon" :size="21" />
            </span>
            <span class="quick-label">{{ action.label }}</span>
            <span class="quick-hint">{{ action.hint }}</span>
          </button>
        </div>

        <ClayCard tone="butter" padding="md">
          <div class="row-start">
            <span class="icon-bubble icon-bubble--sm" style="background: rgba(255, 255, 255, 0.55); color: var(--tone-ink)">
              <Sparkles :size="18" />
            </span>
            <div class="grow">
              <p class="strong" style="font-size: 0.9rem">Search everything at once</p>
              <p class="tiny" style="margin-top: 3px">
                Try a person, a place, a feeling, or a word from a journal entry. Dawn looks through titles, notes, categories, tags and authors.
              </p>
            </div>
          </div>
        </ClayCard>
      </template>

      <!-- Searching -->
      <div v-else-if="loading" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Looking through your planner…</p>
      </div>

      <!-- Results -->
      <template v-else-if="results">
        <div class="section-head" style="margin: 2px 2px 0">
          <h2 class="section-title">Results</h2>
          <span class="tiny">{{ visibleTotal }} {{ visibleTotal === 1 ? 'match' : 'matches' }}</span>
        </div>

        <template v-if="groups.length">
          <section v-for="group in groups" :key="group.key" class="stack-sm">
            <div class="group-head">
              <span class="group-icon" :style="{ background: group.bg, color: 'var(--tone-ink)' }">
                <component :is="group.icon" :size="15" />
              </span>
              <h3 class="group-title">{{ group.label }}</h3>
              <span class="tiny">{{ group.items.length }}</span>
            </div>

            <ClayCard padding="sm">
              <button
                v-for="item in group.items"
                :key="`${item.type}-${item.id}`"
                type="button"
                class="result-row"
                @click="openResult(item)"
              >
                <span class="result-icon" :style="{ background: group.bg, color: 'var(--tone-ink)' }">
                  <component :is="group.icon" :size="17" />
                </span>
                <span class="grow">
                  <span class="result-title">{{ item.title }}</span>
                  <span v-if="item.subtitle" class="result-subtitle clamp-2">{{ item.subtitle }}</span>
                  <span v-if="item.meta" class="result-meta">{{ item.meta }}</span>
                </span>
                <ChevronRight :size="16" class="muted" />
              </button>
            </ClayCard>
          </section>
        </template>

        <ClayCard v-else padding="lg">
          <EmptyState
            :icon="SearchX"
            :title="`No matches for “${term.trim()}”`"
            text="Try a shorter word, a different spelling, or search for a category like Work, Gratitude or Fiction."
            action-label="Clear search"
            :show-plus="false"
            @action="clearSearch"
          />
        </ClayCard>
      </template>
    </div>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Search, X, ChevronRight, SearchX, Sparkles, ListTodo, CalendarClock, NotebookPen,
  BookOpen, Target, Receipt
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import { BOOK_STATUSES } from 'src/utils/constants'
import { richExcerpt } from 'src/utils/html'
import { searchEverything } from 'src/services/SearchService'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const { date, dateTime } = useFormat()

const term = ref('')
const loading = ref(false)
const results = ref(null)
const searchInput = ref(null)

let debounceTimer = null
let requestSeq = 0

const quickActions = [
  { label: 'New task', hint: 'Add to the planner', icon: ListTodo, bg: 'var(--peach)', run: () => ui.quickAdd('task') },
  { label: 'New event', hint: 'Block out time', icon: CalendarClock, bg: 'var(--sky)', run: () => ui.quickAdd('event') },
  { label: 'Journal', hint: 'Write a private note', icon: NotebookPen, bg: 'var(--butter)', run: () => ui.quickAdd('journal') },
  { label: 'Expense', hint: 'Track a purchase', icon: Receipt, bg: 'var(--mint)', run: () => ui.quickAdd('expense') },
  { label: 'Reading', hint: 'Open your shelf', icon: BookOpen, bg: 'var(--rose)', run: () => router.push('/reading') },
  { label: 'Goals', hint: 'Review your vision', icon: Target, bg: 'var(--lavender)', run: () => router.push('/goals') }
]

const visibleTotal = computed(() => {
  const data = results.value
  if (!data) return 0
  return data.tasks.length + data.events.length + data.journal.length + data.books.length + data.goals.length
})

const groups = computed(() => {
  const data = results.value
  if (!data) return []
  return [
    {
      key: 'tasks',
      label: 'Tasks',
      icon: ListTodo,
      bg: 'var(--peach)',
      items: data.tasks.map(row => ({
        id: row.id,
        type: 'task',
        title: row.title,
        subtitle: richExcerpt(row.description || row.notes || '', 90),
        meta: [row.category, row.due_date ? `Due ${date(row.due_date)}` : '', statusLabel(row.status)].filter(Boolean).join(' · ')
      }))
    },
    {
      key: 'events',
      label: 'Events',
      icon: CalendarClock,
      bg: 'var(--sky)',
      items: data.events.map(row => ({
        id: row.id,
        type: 'event',
        title: row.title,
        subtitle: richExcerpt(row.description || '', 90),
        meta: [dateTime(row.start_at), row.location, row.category].filter(Boolean).join(' · ')
      }))
    },
    {
      key: 'journal',
      label: 'Journal',
      icon: NotebookPen,
      bg: 'var(--butter)',
      items: data.journal.map(row => ({
        id: row.id,
        type: 'journal',
        title: row.title || 'Untitled entry',
        subtitle: richExcerpt(row.content || '', 100),
        meta: [date(row.entry_date), row.category, row.mood].filter(Boolean).join(' · ')
      }))
    },
    {
      key: 'books',
      label: 'Books',
      icon: BookOpen,
      bg: 'var(--rose)',
      items: data.books.map(row => ({
        id: row.id,
        type: 'book',
        title: row.title,
        subtitle: row.author || '',
        meta: [bookStatusLabel(row.status), row.shelf, row.current_page ? `Page ${row.current_page}` : ''].filter(Boolean).join(' · ')
      }))
    },
    {
      key: 'goals',
      label: 'Goals',
      icon: Target,
      bg: 'var(--lavender)',
      items: data.goals.map(row => ({
        id: row.id,
        type: 'goal',
        title: row.title,
        subtitle: richExcerpt(row.description || '', 90),
        meta: [row.category, goalStatusLabel(row.status), `${Math.round(Number(row.progress) || 0)}%`, row.target_date ? date(row.target_date) : ''].filter(Boolean).join(' · ')
      }))
    }
  ].filter(group => group.items.length)
})

function statusLabel(value) {
  if (!value) return ''
  return String(value).replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())
}

function bookStatusLabel(value) {
  return BOOK_STATUSES.find(status => status.value === value)?.label || ''
}

function goalStatusLabel(value) {
  if (value === 'completed') return 'Completed'
  if (value === 'archived') return 'Archived'
  return 'Active'
}

function clearSearch() {
  term.value = ''
  results.value = null
  searchInput.value?.focus()
}

async function runSearch(query) {
  const id = ++requestSeq
  loading.value = true
  try {
    const data = await searchEverything(query)
    if (id !== requestSeq) return
    results.value = data
  } catch (err) {
    if (id !== requestSeq) return
    results.value = null
    ui.notify(err?.message || 'Search is not available right now.', 'error')
  } finally {
    if (id === requestSeq) loading.value = false
  }
}

function openResult(item) {
  if (item.type === 'task') {
    router.push({ path: '/planner', query: { task: item.id } })
    return
  }
  if (item.type === 'book') {
    router.push({ path: '/reading', query: { book: item.id } })
    return
  }
  if (item.type === 'goal') {
    router.push({ path: '/goals', query: { goal: item.id } })
    return
  }
  if (item.type === 'event') {
    router.push('/calendar')
    return
  }
  router.push('/journal')
}

onMounted(async () => {
  const initial = route.query.q
  if (initial) {
    term.value = String(initial)
  }
  await nextTick()
  searchInput.value?.focus()
})

watch(term, value => {
  if (debounceTimer) clearTimeout(debounceTimer)
  const query = value.trim()
  if (!query) {
    requestSeq += 1
    results.value = null
    loading.value = false
    return
  }
  loading.value = true
  debounceTimer = setTimeout(() => runSearch(query), 260)
})

watch(() => ui.tick, () => {
  const query = term.value.trim()
  if (query) runSearch(query)
})

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
})
</script>

<style scoped>
.search-box {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 54px;
  padding: 0 13px 0 15px;
  border-radius: 20px;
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
  font-size: 0.92rem;
  font-weight: 600;
  outline: none;
  padding: 12px 0;
}

.search-box input::placeholder {
  color: var(--text-faint);
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.quick-tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  border: 0;
  font: inherit;
  text-align: left;
  padding: 14px;
  border-radius: 20px;
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--clay-shadow);
  cursor: pointer;
  min-height: 122px;
}

.quick-tile:active {
  transform: translateY(1px);
}

.quick-icon {
  width: 42px;
  height: 42px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 5px;
  box-shadow: 3px 4px 10px rgba(169, 120, 98, 0.16), -2px -2px 7px rgba(255, 255, 255, 0.6);
}

.quick-label {
  font-size: 0.9rem;
  font-weight: 800;
  line-height: 1.25;
}

.quick-hint {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-soft);
  line-height: 1.35;
}

.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 3px;
}

.group-icon {
  width: 27px;
  height: 27px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.group-title {
  font-size: 0.88rem;
  font-weight: 800;
  color: var(--text);
  flex: 1;
}

.result-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  padding: 10px 7px;
  border-radius: 16px;
  cursor: pointer;
}

.result-row + .result-row {
  border-top: 1px solid var(--border-soft);
}

.result-row:active {
  background: var(--surface-muted);
}

.result-icon {
  width: 38px;
  height: 38px;
  border-radius: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 2px 3px 8px rgba(169, 120, 98, 0.14), -2px -2px 6px rgba(255, 255, 255, 0.55);
}

.result-title {
  display: block;
  font-size: 0.88rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.result-subtitle {
  display: block;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-soft);
  line-height: 1.42;
  margin-top: 1px;
}

.result-meta {
  display: block;
  font-size: 0.69rem;
  font-weight: 700;
  color: var(--text-faint);
  margin-top: 3px;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}
</style>
