<template>
  <div>
    <div class="stack">
      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Opening your journal…</p>
      </div>

      <ClayCard v-else-if="loadError" padding="lg">
        <EmptyState :icon="CircleAlert" title="Journal could not load" :text="loadError" action-label="Try again" :show-plus="false" @action="loadAll" />
      </ClayCard>

      <template v-else>
        <!-- Today -->
        <ClayCard padding="md" class="today-card">
          <div class="row-between" style="margin-bottom: 9px">
            <div>
              <p class="eyebrow">Today</p>
              <h2 class="today-date">{{ formatLongDate(today) }}</h2>
            </div>
            <button type="button" class="btn btn-primary btn-sm" @click="openWrite">
              <PenLine :size="14" /> Write
            </button>
          </div>
          <div class="today-grid">
            <button type="button" class="today-tile today-mood" :style="moodTileStyle" @click="moodSheetOpen = true">
              <span class="tile-eyebrow">Today's mood</span>
              <template v-if="todayMood.mood">
                <span class="mood-emoji">{{ moodStore.meta(todayMood.mood).emoji }}</span>
                <span class="mood-label">{{ moodStore.meta(todayMood.mood).label }}</span>
                <span v-if="todayMood.intensity" class="tiny">Intensity {{ todayMood.intensity }} of 5</span>
                <span v-if="todayMood.source === 'journal_fallback'" class="badge badge--pastel">From journal</span>
                <span class="tile-link">Change mood</span>
              </template>
              <template v-else>
                <span class="mood-emoji">🙂</span>
                <span class="mood-label">How are you?</span>
                <span class="tile-link">Set today's mood</span>
              </template>
            </button>

            <div class="today-tile today-entry">
              <span class="tile-eyebrow">Today's entry</span>
              <template v-if="todayLatest">
                <div class="row-start" style="gap: 6px; flex-wrap: wrap">
                  <span class="badge badge--lavender">{{ typeLabel(todayLatest.entry_type) }}</span>
                  <span v-if="todayLatest.mood" class="badge badge--pastel">{{ moodStore.meta(todayLatest.mood).emoji }} {{ moodStore.meta(todayLatest.mood).label }}</span>
                </div>
                <p class="entry-title clamp-2">{{ todayLatest.title }}</p>
                <p v-if="entryExcerpt(todayLatest)" class="entry-excerpt clamp-2">{{ entryExcerpt(todayLatest) }}</p>
                <div class="row-start" style="gap: 6px; margin-top: auto; padding-top: 7px">
                  <button type="button" class="btn btn-soft btn-sm" @click="openEntry(todayLatest)">Open entry</button>
                  <span v-if="todayEntries.length > 1" class="tiny">+{{ todayEntries.length - 1 }} more today</span>
                </div>
              </template>
              <template v-else>
                <p class="entry-empty">Nothing written yet today.</p>
                <p class="tiny">A single sentence counts.</p>
                <button type="button" class="btn btn-soft btn-sm" style="margin-top: auto; align-self: flex-start" @click="openWrite">Start writing</button>
              </template>
            </div>
          </div>
        </ClayCard>

        <!-- Create shortcuts -->
        <div class="create-grid" aria-label="Create journal content">
          <button type="button" class="create-card create-card--wide" @click="openWrite">
            <span class="create-icon" style="background: var(--peach); color: var(--tone-ink)"><PenLine :size="19" /></span>
            <span class="create-copy">
              <span class="create-title">Write journal</span>
              <span class="tiny">Text, mood, tags and photos</span>
            </span>
            <ChevronRight :size="17" class="create-arrow" />
          </button>
          <button type="button" class="create-card" @click="router.push('/journal/voice')">
            <span class="create-icon" style="background: var(--rose); color: var(--tone-ink)"><Mic :size="18" /></span>
            <span class="create-title">Voice</span>
            <span class="tiny">Speak a note</span>
          </button>
          <button type="button" class="create-card" @click="router.push('/journal/photo')">
            <span class="create-icon" style="background: var(--sky); color: var(--tone-ink)"><Camera :size="18" /></span>
            <span class="create-title">Photo</span>
            <span class="tiny">Keep a memory</span>
          </button>
          <button type="button" class="create-card" @click="router.push('/journal/guided')">
            <span class="create-icon" style="background: var(--lavender); color: var(--tone-ink)"><Compass :size="18" /></span>
            <span class="create-title">Guided</span>
            <span class="tiny">Prompts that help</span>
          </button>
          <button type="button" class="create-card" @click="router.push('/journal/gratitude')">
            <span class="create-icon" style="background: var(--butter); color: var(--tone-ink)"><Heart :size="18" /></span>
            <span class="create-title">Gratitude</span>
            <span class="tiny">Notice something good</span>
          </button>
        </div>

        <!-- Stats -->
        <div class="hub-stats">
          <ClayCard padding="md">
            <div class="row-start" style="gap: 9px">
              <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink)"><Flame :size="17" /></span>
              <div>
                <p class="stat-title">Journaling streak</p>
                <p class="tiny">Consecutive days with an entry</p>
              </div>
            </div>
            <div class="stat-pair">
              <div>
                <p class="stat-big">{{ streak.current }}</p>
                <p class="stat-label">Current days</p>
              </div>
              <div>
                <p class="stat-big">{{ streak.longest }}</p>
                <p class="stat-label">Longest</p>
              </div>
              <div>
                <p class="stat-big">{{ streak.totalDays }}</p>
                <p class="stat-label">Active days</p>
              </div>
            </div>
          </ClayCard>

          <ClayCard padding="md">
            <div class="row-start" style="gap: 9px">
              <span class="icon-bubble icon-bubble--sm" style="background: var(--butter); color: var(--tone-ink)"><Heart :size="17" /></span>
              <div>
                <p class="stat-title">Gratitude today</p>
                <p class="tiny">{{ gratitude.total }} saved in total</p>
              </div>
            </div>
            <p class="stat-big" style="margin-top: 10px">{{ gratitude.todayEntries.length }}</p>
            <p class="stat-label">{{ gratitude.todayEntries.length === 1 ? 'item today' : 'items today' }}</p>
            <p v-if="gratitude.todayEntries.length" class="tiny clamp-2" style="margin-top: 4px">“{{ gratitude.todayEntries[0].gratitude_text }}”</p>
            <button type="button" class="btn btn-soft btn-sm btn-block" style="margin-top: 9px" @click="router.push('/journal/gratitude')">
              {{ gratitude.todayEntries.length ? 'Open gratitude' : 'Add gratitude' }}
            </button>
          </ClayCard>
        </div>

        <!-- Suggested guided prompt -->
        <ClayCard v-if="guidedPrompt" tone="lavender" padding="md">
          <div class="row-start" style="gap: 9px">
            <span class="icon-bubble icon-bubble--sm" style="background: rgba(255, 255, 255, 0.5); color: var(--tone-ink)"><Sparkles :size="17" /></span>
            <div class="grow">
              <p class="eyebrow" style="color: var(--tone-ink-soft)">Suggested prompt · {{ guidedPrompt.category }}</p>
              <p class="prompt-text">{{ guidedPrompt.prompt_text }}</p>
            </div>
          </div>
          <div class="row-between" style="margin-top: 10px; gap: 7px">
            <button type="button" class="btn btn-soft btn-sm" @click="router.push('/journal/guided')">More prompts</button>
            <button type="button" class="btn btn-primary btn-sm" @click="router.push('/journal/guided')">
              <PenLine :size="14" /> Reflect on this
            </button>
          </div>
        </ClayCard>

        <!-- Year in Pixels preview -->
        <ClayCard padding="md">
          <div class="row-between" style="margin-bottom: 9px">
            <div>
              <h2 class="section-title">Year in Pixels</h2>
              <p class="tiny">{{ yearPreview.stats.recordedDays }} of {{ yearPreview.stats.totalDays }} days with a mood in {{ yearPreview.year }}</p>
            </div>
            <button type="button" class="btn btn-soft btn-sm" @click="openTab('year')">
              Open <ChevronRight :size="14" />
            </button>
          </div>
          <div class="yp-preview" role="img" :aria-label="`Year in Pixels preview for ${yearPreview.year}`">
            <div v-for="month in yearPreview.months" :key="month.key" class="yp-row">
              <span class="yp-month">{{ month.short }}</span>
              <span class="yp-days">
                <span
                  v-for="day in month.days"
                  :key="day.iso"
                  class="yp-cell"
                  :class="{ 'is-today': day.isToday, 'has-entry': day.hasEntries && !day.mood }"
                  :style="{ background: day.color || undefined }"
                ></span>
              </span>
            </div>
          </div>
          <button v-if="!yearPreview.stats.recordedDays" type="button" class="text-link" style="margin-top: 9px" @click="moodSheetOpen = true">
            Set today's mood to start your year
          </button>
        </ClayCard>

        <!-- Monthly activity -->
        <ClayCard padding="md">
          <div class="section-head" style="margin: 0 0 8px">
            <h2 class="section-title">Monthly journaling activity</h2>
            <span class="tiny">{{ thisMonthCount }} this month</span>
          </div>
          <div v-if="monthlyActivity.some(row => row.count)" class="month-chart" role="img" aria-label="Journal entries over the last six months">
            <div v-for="row in monthlyActivity" :key="row.month" class="month-col">
              <span class="month-count">{{ row.count }}</span>
              <span class="month-bar-track">
                <span class="month-bar" :style="{ height: `${barHeight(row.count)}px` }"></span>
              </span>
              <span class="month-label">{{ row.label }}</span>
            </div>
          </div>
          <p v-else class="tiny">No entries in the last six months yet. Write today to begin the chart.</p>
          <p v-if="typeCountsText" class="tiny" style="margin-top: 9px">{{ typeCountsText }}</p>
        </ClayCard>

        <!-- Recent entries -->
        <div class="section-head">
          <h2 class="section-title">Recent journal entries</h2>
          <button type="button" class="text-link" @click="openTab('entries')">All entries <ChevronRight :size="13" /></button>
        </div>
        <ClayCard v-if="recentEntries.length" padding="sm">
          <div class="stack-sm">
            <button v-for="entry in recentEntries" :key="entry.id" type="button" class="recent-row" @click="openEntry(entry)">
              <span class="recent-date">
                <span class="recent-day">{{ entryDay(entry.entry_date) }}</span>
                <span class="recent-month">{{ entryMonth(entry.entry_date) }}</span>
              </span>
              <span class="grow" style="min-width: 0; text-align: left">
                <span class="recent-title clamp-2">{{ entry.title }}</span>
                <span class="recent-meta">
                  <span v-if="entry.entry_type && entry.entry_type !== 'text'" class="badge badge--pastel">{{ typeLabel(entry.entry_type) }}</span>
                  <span v-if="entry.mood" class="badge badge--pastel">{{ moodStore.meta(entry.mood).emoji }} {{ moodStore.meta(entry.mood).label }}</span>
                  <span v-if="entry.is_favorite" class="fav-star" aria-label="Favorite"><Star :size="13" fill="currentColor" /></span>
                </span>
                <span v-if="entryExcerpt(entry)" class="recent-excerpt clamp-2">{{ entryExcerpt(entry) }}</span>
              </span>
              <ChevronRight :size="16" class="recent-arrow" />
            </button>
          </div>
        </ClayCard>
        <ClayCard v-else padding="md" class="empty-soft">
          <p class="tiny">No journal entries yet. Start with today — a title and a few lines are enough.</p>
        </ClayCard>

        <!-- Recent photos -->
        <div class="section-head">
          <h2 class="section-title">Recent photos</h2>
          <button type="button" class="text-link" @click="router.push('/journal/photo')">Photo journal <ChevronRight :size="13" /></button>
        </div>
        <ClayCard v-if="recentPhotos.length" padding="sm">
          <div class="mini-photo-grid">
            <button
              v-for="photo in recentPhotos"
              :key="photo.id"
              type="button"
              class="mini-photo"
              :aria-label="`Open photo journal: ${photo.entry.title}`"
              @click="router.push('/journal/photo')"
            >
              <img v-if="photoThumbs[photo.id]" :src="photoThumbs[photo.id]" :alt="photo.entry.title" loading="lazy" />
              <span v-else class="mini-photo-missing"><ImageOff :size="18" /><span>File missing</span></span>
              <span class="mini-photo-caption">{{ photo.entry.title }}</span>
            </button>
          </div>
        </ClayCard>
        <ClayCard v-else padding="md" class="empty-soft">
          <p class="tiny">No photos yet. A picture can hold a whole day.</p>
          <button type="button" class="text-link" style="margin-top: 6px" @click="router.push('/journal/photo')"><Plus :size="14" /> Add a photo memory</button>
        </ClayCard>

        <!-- Recent voice -->
        <div class="section-head">
          <h2 class="section-title">Recent voice recordings</h2>
          <button type="button" class="text-link" @click="router.push('/journal/voice')">Voice journal <ChevronRight :size="13" /></button>
        </div>
        <ClayCard v-if="recentVoice.length" padding="sm">
          <div class="stack-sm">
            <button v-for="note in recentVoice" :key="note.attachmentId" type="button" class="voice-row" @click="router.push('/journal/voice')">
              <span class="voice-icon"><Mic :size="16" /></span>
              <span class="grow" style="min-width: 0; text-align: left">
                <span class="recent-title clamp-1">{{ note.title }}</span>
                <span class="list-sub">{{ formatLongDate(note.entryDate, false) }} · {{ formatDurationSeconds(note.durationSeconds) }}</span>
              </span>
              <ChevronRight :size="16" class="recent-arrow" />
            </button>
          </div>
        </ClayCard>
        <ClayCard v-else padding="md" class="empty-soft">
          <p class="tiny">No voice notes yet. Speak freely — it stays on this device.</p>
          <button type="button" class="text-link" style="margin-top: 6px" @click="router.push('/journal/voice')"><Plus :size="14" /> Record a voice note</button>
        </ClayCard>
      </template>
    </div>

    <MoodSheet
      v-model="moodSheetOpen"
      :date="today"
      :current-mood="todayMood.mood || ''"
      :current-note="todayMood.note || ''"
      :current-intensity="todayMood.intensity ?? null"
      @saved="onMoodSaved"
    />

    <JournalEditorSheet v-model="editorOpen" :default-date="today" @saved="onEntrySaved" />
  </div>
