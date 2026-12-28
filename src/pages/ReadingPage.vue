<template>
  <q-page class="page">
    <PageHeader title="Reading" subtitle="Your shelf, your pace, kept offline.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add a book" @click="openEditor()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div class="stack">
      <!-- Reading goal hero -->
      <ClayCard tone="peach" padding="lg" class="reading-hero">
        <span class="hero-blob" aria-hidden="true"></span>
        <div class="hero-top">
          <ProgressRing :value="goalPercent" :size="86" :stroke="9" color="#A97862" aria-label="Reading goal progress">
            <span class="hero-ring-text">{{ stats.completedThisYear }}<small>/{{ readingGoal }}</small></span>
          </ProgressRing>
          <div class="grow">
            <p class="eyebrow">{{ currentYear }} reading goal</p>
            <h2 class="hero-heading">{{ goalMessage }}</h2>
            <p class="hero-sub">
              {{ stats.completedThisYear }} of {{ readingGoal }} {{ readingGoal === 1 ? 'book' : 'books' }} finished this year
            </p>
            <button type="button" class="text-link" style="margin-top: 8px" @click="openGoalSheet">
              <Target :size="14" /> Edit goal
            </button>
          </div>
        </div>
      </ClayCard>

      <!-- Stats -->
      <div class="stat-grid">
        <StatTile label="Books on shelf" :value="stats.totalBooks" :icon="Library" icon-bg="var(--lavender)" />
        <StatTile label="Finished" :value="stats.completed" :icon="BookOpenCheck" icon-bg="var(--mint)" />
        <StatTile label="Reading now" :value="stats.reading" :icon="BookOpen" icon-bg="var(--sky)" />
        <StatTile label="Want to read" :value="stats.wantToRead" :icon="Bookmark" icon-bg="var(--butter)" />
        <StatTile label="Pages read" :value="number(stats.pagesRead)" :icon="FileText" icon-bg="var(--peach)" :hint="`in ${currentYear}`" />
        <StatTile label="Favorites" :value="stats.favorites" :icon="Heart" icon-bg="var(--rose)" />
      </div>

      <!-- Filters -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Your shelf</h2>
        <span class="tiny">{{ visibleBooks.length }} {{ visibleBooks.length === 1 ? 'book' : 'books' }}</span>
      </div>

      <label class="search-box">
        <Search :size="17" class="search-icon" />
        <input v-model="searchTerm" type="search" placeholder="Search title, author, notes…" aria-label="Search books" autocomplete="off" />
        <button v-if="searchTerm" type="button" class="icon-btn icon-btn--sm" aria-label="Clear search" @click="searchTerm = ''">
          <X :size="15" />
        </button>
      </label>

      <div class="chip-row" role="group" aria-label="Filter books by status">
        <button
          type="button"
          class="chip"
          :class="{ 'chip--active': statusFilter === '' }"
          :aria-pressed="statusFilter === ''"
          @click="statusFilter = ''"
        >
          All
        </button>
        <button
          v-for="status in BOOK_STATUSES"
          :key="status.value"
          type="button"
          class="chip"
          :class="{ 'chip--active': statusFilter === status.value }"
          :aria-pressed="statusFilter === status.value"
          @click="statusFilter = status.value"
        >
          {{ status.label }}
        </button>
        <button
          type="button"
          class="chip"
          :class="{ 'chip--active': favoritesOnly }"
          :aria-pressed="favoritesOnly"
          @click="favoritesOnly = !favoritesOnly"
        >
          <Heart :size="13" :fill="favoritesOnly ? 'currentColor' : 'none'" /> Favorites
        </button>
      </div>

      <label v-if="shelves.length > 1" class="field" style="margin-top: -4px">
        <span class="field-label">Shelf</span>
        <select v-model="shelfFilter" class="field-select">
          <option value="">All shelves</option>
          <option v-for="shelf in shelves" :key="shelf" :value="shelf">{{ shelf }}</option>
        </select>
      </label>

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Opening your shelf…</p>
      </div>

      <template v-else>
        <div v-if="visibleBooks.length" class="stack">
          <ClayCard v-for="book in visibleBooks" :key="book.id" padding="md" class="book-card">
            <div class="book-head">
              <div class="book-cover">
                <img v-if="book.cover" :src="book.cover" :alt="`Cover of ${book.title}`" />
                <BookOpen v-else :size="24" />
              </div>
              <div class="grow">
                <p class="book-title">{{ book.title }}</p>
                <p class="book-author">{{ book.author || 'Unknown author' }}</p>
                <div class="badge-row" style="margin-top: 6px">
                  <span class="badge" :class="statusBadgeClass(book.status)">{{ statusLabel(book.status) }}</span>
                  <span class="badge">{{ book.shelf || 'Uncategorized' }}</span>
                </div>
              </div>
              <button
                type="button"
                class="icon-btn icon-btn--sm"
                :class="{ 'icon-btn--active': Number(book.is_favorite) }"
                :aria-label="Number(book.is_favorite) ? `Remove ${book.title} from favorites` : `Add ${book.title} to favorites`"
                :aria-pressed="Boolean(Number(book.is_favorite))"
                @click="toggleFavorite(book)"
              >
                <Heart :size="17" :fill="Number(book.is_favorite) ? 'currentColor' : 'none'" />
              </button>
            </div>

            <div class="row-between tiny" style="margin-top: 10px">
              <span>{{ pageLabel(book) }}</span>
              <span class="strong">{{ bookPercent(book) }}%</span>
            </div>
            <ProgressBar :value="bookPercent(book)" :height="8" color="#FFC9B5" :aria-label="`${book.title} reading progress`" style="margin-top: 5px" />

            <div class="book-actions">
              <button v-if="book.status === 'want_to_read'" type="button" class="btn btn-soft btn-sm" @click="startReading(book)">
                <Play :size="15" /> Start reading
              </button>
              <button v-else type="button" class="btn btn-soft btn-sm" @click="openProgress(book)">
                <TrendingUp :size="15" /> Log progress
              </button>
              <span class="grow"></span>
              <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Edit ${book.title}`" @click="openEditor(book)">
                <Pencil :size="16" />
              </button>
              <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete ${book.title}`" @click="askDelete(book)">
                <Trash2 :size="16" />
              </button>
            </div>
          </ClayCard>
        </div>

        <ClayCard v-else padding="lg">
          <EmptyState
            v-if="!books.length"
            :icon="BookOpen"
            title="Your shelf is waiting"
            text="Add the book on your nightstand, the one you keep meaning to start, or a favorite you want to revisit."
            action-label="Add a book"
            @action="openEditor()"
          />
          <EmptyState
            v-else
            :icon="Search"
            title="No books match"
            text="Try another status, shelf, or search term to find the book you are looking for."
            action-label="Clear filters"
            :show-plus="false"
            @action="clearFilters"
          />
        </ClayCard>
      </template>
    </div>

    <!-- Book editor -->
    <BookEditorSheet v-model="editorOpen" :book="editingBook" @saved="onBookSaved" />

    <!-- Log progress sheet -->
    <ClaySheet v-model="progressOpen" :title="progressBook?.title || 'Log progress'" subtitle="A few pages is still progress.">
      <template v-if="progressBook">
        <div class="progress-hero">
          <ProgressRing :value="bookPercent(progressBook, progressForm.page)" :size="92" :stroke="9" color="#A97862" aria-label="Book progress">
            <span class="hero-ring-text">{{ bookPercent(progressBook, progressForm.page) }}<small>%</small></span>
          </ProgressRing>
          <div class="grow">
            <p class="eyebrow">Currently on page</p>
            <p class="progress-page">{{ number(progressForm.page) }}<span v-if="progressBook.total_pages"> / {{ number(progressBook.total_pages) }}</span></p>
            <p class="tiny">{{ progressBook.author || 'Unknown author' }}</p>
          </div>
        </div>

        <form id="reading-progress-form" novalidate @submit.prevent="saveProgress">
          <label class="field">
            <span class="field-label">Current page</span>
            <input
              v-model.number="progressForm.page"
              class="field-input"
              type="number"
              min="0"
              :max="progressBook.total_pages || undefined"
              inputmode="numeric"
            />
          </label>

          <div class="wrap" style="gap: 8px; margin-bottom: 14px">
            <button
              v-for="step in [5, 10, 25]"
              :key="step"
              type="button"
              class="chip"
              @click="bumpPage(step)"
            >
              +{{ step }} pages
            </button>
            <button
              v-if="progressBook.total_pages"
              type="button"
              class="chip"
              @click="progressForm.page = Number(progressBook.total_pages)"
            >
              Finished
            </button>
          </div>

          <div class="field-row">
            <label class="field">
              <span class="field-label">Reading date</span>
              <input v-model="progressForm.date" class="field-input" type="date" />
            </label>
            <label class="field">
              <span class="field-label">Note</span>
              <input v-model.trim="progressForm.note" class="field-input" type="text" maxlength="140" placeholder="Optional thought" />
            </label>
          </div>
        </form>
      </template>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="progressOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="reading-progress-form" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          Save progress
        </button>
      </template>
    </ClaySheet>

    <!-- Reading goal sheet -->
    <ClaySheet v-model="goalOpen" title="Reading goal" subtitle="How many books would you like to finish this year?">
      <form id="reading-goal-form" novalidate @submit.prevent="saveGoal">
        <label class="field">
          <span class="field-label">Books per year</span>
          <input v-model.number="goalForm.value" class="field-input" type="number" min="1" max="365" inputmode="numeric" />
        </label>
        <p class="form-note">
          <Target :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>You have finished {{ stats.completedThisYear }} {{ stats.completedThisYear === 1 ? 'book' : 'books' }} so far in {{ currentYear }}. A goal between 6 and 24 works for most readers.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="goalOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="reading-goal-form" :disabled="saving">Save goal</button>
      </template>
    </ClaySheet>

    <!-- Confirm delete -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runDelete">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          Delete book
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Plus, Search, X, BookOpen, BookOpenCheck, Bookmark, Library, Heart, Target, TrendingUp,
  FileText, Pencil, Trash2, Play, LoaderCircle
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import BookEditorSheet from 'src/components/BookEditorSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import { BOOK_STATUSES } from 'src/utils/constants'
import { readingProgress, readingStats } from 'src/utils/readingStats'
import { todayISO } from 'src/utils/dates'
import { listBooks, getAllReadingLogs, getBook } from 'src/database/repositories/readingRepository'
import {
  getReadingGoal, saveReadingGoal, logReadingProgress, setBookStatus, toggleBookFavorite, deleteBookById
} from 'src/services/ReadingService'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const { number } = useFormat()

