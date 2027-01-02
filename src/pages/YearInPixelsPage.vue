<template>
  <component :is="embedded ? 'div' : 'q-page'" :class="embedded ? '' : 'page page--with-fab'">
    <template v-if="!embedded">
      <PageHeader title="Year in Pixels" subtitle="A year of feelings, one square at a time.">
        <template #actions>
          <button type="button" class="icon-btn" aria-label="Customize mood colors and labels" @click="openCustomize">
            <Palette :size="20" />
          </button>
        </template>
      </PageHeader>

      <JournalNav />
    </template>

    <div class="stack">
      <!-- Year controls -->
      <ClayCard padding="md">
        <div class="year-nav">
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous year" @click="changeYear(-1)">
            <ChevronLeft :size="18" />
          </button>
          <div class="grow center">
            <p class="eyebrow">Year overview</p>
            <h2 class="year-title">{{ year }}</h2>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Next year" @click="changeYear(1)">
            <ChevronRight :size="18" />
          </button>
        </div>
        <div class="row-between" style="margin-top: 8px">
          <button type="button" class="btn btn-soft btn-sm" @click="goCurrentYear">
            <CalendarDays :size="15" /> This year
          </button>
          <button type="button" class="btn btn-soft btn-sm" @click="openCustomize">
            <Palette :size="15" /> Mood colors
          </button>
        </div>
        <div class="chip-row" style="margin-top: 12px" role="group" aria-label="Filter by month">
          <button type="button" class="chip" :class="{ 'chip--active': monthFilter === null }" :aria-pressed="monthFilter === null" @click="monthFilter = null">
            All months
          </button>
          <button
            v-for="month in data?.months || []"
            :key="month.index"
            type="button"
            class="chip"
            :class="{ 'chip--active': monthFilter === month.index }"
            :aria-pressed="monthFilter === month.index"
            @click="monthFilter = month.index"
          >
            {{ month.short }}
          </button>
        </div>
      </ClayCard>

      <div v-if="loading && !data" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Gathering your year…</p>
      </div>

      <ClayCard v-else-if="error" padding="lg">
        <EmptyState :icon="CircleAlert" title="Year in Pixels could not load" :text="error" action-label="Try again" :show-plus="false" @action="loadYear" />
      </ClayCard>

      <template v-else-if="data">
        <!-- Grid -->
        <div class="months-grid" :class="{ 'months-grid--single': monthFilter !== null }">
          <ClayCard v-for="month in visibleMonths" :key="month.key" padding="sm" class="month-card">
            <div class="month-head">
              <h3 class="month-name">{{ month.label }}</h3>
              <span class="tiny">{{ month.days.filter(day => day.mood).length }} logged</span>
            </div>
            <div class="pixel-weekdays" aria-hidden="true">
              <span v-for="label in weekdayLabels" :key="label">{{ label.slice(0, 1) }}</span>
            </div>
            <div class="pixel-grid" role="grid" :aria-label="`${month.label} ${year} mood pixels`">
              <span v-for="blank in leadingBlanks(month)" :key="`blank-${month.key}-${blank}`" class="pixel-blank" aria-hidden="true"></span>
              <button
                v-for="day in month.days"
                :key="day.iso"
                type="button"
                class="pixel"
                :class="{ 'is-today': day.isToday, 'is-future': day.isFuture, 'has-entry': day.hasEntries, 'is-empty': !day.mood, 'is-fallback': day.source === 'journal_fallback' }"
                :style="day.mood ? { background: pixelColor(day) } : {}"
                :aria-label="pixelLabel(day)"
                :title="pixelLabel(day)"
                role="gridcell"
                @click="openDay(day)"
              >
                <span>{{ day.day }}</span>
              </button>
            </div>
          </ClayCard>
        </div>

        <p class="tiny rule-note">
          A pixel uses the daily mood saved in your mood check-in. If there is no daily mood, the newest journal entry mood for that day is shown with a dotted outline. Tap a day to change its representative mood. Saving a journal entry with a mood updates that day's daily mood.
        </p>

        <!-- Mood legend -->
        <ClayCard padding="md">
          <div class="section-head" style="margin: 0 0 8px">
            <h2 class="section-title">Mood palette</h2>
            <button type="button" class="text-link" @click="openCustomize">Edit</button>
          </div>
          <div class="legend-grid">
            <span v-if="!moodStore.moodOptions.length" class="tiny">No moods available.</span>
            <span v-for="mood in moodStore.moodOptions" :key="mood.value" class="legend-item">
              <i :style="{ background: mood.color }"></i>{{ mood.emoji }} {{ mood.label }}
            </span>
            <span class="legend-item"><i class="empty-swatch"></i>No mood</span>
          </div>
        </ClayCard>

        <!-- Stats -->
        <div class="year-stats-grid">
          <StatTile label="Days recorded" :value="data.stats.recordedDays" :icon="CalendarCheck" icon-bg="var(--mint)" />
          <StatTile label="Days without mood" :value="data.stats.noMoodDays" :icon="CalendarX" icon-bg="var(--rose)" />
          <StatTile
            label="Most frequent mood"
            :value="data.stats.mostFrequent ? `${data.stats.mostFrequent.meta?.emoji || ''} ${data.stats.mostFrequent.meta?.label || data.stats.mostFrequent.mood}` : '—'"
            :icon="Smile"
            icon-bg="var(--butter)"
          />
          <StatTile label="Days in year" :value="data.stats.totalDays" :icon="CalendarRange" icon-bg="var(--lavender)" />
        </div>

        <!-- Sentiment trends -->
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Mood groups</h2>
          <div class="sentiment-row">
            <div v-for="item in sentimentSummary" :key="item.key" class="sentiment-card" :style="{ background: item.bg }">
              <p class="sentiment-value">{{ item.count }}</p>
              <p class="sentiment-label">{{ item.label }}</p>
              <p class="tiny">{{ item.percent }}% of logged days</p>
            </div>
          </div>
          <p class="tiny" style="margin-top: 8px">
            Group labels are configurable in Mood colors. Logged days: {{ data.stats.recordedDays }} of {{ data.stats.totalDays }}.
          </p>
        </ClayCard>

        <!-- Distribution -->
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Mood distribution</h2>
          <div v-if="data.stats.distribution.length" class="dist-list">
            <div v-for="item in data.stats.distribution" :key="item.mood" class="dist-row">
              <span class="dist-emoji" :style="{ background: item.meta?.color || '#E3DEE2' }">{{ item.meta?.emoji || '🙂' }}</span>
              <div class="grow">
                <div class="row-between">
                  <span class="dist-label">{{ item.meta?.label || item.mood }}</span>
                  <span class="tiny">{{ item.count }} {{ item.count === 1 ? 'day' : 'days' }} · {{ item.percent }}%</span>
                </div>
                <div class="dist-bar"><i :style="{ width: `${Math.max(3, item.percent)}%`, background: item.meta?.color || '#DCD2FF' }"></i></div>
              </div>
            </div>
          </div>
          <p v-else class="tiny">No mood check-ins recorded for {{ year }} yet. Log a mood to start your pixel year.</p>
        </ClayCard>

        <!-- Monthly summaries -->
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Monthly mood summaries</h2>
          <div class="monthly-list">
            <button
              v-for="month in data.stats.monthly"
              :key="month.key"
              type="button"
              class="monthly-row"
              :class="{ 'is-active': monthFilter === (data.months.find(m => m.key === month.key)?.index) }"
              @click="toggleMonthFromSummary(month.key)"
            >
              <span class="monthly-name">{{ month.short }}</span>
              <span class="tiny monthly-count">{{ month.recorded }}/{{ month.total }} days</span>
              <span class="monthly-bars" aria-hidden="true">
                <i v-if="month.counts.positive" :style="{ width: `${Math.max(4, (month.counts.positive / month.total) * 100)}%`, background: '#A8DFB0' }"></i>
                <i v-if="month.counts.neutral" :style="{ width: `${Math.max(4, (month.counts.neutral / month.total) * 100)}%`, background: '#E8D7A6' }"></i>
                <i v-if="month.counts.negative" :style="{ width: `${Math.max(4, (month.counts.negative / month.total) * 100)}%`, background: '#F0B7C6' }"></i>
              </span>
            </button>
          </div>
        </ClayCard>
      </template>
    </div>

    <!-- Pixel detail sheet -->
    <ClaySheet v-model="detailOpen" :title="detail ? formatLongDate(detail.date) : 'Day detail'" :subtitle="detailSubtitle">
      <div v-if="detailLoading" class="page-loading" style="padding: 14px 0">
        <div class="boot-spinner"></div>
      </div>
      <div v-else-if="detail" class="stack-sm">
        <div v-if="detail.mood" class="mood-log-row">
          <span class="mood-log-emoji" :style="{ background: detail.meta?.color || '#E3DEE2' }">
            {{ detail.meta?.emoji || '🙂' }}
          </span>
          <div class="grow">
            <p class="list-title">{{ detail.meta?.label || detail.mood }}</p>
            <p class="list-sub">
              Daily mood<template v-if="detail.intensity"> · Intensity {{ detail.intensity }}/5</template>
              <template v-if="detail.source === 'journal_fallback'"> · From journal entry</template>
            </p>
            <p v-if="detail.note" class="list-sub">{{ detail.note }}</p>
          </div>
        </div>
        <div v-else class="day-empty">
          <p class="day-empty-title">No mood for this day</p>
          <p class="tiny">You can still read the entries or set a mood now.</p>
        </div>

        <p class="day-section-label">
          {{ detail.entries.length ? `${detail.entries.length} ${detail.entries.length === 1 ? 'journal entry' : 'journal entries'}` : 'Journal entries' }}
        </p>

        <div v-if="detail.entries.length" class="stack-sm">
          <ClayCard v-for="entry in detail.entries" :key="entry.id" padding="sm" class="detail-entry">
            <div class="row-between" style="align-items: flex-start; gap: 8px">
              <div class="grow">
                <p class="list-title">{{ entry.title }}</p>
                <p class="list-sub">
                  {{ entry.category }}<template v-if="entry.mood && moodStore.meta(entry.mood)"> · {{ moodStore.meta(entry.mood).emoji }} {{ moodStore.meta(entry.mood).label }}</template>
                  <template v-if="entry.mood_intensity"> · intensity {{ entry.mood_intensity }}/5</template>
                </p>
              </div>
              <button type="button" class="btn btn-soft btn-sm" @click="openEntry(entry.id, detail.date)">Open</button>
            </div>
            <p v-if="excerpt(entry)" class="entry-excerpt">{{ excerpt(entry) }}</p>
            <div v-if="entry.attachments?.length" class="detail-media">
              <template v-for="attachment in entry.attachments" :key="attachment.id">
                <img v-if="attachment.attachment_type === 'photo' && attachment._previewUrl" :src="attachment._previewUrl" :alt="`Photo from ${entry.title}`" class="detail-photo" />
                <audio v-else-if="attachment.attachment_type === 'audio' && attachment._previewUrl" :src="attachment._previewUrl" controls preload="metadata" class="detail-audio"></audio>
                <span v-else-if="attachment.attachment_type === 'photo'" class="tiny">Photo file missing</span>
                <span v-else class="tiny">Voice recording unavailable</span>
              </template>
            </div>
          </ClayCard>
        </div>
        <p v-else class="tiny">No journal entries on this day yet.</p>
      </div>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="openMoodSheetForDetail">{{ detail?.mood ? 'Change mood' : 'Set mood' }}</button>
        <button type="button" class="btn btn-primary" @click="createEntryForDetail">
          <NotebookPen :size="16" /> Write for this day
        </button>
      </template>
    </ClaySheet>

    <!-- Mood sheet -->
    <MoodSheet
      v-model="moodSheetOpen"
      :date="moodSheetDate"
      :current-mood="moodSheetCurrent?.mood || ''"
      :current-note="moodSheetCurrent?.note || ''"
      :current-intensity="moodSheetCurrent?.intensity ?? null"
      @saved="onMoodSaved"
    />

    <!-- Customize mood colors -->
    <ClaySheet v-model="customizeOpen" title="Mood colors & labels" subtitle="Make the palette yours. Changes apply across Dawn Planner.">
      <div class="stack-sm">
        <div v-for="row in draftMoods" :key="row.id || row.value" class="mood-edit-row">
          <div class="mood-edit-main">
            <input v-model="row.color" class="color-input" type="color" :aria-label="`Color for ${row.label}`" />
            <input v-model.trim="row.emoji" class="emoji-input" type="text" maxlength="4" :aria-label="`Emoji for ${row.label}`" />
            <input v-model.trim="row.label" class="field-input" type="text" maxlength="32" :aria-label="`Label for ${row.label}`" />
          </div>
          <div class="mood-edit-sub">
            <select v-model="row.sentiment" class="field-select" :aria-label="`Mood group for ${row.label}`">
              <option v-for="option in MOOD_SENTIMENTS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <input v-model.number="row.score" class="field-input score-input" type="number" step="0.5" min="-3" max="3" :aria-label="`Mood score for ${row.label}`" />
            <button type="button" class="btn btn-soft btn-sm" :disabled="savingMoodId === row.id" @click="saveMoodRow(row)">
              {{ savingMoodId === row.id ? 'Saving…' : 'Save' }}
            </button>
            <button v-if="row.is_custom" type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete ${row.label}`" @click="askDeleteCustomMood(row)">
              <Trash2 :size="15" />
            </button>
          </div>
        </div>

        <div class="divider"></div>

        <div class="add-mood-box">
          <p class="field-label" style="margin-bottom: 7px">Add a custom mood</p>
          <div class="mood-edit-main">
            <input v-model="newMood.color" class="color-input" type="color" aria-label="New mood color" />
            <input v-model.trim="newMood.emoji" class="emoji-input" type="text" maxlength="4" aria-label="New mood emoji" placeholder="🙂" />
            <input v-model.trim="newMood.label" class="field-input" type="text" maxlength="32" aria-label="New mood label" placeholder="e.g. Hopeful" />
          </div>
          <div class="mood-edit-sub" style="margin-top: 7px">
            <select v-model="newMood.sentiment" class="field-select" aria-label="New mood group">
              <option v-for="option in MOOD_SENTIMENTS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <input v-model.number="newMood.score" class="field-input score-input" type="number" step="0.5" min="-3" max="3" aria-label="New mood score" />
            <button type="button" class="btn btn-primary btn-sm" :disabled="addingMood" @click="addMood">
              <Plus :size="15" /> Add
            </button>
          </div>
          <p class="tiny" style="margin-top: 6px">Score is used for mood averages (-3 to 3). Group is used for positive, neutral and negative trends.</p>
        </div>

        <button type="button" class="btn btn-ghost btn-block" @click="askRestoreDefaults">
          <RotateCcw :size="16" /> Restore default colors & labels
        </button>
      </div>
    </ClaySheet>

    <!-- Confirm sheet -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="16" class="spin" />
          {{ confirmState.confirmLabel }}
        </button>
      </template>
    </ClaySheet>
  </component>
</template>

<script setup>
import { ref, reactive, computed, inject, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Palette, ChevronLeft, ChevronRight, CalendarDays, CalendarCheck, CalendarX, CalendarRange, Smile,
  CircleAlert, NotebookPen, Trash2, Plus, RotateCcw, LoaderCircle
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import MoodSheet from 'src/components/MoodSheet.vue'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { useMoodStore, MOOD_SENTIMENTS, addCustomMood, saveMoodSetting, deleteCustomMood, restoreDefaultMoods } from 'src/services/MoodSettingsService'
import { getYearInPixels, getPixelDetail } from 'src/services/YearInPixelsService'
import { journalFileDataUrl } from 'src/services/JournalStorage'
import { WEEKDAYS_SHORT } from 'src/utils/constants'
import { formatLongDate, todayISO } from 'src/utils/dates'
import { richExcerpt } from 'src/utils/html'

defineProps({
  embedded: { type: Boolean, default: false }
})

const router = useRouter()
const journalTabs = inject('journalTabs', null)
const settings = useSettingsStore()
const ui = useUiStore()
const moodStore = useMoodStore()

const year = ref(new Date().getFullYear())
const monthFilter = ref(null)
const loading = ref(false)
const error = ref('')
const data = ref(null)

const detailOpen = ref(false)
const detailLoading = ref(false)
const detail = ref(null)

const moodSheetOpen = ref(false)
const moodSheetDate = ref(todayISO())

const customizeOpen = ref(false)
const draftMoods = ref([])
const savingMoodId = ref(null)
const addingMood = ref(false)
const newMood = reactive({ label: '', emoji: '🙂', color: '#DCD2FF', sentiment: 'positive', score: 1 })

const confirmState = reactive({ open: false, title: '', text: '', confirmLabel: 'Confirm', action: null })
const confirmBusy = ref(false)

const weekdayLabels = computed(() =>
  Array.from({ length: 7 }, (_, index) => WEEKDAYS_SHORT[(Number(settings.weekStart) + index) % 7])
)

const visibleMonths = computed(() => {
  if (!data.value) return []
  if (monthFilter.value === null) return data.value.months
  return data.value.months.filter(month => month.index === monthFilter.value)
})

const sentimentSummary = computed(() => {
  const counts = data.value?.stats.sentiments || { positive: 0, neutral: 0, negative: 0 }
  const total = counts.positive + counts.neutral + counts.negative
  return [
    { key: 'positive', label: 'Positive', count: counts.positive, bg: '#DDF3E3', percent: total ? Math.round((counts.positive / total) * 100) : 0 },
    { key: 'neutral', label: 'Neutral', count: counts.neutral, bg: '#FFF1C9', percent: total ? Math.round((counts.neutral / total) * 100) : 0 },
    { key: 'negative', label: 'Negative', count: counts.negative, bg: '#FBE0E6', percent: total ? Math.round((counts.negative / total) * 100) : 0 }
  ]
})

const detailSubtitle = computed(() => {
  if (!detail.value) return ''
  if (!detail.value.mood) return 'No mood recorded · tap Set mood'
  const pieces = [detail.value.meta?.label || detail.value.mood]
  if (detail.value.intensity) pieces.push(`intensity ${detail.value.intensity}/5`)
  if (detail.value.source === 'journal_fallback') pieces.push('from journal entry')
  return pieces.join(' · ')
})

const moodSheetCurrent = computed(() => {
  if (detail.value && detail.value.date === moodSheetDate.value) {
    return detail.value.moodLog || (detail.value.mood ? { mood: detail.value.mood, note: detail.value.note, intensity: detail.value.intensity } : null)
  }
  return data.value?.daily.get(moodSheetDate.value) || null
})

function pixelColor(day) {
  return day.meta?.color || (day.mood ? '#E3DEE2' : '')
}

function pixelLabel(day) {
  const dateLabel = formatLongDate(day.iso, false)
  if (!day.mood) return `${dateLabel}: no mood logged${day.hasEntries ? ', has journal entries' : ''}`
  const meta = day.meta
  const moodLabel = meta ? `${meta.emoji} ${meta.label}` : day.mood
  return `${dateLabel}: ${moodLabel}${day.intensity ? `, intensity ${day.intensity} of 5` : ''}${day.source === 'journal_fallback' ? ', from journal entry' : ''}`
}

function leadingBlanks(month) {
  const [y, m] = month.key.split('-').map(Number)
  const firstWeekday = new Date(y, m - 1, 1, 12).getDay()
  return Array.from({ length: (firstWeekday - Number(settings.weekStart) + 7) % 7 }, (_, index) => index)
}

function excerpt(entry) {
  return richExcerpt(entry.content || '', 140)
}

async function loadYear() {
  loading.value = true
  error.value = ''
  try {
    await moodStore.load()
    data.value = await getYearInPixels(year.value)
  } catch (err) {
    error.value = err?.message || 'Your year could not be loaded.'
  } finally {
    loading.value = false
  }
}

function changeYear(amount) {
  year.value += amount
  monthFilter.value = null
  loadYear()
}

function goCurrentYear() {
  const current = new Date().getFullYear()
  year.value = current
  monthFilter.value = null
  loadYear()
}

function toggleMonthFromSummary(monthKeyValue) {
  const index = data.value?.months.find(m => m.key === monthKeyValue)?.index ?? null
  if (index === null) return
  monthFilter.value = monthFilter.value === index ? null : index
}

async function loadDetail(date) {
  detailLoading.value = true
  try {
    const result = await getPixelDetail(date)
    for (const entry of result.entries) {
      for (const attachment of entry.attachments || []) {
        try {
          if (attachment.attachment_type === 'photo') {
            attachment._previewUrl = await journalFileDataUrl(attachment.thumb_path || attachment.file_path, attachment.mime_type || 'image/jpeg')
          } else if (attachment.attachment_type === 'audio') {
            attachment._previewUrl = await journalFileDataUrl(attachment.file_path, attachment.mime_type || 'audio/webm')
          }
        } catch {
          attachment._previewUrl = ''
        }
      }
    }
    detail.value = result
  } catch (err) {
    ui.notify(err?.message || 'That day could not be loaded.', 'error')
    detail.value = null
  } finally {
    detailLoading.value = false
  }
}

async function openDay(day) {
  detailOpen.value = true
  detail.value = null
  await loadDetail(day.iso)
}

function openMoodSheetForDetail() {
  if (!detail.value) return
  moodSheetDate.value = detail.value.date
  moodSheetOpen.value = true
}

async function onMoodSaved() {
  await moodStore.load()
  await loadYear()
  if (detail.value) await loadDetail(detail.value.date)
}

function openEntry(entryId, date) {
  detailOpen.value = false
  if (journalTabs?.selectTab) {
    journalTabs.selectTab('entries', { entry: entryId, date })
    return
  }
  router.push({ path: '/journal/entries', query: { entry: entryId, date } })
}

function createEntryForDetail() {
  if (!detail.value) return
  const date = detail.value.date
  detailOpen.value = false
  if (journalTabs?.selectTab) {
    journalTabs.selectTab('entries', { date, new: '1' })
    return
  }
  router.push({ path: '/journal/entries', query: { date, new: '1' } })
}

function syncDraftFromStore() {
  draftMoods.value = moodStore.moodOptions.map(mood => ({
    id: mood.id,
    value: mood.value,
    label: mood.label,
    emoji: mood.emoji,
    color: mood.color,
    sentiment: mood.sentiment,
    score: mood.score,
    is_custom: mood.is_custom
  }))
}

defineExpose({ openCustomize })

async function openCustomize() {
  await moodStore.load()
  syncDraftFromStore()
  customizeOpen.value = true
}

async function saveMoodRow(row) {
  if (savingMoodId.value || !row.id) return
  savingMoodId.value = row.id
  try {
    await saveMoodSetting(row.id, {
      label: row.label,
      emoji: row.emoji,
      color: row.color,
      sentiment: row.sentiment,
      score: row.score
    })
    await moodStore.refresh()
    syncDraftFromStore()
    await loadYear()
    ui.notify(`${row.label} updated`)
  } catch (err) {
    ui.notify(err?.message || 'That mood could not be saved.', 'error')
  } finally {
    savingMoodId.value = null
  }
}

async function addMood() {
  if (addingMood.value) return
  addingMood.value = true
  try {
    await addCustomMood({
      label: newMood.label,
      emoji: newMood.emoji,
      color: newMood.color,
      sentiment: newMood.sentiment,
      score: newMood.score
    })
    await moodStore.refresh()
    syncDraftFromStore()
    Object.assign(newMood, { label: '', emoji: '🙂', color: '#DCD2FF', sentiment: 'positive', score: 1 })
    ui.notify('Custom mood added')
  } catch (err) {
    ui.notify(err?.message || 'That mood could not be added.', 'error', 3400)
  } finally {
    addingMood.value = false
  }
}

function openConfirm(title, text, confirmLabel, action) {
  Object.assign(confirmState, { open: true, title, text, confirmLabel, action })
}

function askDeleteCustomMood(row) {
  openConfirm(
    `Delete “${row.label}”?`,
    'The mood is removed from pickers and the palette. Existing mood records keep their saved value and appear as an unknown grey mood if needed.',
    'Delete mood',
    async () => {
      await deleteCustomMood(row.id)
      await moodStore.refresh()
      syncDraftFromStore()
      await loadYear()
      ui.notify('Custom mood deleted', 'info')
    }
  )
}

function askRestoreDefaults() {
  openConfirm(
    'Restore default mood palette?',
    'Default colors, labels, scores, and groups return to their original values. Custom moods are removed. Mood check-ins stay saved.',
    'Restore defaults',
    async () => {
      await restoreDefaultMoods()
      await moodStore.refresh()
      syncDraftFromStore()
      await loadYear()
      ui.notify('Default mood palette restored')
    }
  )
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

onMounted(loadYear)
watch(() => ui.tick, () => {
  if (!detailOpen.value) loadYear()
})
</script>

<style scoped>
.year-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.year-title {
  font-size: 1.5rem;
  font-weight: 800;
  line-height: 1.1;
  color: var(--text);
}

.center {
  text-align: center;
}

.months-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
}

@media (min-width: 640px) {
  .months-grid {
    grid-template-columns: 1fr 1fr;
  }
  .months-grid--single {
    grid-template-columns: 1fr;
  }
}

.month-card {
  border-radius: 20px;
}

.month-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.month-name {
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--text);
}

.pixel-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-bottom: 4px;
}

.pixel-weekdays span {
  text-align: center;
  font-size: 0.58rem;
  font-weight: 800;
  color: var(--text-faint);
  text-transform: uppercase;
}

.pixel-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}

.pixel-blank {
  aspect-ratio: 1;
}

.pixel {
  position: relative;
  aspect-ratio: 1;
  border: 0;
  border-radius: 9px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--tone-ink);
  font: inherit;
  font-size: 0.62rem;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: transform 0.12s ease, box-shadow 0.15s ease;
}

.pixel:active {
  transform: scale(0.9);
}

.pixel.is-empty {
  color: var(--text-faint);
}

.pixel.is-future {
  opacity: 0.45;
}

.pixel.is-today {
  outline: 2.5px solid var(--clay-strong);
  outline-offset: 1px;
  z-index: 1;
}

.pixel.is-fallback {
  border: 1.5px dashed var(--text-soft);
}

.pixel.has-entry::after {
  content: '';
  position: absolute;
  bottom: 2px;
  right: 2px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--tone-ink);
  opacity: 0.55;
}

.rule-note {
  line-height: 1.5;
  padding: 0 3px;
}

.legend-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 11px;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
}

.legend-item i {
  width: 13px;
  height: 13px;
  border-radius: 4px;
  display: inline-block;
  box-shadow: var(--clay-inset);
}

.legend-item i.empty-swatch {
  background: var(--surface-muted);
}

.year-stats-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.sentiment-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.sentiment-card {
  border-radius: 16px;
  padding: 10px 8px;
  text-align: center;
  color: var(--tone-ink);
}

.sentiment-value {
  font-size: 1.3rem;
  font-weight: 800;
  line-height: 1.1;
}

.sentiment-label {
  font-size: 0.72rem;
  font-weight: 800;
  margin-top: 2px;
}

.dist-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.dist-row {
  display: flex;
  align-items: center;
  gap: 9px;
}

.dist-emoji {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.1rem;
  flex-shrink: 0;
}

.dist-label {
  font-size: 0.8rem;
  font-weight: 800;
  color: var(--text);
}

.dist-bar {
  height: 7px;
  border-radius: 5px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  margin-top: 4px;
  overflow: hidden;
}

.dist-bar i {
  display: block;
  height: 100%;
  border-radius: 5px;
}

.monthly-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.monthly-row {
  display: flex;
  align-items: center;
  gap: 9px;
  border: 0;
  border-radius: 13px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  padding: 7px 10px;
  font: inherit;
  color: var(--text);
  cursor: pointer;
  text-align: left;
}

.monthly-row.is-active {
  background: var(--lavender);
  box-shadow: 0 0 0 2px var(--clay);
}

.monthly-name {
  width: 34px;
  font-size: 0.76rem;
  font-weight: 800;
  flex-shrink: 0;
}

.monthly-count {
  width: 66px;
  flex-shrink: 0;
}

.monthly-bars {
  display: flex;
  gap: 2px;
  flex: 1;
  min-width: 0;
  height: 7px;
}

.monthly-bars i {
  display: block;
  height: 100%;
  border-radius: 4px;
}

.mood-log-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 11px;
  border-radius: 17px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.mood-log-emoji {
  width: 42px;
  height: 42px;
  border-radius: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.35rem;
  flex-shrink: 0;
}

.day-empty {
  text-align: center;
  padding: 12px 8px;
}

.day-empty-title {
  font-size: 0.9rem;
  font-weight: 800;
  color: var(--text);
  margin-bottom: 3px;
}

.day-section-label {
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-soft);
  margin: 4px 2px 0;
}

.detail-entry {
  border-radius: 18px;
}

.entry-excerpt {
  font-size: 0.8rem;
  line-height: 1.5;
  color: var(--text-soft);
  margin-top: 7px;
}

.detail-media {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 8px;
}

.detail-photo {
  width: 82px;
  height: 82px;
  object-fit: cover;
  border-radius: 12px;
  box-shadow: var(--clay-inset);
}

.detail-audio {
  width: 100%;
  max-width: 100%;
  height: 36px;
}

.mood-edit-row {
  padding: 10px;
  border-radius: 16px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.mood-edit-main {
  display: flex;
  align-items: center;
  gap: 7px;
}

.mood-edit-sub {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 7px;
}

.mood-edit-sub .field-select {
  flex: 1;
  min-height: 40px;
}

.color-input {
  width: 42px;
  height: 40px;
  border: 0;
  border-radius: 12px;
  padding: 2px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  cursor: pointer;
  flex-shrink: 0;
}

.emoji-input {
  width: 46px;
  min-height: 40px;
  text-align: center;
  border: 0;
  border-radius: 12px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  color: var(--text);
  font: inherit;
  font-size: 1.1rem;
  outline: none;
  flex-shrink: 0;
}

.mood-edit-main .field-input {
  min-height: 40px;
}

.score-input {
  width: 64px;
  min-height: 40px;
  flex-shrink: 0;
}

.add-mood-box {
  padding: 10px;
  border-radius: 16px;
  background: var(--surface-strong);
  box-shadow: var(--clay-raised);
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