</template>

<script setup>
import { ref, reactive, computed, inject, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  PenLine, ChevronRight, CircleAlert, Mic, Camera, Compass, Heart, Flame, Sparkles, Star, ImageOff, Plus
} from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import MoodSheet from 'src/components/MoodSheet.vue'
import JournalEditorSheet from 'src/components/JournalEditorSheet.vue'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { JOURNAL_ENTRY_TYPE_LABELS } from 'src/services/JournalService'
import { listJournalDates, listJournalEntries, listJournalEntriesInRange, countJournalEntriesByType } from 'src/database/repositories/journalRepository'
import { getPixelDetail, getYearPreview } from 'src/services/YearInPixelsService'
import { getGratitudeDashboard } from 'src/services/GratitudeService'
import { getDailyPrompt } from 'src/services/GuidedJournalService'
import { listPhotoGallery, photoDataUrl, plainTextFromHtml } from 'src/services/PhotoJournalService'
import { listVoiceEntries, formatDurationSeconds } from 'src/services/VoiceJournalService'
import { calculateStreaks } from 'src/utils/streaks'
import { addMonths, endOfMonth, formatLongDate, monthKey, todayISO } from 'src/utils/dates'

const router = useRouter()
const journalTabs = inject('journalTabs', null)
const moodStore = useMoodStore()