const currentYear = new Date().getFullYear()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const books = ref([])
const logs = ref([])
const readingGoal = ref(12)

const searchTerm = ref('')
const statusFilter = ref('')
const shelfFilter = ref('')
const favoritesOnly = ref(false)

const editorOpen = ref(false)
const editingBook = ref(null)

const progressOpen = ref(false)
const progressBookId = ref(null)
const progressForm = reactive({ page: 0, date: todayISO(), note: '' })

const goalOpen = ref(false)
const goalForm = reactive({ value: 12 })

const confirmState = reactive({ open: false, title: '', text: '', book: null })
const confirmBusy = ref(false)

const progressBook = computed(() => books.value.find(book => book.id === progressBookId.value) || null)

const stats = computed(() => readingStats(books.value, logs.value, currentYear))

const goalPercent = computed(() => {
  if (!readingGoal.value) return 0
  return Math.min(100, Math.round((stats.value.completedThisYear / readingGoal.value) * 100))
})

const goalMessage = computed(() => {
  if (!stats.value.completedThisYear) return 'A new chapter begins'
  if (goalPercent.value >= 100) return 'Goal complete — beautifully done'
  if (goalPercent.value >= 50) return 'More than halfway there'
  return 'One page at a time'
})

const shelves = computed(() => {
  const set = new Set(books.value.map(book => book.shelf || 'Uncategorized'))
  return [...set].sort((a, b) => a.localeCompare(b))
})