const today = todayISO()
const currentYear = Number(today.slice(0, 4))

const loading = ref(true)
const loaded = ref(false)
const loadError = ref('')
const moodSheetOpen = ref(false)
const editorOpen = ref(false)

const todayMood = reactive({ mood: '', note: '', intensity: null, source: '' })
const todayEntries = ref([])
const recentEntries = ref([])
const recentPhotos = ref([])
const photoThumbs = reactive({})
const recentVoice = ref([])
const guidedPrompt = ref(null)
const gratitude = reactive({ todayEntries: [], total: 0 })
const streak = reactive({ current: 0, longest: 0, totalDays: 0 })
const monthlyActivity = ref([])
const thisMonthCount = ref(0)
const typeCounts = ref({})
const yearPreview = reactive({
  year: currentYear,
  months: [],
  stats: { recordedDays: 0, totalDays: 0 }
})

const todayLatest = computed(() => todayEntries.value[0] || null)
const maxMonthly = computed(() => Math.max(1, ...monthlyActivity.value.map(row => Number(row.count) || 0)))
const typeCountsText = computed(() => {
  const entries = Object.entries(typeCounts.value).filter(([, count]) => Number(count) > 0)
  if (!entries.length) return ''
  return `By type: ${entries.map(([type, count]) => `${typeLabel(type)} ${count}`).join(' · ')}`
})
const moodTileStyle = computed(() => {
  if (!todayMood.mood) return {}
  return { background: moodStore.meta(todayMood.mood).color }
})

function typeLabel(type) {
  return JOURNAL_ENTRY_TYPE_LABELS[type] || 'Journal'
}

function entryExcerpt(entry) {
  const text = plainTextFromHtml(entry.content || '')
  return text.length > 150 ? `${text.slice(0, 147).trimEnd()}…` : text
}

function entryDay(iso) {
  return String(Number(String(iso).slice(8, 10)) || '')
}

function entryMonth(iso) {
  return new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short' })
}

function barHeight(count) {
  if (!count) return 4
  return 8 + Math.round((Number(count) / maxMonthly.value) * 62)
}

function openWrite() {
  editorOpen.value = true
}

function openEntry(entry) {
  if (journalTabs?.selectTab) {
    journalTabs.selectTab('entries', { entry: entry.id, date: entry.entry_date })
    return
  }
  router.push({ path: '/journal/entries', query: { entry: entry.id, date: entry.entry_date } })
}

function openTab(tab) {
  if (journalTabs?.selectTab) {
    journalTabs.selectTab(tab)
    return
  }
  const paths = { entries: '/journal/entries', year: '/journal/year-in-pixels' }
  router.push(paths[tab] || '/journal')
}

async function onMoodSaved() {
  await loadAll()
}

async function onEntrySaved() {
  editorOpen.value = false
  await loadAll()
}