const visibleBooks = computed(() => {
  const term = searchTerm.value.trim().toLowerCase()
  return books.value.filter(book => {
    if (statusFilter.value && book.status !== statusFilter.value) return false
    if (shelfFilter.value && (book.shelf || 'Uncategorized') !== shelfFilter.value) return false
    if (favoritesOnly.value && !Number(book.is_favorite)) return false
    if (!term) return true
    return [book.title, book.author, book.notes, book.shelf]
      .some(value => String(value || '').toLowerCase().includes(term))
  })
})

function statusLabel(value) {
  return BOOK_STATUSES.find(status => status.value === value)?.label || 'Want to read'
}

function statusBadgeClass(value) {
  if (value === 'completed') return 'badge--mint'
  if (value === 'reading') return 'badge--sky'
  if (value === 'paused') return 'badge--butter'
  return 'badge--peach'
}

function bookPercent(book, pageOverride = null) {
  if (!book) return 0
  const page = pageOverride === null ? Number(book.current_page) : Number(pageOverride)
  return Math.round(readingProgress(page, book.total_pages))
}

function pageLabel(book) {
  const total = Number(book.total_pages) || 0
  if (!total) return `${number(book.current_page)} pages logged`
  return `Page ${number(book.current_page)} of ${number(total)}`
}

function clearFilters() {
  searchTerm.value = ''
  statusFilter.value = ''
  shelfFilter.value = ''
  favoritesOnly.value = false
}

function openEditor(book = null) {
  editingBook.value = book
  editorOpen.value = true
}

async function onBookSaved() {
  await load()
}

function openProgress(book) {
  if (!book) return
  progressBookId.value = book.id
  Object.assign(progressForm, {
    page: Number(book.current_page) || 0,
    date: todayISO(),
    note: ''
  })
  progressOpen.value = true
}

function bumpPage(step) {
  const total = Number(progressBook.value?.total_pages) || 0
  const next = (Number(progressForm.page) || 0) + step
  progressForm.page = total > 0 ? Math.min(total, next) : next
}