async function loadPhotoThumbs(photos) {
  for (const photo of photos) {
    if (photoThumbs[photo.id]) continue
    try {
      const url = await photoDataUrl(photo, { thumb: true })
      if (url) photoThumbs[photo.id] = url
    } catch {
      // The tile shows the missing-file state.
    }
  }
}

async function loadAll() {
  loading.value = true
  loadError.value = ''
  try {
    await moodStore.load()
    const startMonth = addMonths(`${monthKey(today)}-01`, -5)
    const rangeEnd = endOfMonth(today)
    const [
      detail,
      recent,
      rangeEntries,
      dates,
      gallery,
      voice,
      gratitudeData,
      prompt,
      preview,
      types
    ] = await Promise.all([
      getPixelDetail(today),
      listJournalEntries({ limit: 5, sort: 'newest' }),
      listJournalEntriesInRange(startMonth, rangeEnd),
      listJournalDates(),
      listPhotoGallery({}),
      listVoiceEntries({ sort: 'newest' }),
      getGratitudeDashboard(),
      getDailyPrompt(today),
      getYearPreview(currentYear),
      countJournalEntriesByType()
    ])

    const entriesToday = detail?.entries || []
    todayEntries.value = entriesToday
    const moodLog = detail?.moodLog || null
    let moodValue = detail?.mood || ''
    let intensity = detail?.intensity ?? null
    let note = detail?.note || ''
    let source = detail?.source || ''
    if (!moodValue && entriesToday.length && entriesToday[0].mood) {
      moodValue = entriesToday[0].mood
      intensity = entriesToday[0].mood_intensity ?? null
      source = 'journal_fallback'
    }
    Object.assign(todayMood, { mood: moodValue, intensity, note, source, moodLog })

    recentEntries.value = recent || []
    recentPhotos.value = (gallery || []).slice(0, 4)
    recentVoice.value = (voice || []).slice(0, 4)
    guidedPrompt.value = prompt || null
    gratitude.todayEntries = gratitudeData.todayEntries || []
    gratitude.total = gratitudeData.total || 0
    Object.assign(streak, calculateStreaks(dates || [], today))

    Object.assign(yearPreview, {
      year: preview.year,
      months: preview.months || [],
      stats: preview.stats || { recordedDays: 0, totalDays: 0 }
    })

    const countsByMonth = new Map()
    for (const entry of rangeEntries || []) {
      const key = String(entry.entry_date || '').slice(0, 7)
      countsByMonth.set(key, (countsByMonth.get(key) || 0) + 1)
    }
    const months = []
    for (let offset = 5; offset >= 0; offset -= 1) {
      const month = monthKey(addMonths(`${monthKey(today)}-01`, -offset))
      months.push({
        month,
        label: new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short' }),
        count: countsByMonth.get(month) || 0
      })
    }
    monthlyActivity.value = months
    thisMonthCount.value = countsByMonth.get(monthKey(today)) || 0

    const byType = {}
    if (Array.isArray(types)) {
      for (const row of types) {
        const key = row.entry_type || 'text'
        byType[key] = Number(row.total ?? row.count ?? 0)
      }
    } else if (types && typeof types === 'object') {
      Object.assign(byType, types)
    }
    typeCounts.value = byType

    loadPhotoThumbs(recentPhotos.value)
    loaded.value = true
  } catch (err) {
    console.error('[Dawn Planner] Journal overview failed to load.')
    loadError.value = err?.message || 'Your journal overview could not be loaded.'
  } finally {
    loading.value = false
  }
}

watch(
  () => journalTabs?.activeTab?.value,
  (tab, previous) => {
    if (tab === 'overview' && previous && previous !== 'overview' && loaded.value) loadAll()
  }
)

defineExpose({ openWrite })

onMounted(loadAll)
</script>

<style scoped>
.today-card {
  border-radius: 24px;
}

.today-date {
  font-size: 0.98rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--text);
  margin-top: 2px;
}

.today-grid {
  display: grid;
  grid-template-columns: 0.9fr 1.1fr;
  gap: 9px;
}

@media (max-width: 420px) {
  .today-grid {
    grid-template-columns: 1fr;
  }
}

.today-tile {
  border-radius: 19px;
  padding: 11px;
  min-height: 142px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  text-align: left;
  color: var(--text);
  font: inherit;
}

.today-mood {
  border: 0;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  cursor: pointer;
  transition: transform 0.12s ease;
}

.today-mood:active {
  transform: scale(0.985);
}

.tile-eyebrow {
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--text-soft);
  opacity: 0.85;
}

.mood-emoji {
  font-size: 2rem;
  line-height: 1.15;
  margin-top: 4px;
}

.mood-label {
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.25;
}

.today-mood .tiny {
  color: var(--text-soft);
}

.tile-link {
  margin-top: auto;
  padding-top: 7px;
  font-size: 0.7rem;
  font-weight: 800;
  color: var(--tone-ink);
  opacity: 0.8;
}

.today-entry {
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.entry-title {
  font-size: 0.87rem;
  font-weight: 800;
  line-height: 1.35;
  color: var(--text);
  margin-top: 5px;
  overflow-wrap: anywhere;
}

.entry-excerpt {
  font-size: 0.76rem;
  line-height: 1.45;
  color: var(--text-soft);
  margin-top: 3px;
  white-space: pre-wrap;
}

.entry-empty {
  font-size: 0.84rem;
  font-weight: 800;
  color: var(--text);
  margin-top: 6px;
}

.create-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}

.create-card {
  border: 0;
  background: var(--surface-strong);
  box-shadow: var(--clay-raised);
  border-radius: 19px;
  padding: 11px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  text-align: left;
  font: inherit;
  color: var(--text);
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.15s ease;
}

.create-card:active {
  transform: translateY(1px) scale(0.985);
  box-shadow: var(--clay-pressed);
}

.create-card--wide {
  grid-column: 1 / -1;
  flex-direction: row;
  align-items: center;
  gap: 10px;
}

.create-icon {
  width: 36px;
  height: 36px;
  border-radius: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-bottom: 3px;
}

.create-card--wide .create-icon {
  margin-bottom: 0;
}

.create-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.create-title {
  font-size: 0.84rem;
  font-weight: 800;
  line-height: 1.3;
}