async function saveProgress() {
  if (saving.value || !progressBook.value) return
  saving.value = true
  try {
    await logReadingProgress(progressBook.value.id, progressForm.page, progressForm.note, progressForm.date)
    progressOpen.value = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not log your progress.', 'error')
  } finally {
    saving.value = false
  }
}

async function startReading(book) {
  try {
    await setBookStatus(book.id, 'reading')
    await load()
    openProgress({ ...book, status: 'reading' })
  } catch (err) {
    ui.notify(err?.message || 'Could not start this book.', 'error')
  }
}

async function toggleFavorite(book) {
  try {
    await toggleBookFavorite(book.id, !Number(book.is_favorite))
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update favorites.', 'error')
  }
}

function openGoalSheet() {
  goalForm.value = readingGoal.value
  goalOpen.value = true
}

async function saveGoal() {
  if (saving.value) return
  saving.value = true
  try {
    readingGoal.value = await saveReadingGoal(goalForm.value)
    goalOpen.value = false
  } catch (err) {
    ui.notify(err?.message || 'Could not save your reading goal.', 'error')
  } finally {
    saving.value = false
  }
}

function askDelete(book) {
  Object.assign(confirmState, {
    open: true,
    title: `Delete “${book.title}”?`,
    text: 'This removes the book and its reading log from this device. This cannot be undone.',
    book
  })
}

async function runDelete() {
  if (confirmBusy.value || !confirmState.book) return
  confirmBusy.value = true
  try {
    await deleteBookById(confirmState.book.id)
    confirmState.open = false
    confirmState.book = null
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not delete this book.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

async function load() {
  loading.value = true
  try {
    const [bookRows, logRows, goal] = await Promise.all([
      listBooks({ limit: 500 }),
      getAllReadingLogs(),
      getReadingGoal()
    ])
    books.value = bookRows
    logs.value = logRows
    readingGoal.value = goal
    loaded.value = true
  } catch (err) {
    ui.notify(err?.message || 'Could not open your shelf.', 'error')
  } finally {
    loading.value = false
  }
}

async function handleQuery() {
  const query = route.query || {}
  if (!query.book) return
  const queryId = String(query.book)
  // The route watcher can fire before the shelf finishes loading, so fall back
  // to reading the book straight from the database.
  let book = books.value.find(item => String(item.id) === queryId)
  if (!book) {
    try {
      book = await getBook(Number(query.book))
    } catch {
      book = null
    }
  }
  // Strip the deep-link query before opening the sheet: navigating while a
  // q-dialog is visible makes Quasar close it again.
  const nextQuery = { ...route.query }
  delete nextQuery.book
  await router.replace({ path: route.path, query: nextQuery })
  if (book) openProgress(book)
}

onMounted(async () => {
  await load()
  await handleQuery()
})

watch(() => ui.tick, load)
watch(() => route.query, query => {
  if (query.book) handleQuery()
})
</script>

<style scoped>
.reading-hero {
  position: relative;
  overflow: hidden;
}

.hero-blob {
  position: absolute;
  width: 180px;
  height: 180px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.34);
  top: -70px;
  right: -50px;
  pointer-events: none;
}

.hero-top {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
}

.hero-ring-text {
  font-size: 1.2rem;
  font-weight: 800;
  color: var(--tone-ink);
  line-height: 1;
}

.hero-ring-text small {
  font-size: 0.68em;
  font-weight: 700;
}

.hero-heading {
  font-size: 1.12rem;
  font-weight: 800;
  line-height: 1.25;
  margin-top: 2px;
}

.hero-sub {
  font-size: 0.8rem;
  font-weight: 650;
  color: var(--tone-ink-soft);
  margin-top: 3px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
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

.badge-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.book-card {
  border-radius: 22px;
}

.book-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.book-cover {
  width: 58px;
  height: 82px;
  border-radius: 14px;
  overflow: hidden;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(145deg, var(--peach), var(--butter));
  color: var(--tone-ink-soft);
  box-shadow: 4px 5px 12px rgba(169, 120, 98, 0.2), -3px -3px 8px rgba(255, 255, 255, 0.65);
}

.book-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.book-title {
  font-size: 0.98rem;
  font-weight: 800;
  line-height: 1.28;
  color: var(--text);
  overflow-wrap: anywhere;
}

.book-author {
  font-size: 0.78rem;
  font-weight: 650;
  color: var(--text-soft);
  margin-top: 2px;
}

.book-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}

.progress-hero {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 4px 0 18px;
}

.progress-page {
  font-size: 1.5rem;
  font-weight: 800;
  line-height: 1.15;
  margin-top: 2px;
}

.progress-page span {
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--text-soft);
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