.create-arrow {
  color: var(--text-faint);
  flex-shrink: 0;
}

.hub-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}

@media (max-width: 420px) {
  .hub-stats {
    grid-template-columns: 1fr;
  }
}

.stat-title {
  font-size: 0.84rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--text);
}

.stat-pair {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin-top: 11px;
}

.stat-big {
  font-size: 1.45rem;
  font-weight: 800;
  line-height: 1.1;
  color: var(--text);
}

.stat-label {
  font-size: 0.66rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 2px;
}

.prompt-text {
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.4;
  color: var(--tone-ink);
  margin-top: 2px;
}

.yp-preview {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.yp-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.yp-month {
  width: 26px;
  flex-shrink: 0;
  font-size: 0.6rem;
  font-weight: 800;
  color: var(--text-faint);
}

.yp-days {
  display: flex;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.yp-cell {
  flex: 1;
  aspect-ratio: 1;
  max-width: 9px;
  border-radius: 2.5px;
  background: var(--surface-muted);
  box-shadow: inset 0 0 0 1px rgba(70, 50, 40, 0.05);
}

.yp-cell.is-today {
  box-shadow: 0 0 0 1.5px var(--clay-strong);
}

.yp-cell.has-entry {
  background: var(--surface-strong);
  box-shadow: inset 0 0 0 1px var(--clay);
}

.month-chart {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 6px;
  align-items: end;
  padding-top: 4px;
}

.month-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.month-count {
  font-size: 0.67rem;
  font-weight: 800;
  color: var(--text-soft);
}

.month-bar-track {
  width: 100%;
  max-width: 34px;
  height: 72px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.month-bar {
  width: 100%;
  border-radius: 9px 9px 5px 5px;
  background: linear-gradient(180deg, #D9CFF6, #C8B8F0);
  box-shadow: 0 2px 4px rgba(169, 120, 98, 0.14);
  transition: height 0.25s ease;
}

.month-label {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--text-soft);
}

.recent-row,
.voice-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  border: 0;
  border-radius: 15px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  padding: 9px;
  color: var(--text);
  font: inherit;
  cursor: pointer;
  transition: transform 0.12s ease;
}

.recent-row:active,
.voice-row:active {
  transform: scale(0.99);
}

.recent-date {
  width: 40px;
  flex-shrink: 0;
  border-radius: 12px;
  background: var(--surface-strong);
  box-shadow: 0 2px 5px rgba(169, 120, 98, 0.12);
  padding: 5px 2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.1;
}

.recent-day {
  font-size: 0.95rem;
  font-weight: 800;
  color: var(--text);
}

.recent-month {
  font-size: 0.58rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-soft);
}

.recent-title {
  display: block;
  font-size: 0.83rem;
  font-weight: 800;
  line-height: 1.35;
  color: var(--text);
  overflow-wrap: anywhere;
}

.recent-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 4px;
}

.recent-excerpt {
  display: block;
  font-size: 0.73rem;
  line-height: 1.45;
  color: var(--text-soft);
  margin-top: 4px;
}

.recent-arrow {
  color: var(--text-faint);
  flex-shrink: 0;
}

.fav-star {
  color: #D99A2B;
  display: inline-flex;
}

.mini-photo-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 7px;
}

.mini-photo {
  position: relative;
  aspect-ratio: 1;
  border: 0;
  border-radius: 14px;
  overflow: hidden;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  padding: 0;
  cursor: pointer;
}

.mini-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.mini-photo-missing {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  color: var(--text-faint);
  font-size: 0.54rem;
  font-weight: 800;
  text-align: center;
  padding: 4px;
}

.mini-photo-caption {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 10px 5px 4px;
  font-size: 0.56rem;
  font-weight: 800;
  color: #fff;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background: linear-gradient(180deg, transparent, rgba(40, 25, 20, 0.55));
}

.voice-icon {
  width: 36px;
  height: 36px;
  border-radius: 13px;
  background: var(--rose);
  color: var(--tone-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.list-sub {
  display: block;
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 2px;
}

.empty-soft {
  background: var(--surface-muted);
}

.clamp-1 {
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}
</style>
