<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Voice Journal" subtitle="Speak naturally. Your recordings stay on this device.">
      <template #actions>
        <button v-if="preview" type="button" class="icon-btn" aria-label="Discard recording preview" @click="discardPreview">
          <X :size="20" />
        </button>
      </template>
    </PageHeader>

    <JournalNav />

    <div class="stack">
      <!-- Recorder -->
      <ClayCard tone="lavender" padding="md" class="recorder-card">
        <div class="row-start" style="gap: 10px">
          <span class="rec-bubble" :class="{ 'is-live': recorderState === 'recording' || recorderState === 'paused' }">
            <Mic :size="21" />
          </span>
          <div class="grow">
            <p class="eyebrow">Record a voice note</p>
            <p class="rec-title">{{ recorderStatusLabel }}</p>
            <p class="tiny" style="color: var(--tone-ink-soft)">
              <template v-if="recorderState === 'recording'">Recording · tap Pause to hold your place</template>
              <template v-else-if="recorderState === 'paused'">Paused · resume or stop when ready</template>
              <template v-else-if="recorderState === 'stopped' && preview">Ready to save · play it back first if you like</template>
              <template v-else>Microphone access is asked only when you tap Start.</template>
            </p>
          </div>
          <span class="rec-timer" :class="{ 'is-live': recorderState === 'recording' }">{{ formatDurationSeconds(elapsedMs / 1000) }}</span>
        </div>

        <div class="waveform" :class="{ 'is-recording': recorderState === 'recording', 'is-paused': recorderState === 'paused' }" aria-hidden="true">
          <i v-for="bar in 28" :key="bar" :style="{ animationDelay: `${(bar % 7) * 0.09}s`, height: `${waveHeight(bar)}%` }"></i>
        </div>

        <p v-if="recordingError" class="form-error" role="alert" style="margin-top: 10px">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ recordingError }}</span>
        </p>

        <div v-if="recorderState === 'idle' || recorderState === 'stopped' && !preview" class="rec-controls">
          <button type="button" class="btn btn-primary btn-block" :disabled="starting" @click="startRecording">
            <LoaderCircle v-if="starting" :size="17" class="spin" />
            <Mic v-else :size="17" />
            {{ starting ? 'Opening microphone…' : 'Start recording' }}
          </button>
        </div>

        <div v-else-if="recorderState === 'recording' || recorderState === 'paused'" class="rec-controls">
          <button v-if="recorderState === 'recording'" type="button" class="btn btn-soft" @click="pauseRecording">
            <Pause :size="16" /> Pause
          </button>
          <button v-else type="button" class="btn btn-soft" @click="resumeRecording">
            <Play :size="16" /> Resume
          </button>
          <button type="button" class="btn btn-danger" @click="stopRecording">
            <Square :size="15" /> Stop
          </button>
        </div>

        <div v-if="preview" class="preview-box">
          <div class="row-between" style="margin-bottom: 7px">
            <span class="badge badge--lavender">Recording preview</span>
            <span class="tiny">{{ formatDurationSeconds(preview.durationSeconds) }} · {{ formatBytes(preview.bytes) }}</span>
          </div>
          <audio :src="preview.dataUrl" controls preload="metadata" class="preview-audio"></audio>
          <div class="rec-controls" style="margin-top: 9px">
            <button type="button" class="btn btn-ghost btn-sm" @click="discardPreview">
              <Trash2 :size="15" /> Delete recording
            </button>
          </div>
        </div>
      </ClayCard>

      <!-- Save form -->
      <ClayCard v-if="preview" padding="md">
        <h2 class="section-title" style="margin-bottom: 9px">Save this voice entry</h2>
        <p v-if="saveError" class="form-error" role="alert">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ saveError }}</span>
        </p>
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="newForm.title" class="field-input" type="text" maxlength="160" placeholder="Give this recording a name (optional)" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Recording date</span>
            <input v-model="newForm.entry_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Mood (optional)</span>
            <select v-model="newForm.mood" class="field-select">
              <option value="">No mood</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Tags</span>
          <input v-model.trim="newForm.tags" class="field-input" type="text" maxlength="120" placeholder="reflection, memory (separate with commas)" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Written description (optional)</span>
          <textarea v-model.trim="newForm.description" class="field-textarea" style="min-height: 84px" maxlength="2000" placeholder="Add a few words about this recording…"></textarea>
        </label>
        <div class="switch-row" style="margin-bottom: 10px">
          <div class="switch-copy">
            <span class="switch-title">Favorite recording</span>
            <span class="tiny">Keep this voice entry close.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="newForm.is_favorite" aria-label="Favorite recording" @click="newForm.is_favorite = !newForm.is_favorite"></button>
        </div>
        <div class="rec-controls">
          <button type="button" class="btn btn-ghost" @click="discardPreview">Discard</button>
          <button type="button" class="btn btn-primary" :disabled="saving" @click="saveVoiceEntry">
            <LoaderCircle v-if="saving" :size="16" class="spin" />
            <Save v-else :size="16" />
            {{ saving ? 'Saving…' : 'Save voice entry' }}
          </button>
        </div>
        <p class="tiny" style="margin-top: 8px">
          Speech-to-text is not configured in this build. You can add or edit a manual transcription after saving. The original audio is always kept.
        </p>
      </ClayCard>

      <!-- Filters -->
      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 9px">
          <h2 class="section-title">Your recordings</h2>
          <span class="tiny">{{ items.length }} shown · {{ formatBytes(storage.bytes) }} on device</span>
        </div>
        <label class="search-box">
          <Search :size="17" class="search-icon" />
          <input v-model="filters.search" type="search" placeholder="Search titles, transcriptions, tags…" aria-label="Search voice entries" autocomplete="off" />
          <button v-if="filters.search" type="button" class="icon-btn icon-btn--sm" aria-label="Clear search" @click="filters.search = ''">
            <X :size="15" />
          </button>
        </label>
        <div class="filter-grid" style="margin-top: 9px">
          <label class="field" style="margin: 0">
            <span class="field-label">Date</span>
            <input v-model="filters.date" class="field-input" type="date" @change="loadList" />
          </label>
          <label class="field" style="margin: 0">
            <span class="field-label">Mood</span>
            <select v-model="filters.mood" class="field-select" @change="loadList">
              <option value="">All moods</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
          <label class="field" style="margin: 0">
            <span class="field-label">Tag</span>
            <select v-model="filters.tag" class="field-select" @change="loadList">
              <option value="">All tags</option>
              <option v-for="tag in tagOptions" :key="tag" :value="tag">#{{ tag }}</option>
            </select>
          </label>
          <label class="field" style="margin: 0">
            <span class="field-label">Sort</span>
            <select v-model="filters.sort" class="field-select" @change="loadList">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>
        <div class="chip-row" style="margin-top: 9px">
          <button type="button" class="chip" :class="{ 'chip--active': filters.favoritesOnly }" :aria-pressed="filters.favoritesOnly" @click="toggleFavorites">
            <Star :size="13" :fill="filters.favoritesOnly ? 'currentColor' : 'none'" /> Favorites only
          </button>
          <button v-if="hasFilters" type="button" class="chip chip--plain" @click="clearFilters">
            <X :size="13" /> Clear filters
          </button>
        </div>
      </ClayCard>

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Opening your recordings…</p>
      </div>

      <ClayCard v-else-if="loadError" padding="lg">
        <EmptyState :icon="CircleAlert" title="Recordings could not load" :text="loadError" action-label="Try again" :show-plus="false" @action="loadList" />
      </ClayCard>

      <template v-else>
        <div v-if="items.length" class="stack-sm">
          <ClayCard v-for="item in items" :key="item.attachmentId" padding="md" class="voice-card">
            <div class="row-start" style="gap: 9px; align-items: flex-start">
              <span class="voice-icon"><Mic :size="18" /></span>
              <div class="grow" style="min-width: 0">
                <p class="list-title">{{ item.title }}</p>
                <p class="list-sub">
                  {{ formatLongDate(item.entryDate, false) }} · {{ formatDurationSeconds(item.durationSeconds) }} · {{ formatBytes(item.fileSize) }}
                </p>
                <div v-if="item.mood || item.tagList.length" class="entry-meta wrap" style="margin-top: 6px">
                  <span v-if="item.mood" class="badge" :style="{ background: moodStore.meta(item.mood).color }">
                    {{ moodStore.meta(item.mood).emoji }} {{ moodStore.meta(item.mood).label }}
                  </span>
                  <span v-for="tag in item.tagList" :key="tag" class="badge">#{{ tag }}</span>
                </div>
              </div>
              <button
                type="button"
                class="icon-btn icon-btn--sm"
                :class="{ 'is-favorite': Number(item.isFavorite) }"
                :aria-label="Number(item.isFavorite) ? `Remove ${item.title} from favorites` : `Favorite ${item.title}`"
                :aria-pressed="Boolean(Number(item.isFavorite))"
                @click="toggleFavorite(item)"
              >
                <Star :size="17" :fill="Number(item.isFavorite) ? 'currentColor' : 'none'" />
              </button>
            </div>

            <p v-if="item.description" class="voice-description clamp-2">{{ item.description }}</p>

            <!-- Playback -->
            <div class="player-row">
              <button
                type="button"
                class="play-btn"
                :aria-label="playingId === item.attachmentId ? `Pause ${item.title}` : `Play ${item.title}`"
                :disabled="audioBusyId === item.attachmentId"
                @click="togglePlay(item)"
              >
                <LoaderCircle v-if="audioBusyId === item.attachmentId" :size="17" class="spin" />
                <Pause v-else-if="playingId === item.attachmentId" :size="17" />
                <Play v-else :size="17" />
              </button>
              <div class="grow" style="min-width: 0">
                <template v-if="playingId === item.attachmentId">
                  <input
                    class="audio-progress"
                    type="range"
                    min="0"
                    :max="Math.max(0.1, playerDuration || item.durationSeconds || 0.1)"
                    step="0.1"
                    :value="playerCurrent"
                    aria-label="Playback position"
                    @input="seekAudio($event.target.value)"
                  />
                  <div class="row-between">
                    <span class="tiny">{{ formatDurationSeconds(playerCurrent) }}</span>
                    <span class="tiny">{{ formatDurationSeconds(playerDuration || item.durationSeconds) }}</span>
                  </div>
                </template>
                <template v-else>
                  <div class="audio-progress audio-progress--idle"><i></i></div>
                  <p class="tiny" style="margin-top: 3px">Tap play to listen · {{ formatDurationSeconds(item.durationSeconds) }}</p>
                </template>
              </div>
            </div>

            <div v-if="item.transcript" class="transcript-box">
              <p class="eyebrow" style="margin-bottom: 3px">Manual transcription</p>
              <p class="transcript-text clamp-4">{{ item.transcript }}</p>
            </div>
            <p v-else class="tiny" style="margin-top: 8px">No transcription yet. Open edit to add one manually.</p>

            <div class="row-between" style="margin-top: 10px; gap: 7px">
              <span class="tiny">Recorded {{ formatTimestamp(item.recordedAt) }}</span>
              <div class="row-start" style="gap: 5px">
                <button type="button" class="btn btn-soft btn-sm" @click="openEdit(item)">
                  <Pencil :size="14" /> Edit
                </button>
                <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete ${item.title}`" @click="askDelete(item)">
                  <Trash2 :size="15" />
                </button>
              </div>
            </div>
          </ClayCard>
        </div>

        <ClayCard v-else padding="lg">
          <EmptyState
            :icon="Mic"
            :title="hasFilters ? 'No recordings match' : 'No voice entries yet'"
            :text="hasFilters ? 'Try another word, date, mood or clear the filters.' : 'Tap Start recording and speak freely. Your recordings stay private on this device.'"
            :action-label="hasFilters ? 'Clear filters' : ''"
            :show-plus="false"
            @action="clearFilters"
          />
        </ClayCard>
      </template>
    </div>

    <!-- Edit sheet -->
    <ClaySheet v-model="editOpen" :title="editItem?.title || 'Edit voice note'" subtitle="Update details, rename, or write a manual transcription.">
      <form v-if="editItem" id="voice-edit-form" novalidate @submit.prevent="saveEditMetadata">
        <p v-if="editError" class="form-error" role="alert">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ editError }}</span>
        </p>
        <p class="tiny" style="margin-bottom: 8px">
          {{ formatLongDate(editItem.entryDate, false) }} · {{ formatDurationSeconds(editItem.durationSeconds) }} · {{ formatBytes(editItem.fileSize) }}
        </p>
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="editForm.title" class="field-input" type="text" maxlength="160" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="editForm.entry_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Mood</span>
            <select v-model="editForm.mood" class="field-select">
              <option value="">No mood</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Tags</span>
          <input v-model.trim="editForm.tags" class="field-input" type="text" maxlength="120" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Written description</span>
          <textarea v-model.trim="editForm.description" class="field-textarea" style="min-height: 76px" maxlength="2000"></textarea>
        </label>
        <div class="switch-row" style="margin-bottom: 10px">
          <div class="switch-copy">
            <span class="switch-title">Favorite recording</span>
            <span class="tiny">Keep this voice entry close.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="editForm.is_favorite" aria-label="Favorite recording" @click="editForm.is_favorite = !editForm.is_favorite"></button>
        </div>

        <div class="transcript-edit">
          <p class="field-label">Transcription</p>
          <p class="tiny" style="line-height: 1.45; margin-bottom: 7px">
            Automatic transcription is not configured. Type or edit a manual transcription here. Your audio is never changed or uploaded.
          </p>
          <textarea v-model="editTranscript" class="field-textarea" style="min-height: 100px" maxlength="20000" placeholder="Type what was said…"></textarea>
          <div class="row-between" style="margin-top: 7px">
            <span class="tiny">{{ editTranscript.trim() ? 'Manual transcription' : 'No transcription' }}</span>
            <button type="button" class="btn btn-soft btn-sm" :disabled="transcriptBusy" @click="saveTranscript">
              <LoaderCircle v-if="transcriptBusy" :size="14" class="spin" />
              Save transcription
            </button>
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="editOpen = false">Cancel</button>
        <button type="submit" form="voice-edit-form" class="btn btn-primary" :disabled="editSaving">
          <LoaderCircle v-if="editSaving" :size="16" class="spin" />
          Save changes
        </button>
      </template>
    </ClaySheet>

    <!-- Confirm delete -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="16" class="spin" />
          Delete voice entry
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import {
  Mic, Play, Pause, Square, Trash2, Star, Search, X, Pencil, LoaderCircle, CircleAlert, Save
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useMoodStore } from 'src/services/MoodSettingsService'
import {
  createVoiceEntry, deleteVoiceEntryById, getVoiceStorageSummary, listVoiceEntries, updateTranscript,
  updateVoiceEntryMetadata, voiceAudioDataUrl, formatDurationSeconds
} from 'src/services/VoiceJournalService'
import { formatBytes } from 'src/services/PhotoJournalService'
import { addDays, formatLongDate, formatTimestamp, isValidISO, todayISO } from 'src/utils/dates'

const ui = useUiStore()
const moodStore = useMoodStore()

// Recording state
const recorderState = ref('idle') // idle | recording | paused | stopped
const starting = ref(false)
const elapsedMs = ref(0)
const recordingError = ref('')
const preview = ref(null)
let mediaRecorder = null
let mediaStream = null
let chunks = []
let timerId = null
let startedAt = 0
let accumulatedMs = 0
let discardOnUnmount = false

let audioEl = null
const playingId = ref(null)
const audioBusyId = ref(null)
const playerProgress = ref(0)
const playerCurrent = ref(0)
const playerDuration = ref(0)
const audioUrlCache = reactive({})
let activeItem = null

const newForm = reactive({
  title: '',
  entry_date: todayISO(),
  mood: '',
  tags: '',
  description: '',
  is_favorite: false
})
const saving = ref(false)
const saveError = ref('')

// List state
const filters = reactive({ search: '', date: '', mood: '', tag: '', favoritesOnly: false, sort: 'newest' })
const items = ref([])
const tagOptions = ref([])
const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
const storage = reactive({ count: 0, bytes: 0 })
let loadSeq = 0

// Edit state
const editOpen = ref(false)
const editItem = ref(null)
const editError = ref('')
const editSaving = ref(false)
const transcriptBusy = ref(false)
const editTranscript = ref('')
const editForm = reactive({ title: '', entry_date: todayISO(), mood: '', tags: '', description: '', is_favorite: false })

const confirmState = reactive({ open: false, title: '', text: '', item: null })
const confirmBusy = ref(false)

const hasFilters = computed(() => Boolean(filters.search.trim() || filters.date || filters.mood || filters.tag || filters.favoritesOnly))

const recorderStatusLabel = computed(() => {
  if (recorderState.value === 'recording') return 'Recording…'
  if (recorderState.value === 'paused') return 'Paused'
  if (recorderState.value === 'stopped' && preview.value) return 'Recording ready'
  return 'Ready when you are'
})

function waveHeight(bar) {
  const base = 18 + ((bar * 37) % 55)
  return recorderState.value === 'idle' ? Math.min(45, base) : base
}

function formatTime(iso) {
  return formatTimestamp(iso).split(' · ').slice(1).join(' · ') || ''
}

function clearTimer() {
  if (timerId) {
    clearInterval(timerId)
    timerId = null
  }
}

function updateElapsed() {
  if (recorderState.value === 'recording') {
    elapsedMs.value = accumulatedMs + Math.max(0, Date.now() - startedAt)
  } else {
    elapsedMs.value = accumulatedMs
  }
}

function releaseStream() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(track => {
      try { track.onended = null; track.stop() } catch { /* ignore */ }
    })
    mediaStream = null
  }
}

function microphoneError(error) {
  const name = error?.name || ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'Microphone permission was denied. Allow microphone access for Dawn Planner in your browser or device settings, then try again.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found on this device.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The microphone is busy or could not be opened. Close other apps using it and try again.'
  }
  if (name === 'NotSupportedError') {
    const message = String(error?.message || '').toLowerCase()
    if (message.includes('operation is not supported') || message.includes('not supported')) {
      return 'Voice recording is not supported on this device or browser. You can still read and keep saved recordings.'
    }
    return 'Voice recording is not supported in this browser. You can still read and keep saved recordings.'
  }
  return error?.message || 'The microphone could not be opened.'
}

async function startRecording() {
  if (starting.value) return
  recordingError.value = ''
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof window === 'undefined' || !window.MediaRecorder) {
    recordingError.value = 'Voice recording is not supported in this browser. You can still keep saved recordings.'
    return
  }
  starting.value = true
  discardOnUnmount = false
  try {
    // Reuse an existing active media stream to avoid repeated permission
    // prompts on iOS Safari, which re-asks on every getUserMedia call after
    // the previous stream's tracks were stopped.
    if (!mediaStream || !mediaStream.active) {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    }
    // iOS Safari supports only audio/mp4; Android/Chrome supports audio/webm. Try both detection
    // and direct construction so we do not depend on isTypeSupported (missing on some WebViews).
    const candidates = ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
    let chosen = ''
    if (typeof MediaRecorder.isTypeSupported === 'function') {
      chosen = candidates.find(type => {
        try { return MediaRecorder.isTypeSupported(type) } catch { return false }
      }) || ''
    }
    // If detection found nothing (or isTypeSupported is missing), probe by attempting construction.
    if (!chosen) {
      for (const type of candidates) {
        try {
          const probe = new MediaRecorder(mediaStream, { mimeType: type })
          try { probe.stop() } catch { /* ignore */ }
          chosen = type
          break
        } catch { /* try next */ }
      }
    }
    // Try to construct with the chosen type; if it fails, try every candidate, then fall back to default.
    let constructed = false
    if (chosen) {
      try {
        mediaRecorder = new MediaRecorder(mediaStream, { mimeType: chosen })
        constructed = true
      } catch { /* try others */ }
    }
    if (!constructed) {
      for (const type of candidates) {
        try {
          mediaRecorder = new MediaRecorder(mediaStream, { mimeType: type })
          chosen = type
          constructed = true
          break
        } catch { /* try next */ }
      }
    }
    if (!constructed) {
      try {
        mediaRecorder = new MediaRecorder(mediaStream)
        chosen = mediaRecorder.mimeType || ''
        constructed = true
      } catch (error) {
        releaseStream()
        mediaRecorder = null
        recorderState.value = 'idle'
        recordingError.value = microphoneError(error)
        starting.value = false
        return
      }
    }
    chunks = []
    accumulatedMs = 0
    elapsedMs.value = 0
    preview.value = null
    mediaRecorder.ondataavailable = event => {
      if (event.data && event.data.size > 0) chunks.push(event.data)
    }
    mediaRecorder.onerror = () => {
      recordingError.value = 'The recording stopped because of a microphone error. Your existing entries are safe.'
      clearTimer()
      releaseStream()
      if (recorderState.value === 'recording') {
        accumulatedMs += Date.now() - startedAt
        elapsedMs.value = accumulatedMs
      }
      recorderState.value = 'idle'
    }
    mediaRecorder.onstop = () => {
      const activeStream = mediaStream
      const recorderMime = mediaRecorder?.mimeType || chosen || 'audio/webm'
      const duration = Math.max(0.1, accumulatedMs / 1000)
      const localChunks = chunks
      clearTimer()
      updateElapsed()
      // Keep the media stream alive so the next recording does not trigger
      // another microphone permission prompt on iOS Safari. Tracks are
      // released only when the component unmounts.
      mediaRecorder = null
      if (discardOnUnmount) {
        chunks = []
        return
      }
      const blob = new Blob(localChunks, { type: recorderMime })
      if (!blob.size) {
        recordingError.value = 'The recording was empty. Try again and speak for a moment.'
        recorderState.value = 'idle'
        accumulatedMs = 0
        elapsedMs.value = 0
        return
      }
      const reader = new FileReader()
      reader.onerror = () => {
        recordingError.value = 'The recording could not be prepared. Try again.'
        recorderState.value = 'idle'
      }
      reader.onload = () => {
        const dataUrl = String(reader.result || '')
        const base64 = dataUrl.split(',')[1] || ''
        preview.value = {
          dataUrl,
          base64,
          mimeType: recorderMime,
          durationSeconds: duration,
          bytes: blob.size,
          fileName: `voice-note.${recorderMime.includes('mp4') ? 'm4a' : recorderMime.includes('ogg') ? 'ogg' : 'webm'}`,
          recordedAt: new Date().toISOString()
        }
        recorderState.value = 'stopped'
        elapsedMs.value = accumulatedMs
      }
      reader.readAsDataURL(blob)
    }
    mediaStream.getAudioTracks().forEach(track => {
      track.onended = () => {
        if (recorderState.value === 'recording' || recorderState.value === 'paused') {
          recordingError.value = 'The microphone disconnected. Recording stopped safely.'
          stopRecording()
        }
      }
    })
    try {
      mediaRecorder.start(250)
    } catch {
      // Some WebViews reject a timeslice ('operation is not supported'); record without one.
      mediaRecorder.start()
    }
    startedAt = Date.now()
    recorderState.value = 'recording'
    timerId = setInterval(updateElapsed, 120)
  } catch (error) {
    releaseStream()
    mediaRecorder = null
    recorderState.value = 'idle'
    recordingError.value = microphoneError(error)
  } finally {
    starting.value = false
  }
}

function pauseRecording() {
  if (recorderState.value !== 'recording' || !mediaRecorder || mediaRecorder.state !== 'recording') return
  // iOS Safari does not implement pause()/resume() ('Operation is not supported').
  if (typeof mediaRecorder.pause !== 'function') {
    recordingError.value = 'Pause is not supported on this device. Stop and save the recording instead.'
    return
  }
  try {
    mediaRecorder.pause()
    accumulatedMs += Date.now() - startedAt
    elapsedMs.value = accumulatedMs
    recorderState.value = 'paused'
  } catch (error) {
    recordingError.value = 'Pause is not supported on this device. Stop and save the recording instead.'
  }
}

function resumeRecording() {
  if (recorderState.value !== 'paused' || !mediaRecorder || mediaRecorder.state !== 'paused') return
  if (typeof mediaRecorder.resume !== 'function') {
    recordingError.value = 'Resume is not supported on this device. Stop and save the recording instead.'
    return
  }
  try {
    mediaRecorder.resume()
    startedAt = Date.now()
    recorderState.value = 'recording'
  } catch (error) {
    recordingError.value = 'Resume is not supported on this device. Stop and save the recording instead.'
  }
}

function stopRecording() {
  if (!mediaRecorder) return
  if (recorderState.value === 'recording') {
    accumulatedMs += Date.now() - startedAt
    elapsedMs.value = accumulatedMs
  }
  clearTimer()
  try {
    if (mediaRecorder.state !== 'inactive') mediaRecorder.stop()
  } catch {
    // Keep the stream alive so the next recording does not re-prompt
    // for microphone permission on iOS. Only release on unmount.
    mediaRecorder = null
    recorderState.value = 'idle'
  }
}

function discardPreview() {
  preview.value = null
  recorderState.value = 'idle'
  accumulatedMs = 0
  elapsedMs.value = 0
  recordingError.value = ''
  saveError.value = ''
  chunks = []
  Object.assign(newForm, { title: '', entry_date: todayISO(), mood: '', tags: '', description: '', is_favorite: false })
}

async function saveVoiceEntry() {
  if (saving.value || !preview.value) return
  if (!isValidISO(newForm.entry_date)) {
    saveError.value = 'Choose a valid recording date.'
    return
  }
  saveError.value = ''
  saving.value = true
  try {
    await createVoiceEntry({ ...newForm }, preview.value)
    discardPreview()
    await loadList()
  } catch (err) {
    saveError.value = err?.message || 'The voice entry could not be saved.'
  } finally {
    saving.value = false
  }
}

// ---------- List & playback ----------

async function loadList() {
  const seq = ++loadSeq
  loading.value = true
  loadError.value = ''
  try {
    const [rows, allRows, summary] = await Promise.all([
      listVoiceEntries({ ...filters }),
      listVoiceEntries({}),
      getVoiceStorageSummary()
    ])
    if (seq !== loadSeq) return
    items.value = rows
    tagOptions.value = [...new Set(allRows.flatMap(row => row.tagList))].sort((a, b) => a.localeCompare(b))
    storage.count = summary.count
    storage.bytes = summary.bytes
    loaded.value = true
  } catch (err) {
    if (seq === loadSeq) loadError.value = err?.message || 'Your recordings could not be loaded.'
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function toggleFavorites() {
  filters.favoritesOnly = !filters.favoritesOnly
  loadList()
}

function clearFilters() {
  Object.assign(filters, { search: '', date: '', mood: '', tag: '', favoritesOnly: false, sort: 'newest' })
  loadList()
}

async function toggleFavorite(item) {
  try {
    const { toggleJournalFavorite } = await import('src/services/JournalService')
    await toggleJournalFavorite(item.journalEntryId, !Number(item.isFavorite))
    await loadList()
  } catch (err) {
    ui.notify(err?.message || 'The favorite could not be updated.', 'error')
  }
}

function stopAudio() {
  if (audioEl) {
    try { audioEl.pause() } catch { /* ignore */ }
    audioEl = null
  }
  activeItem = null
  playingId.value = null
  playerCurrent.value = 0
  playerDuration.value = 0
  playerProgress.value = 0
}

async function togglePlay(item) {
  if (playingId.value === item.attachmentId && audioEl) {
    if (audioEl.paused) {
      try { await audioEl.play() } catch { ui.notify('This recording could not be played.', 'error') }
    } else {
      audioEl.pause()
    }
    return
  }
  stopAudio()
  audioBusyId.value = item.attachmentId
  try {
    let url = audioUrlCache[item.attachmentId]
    if (!url) {
      url = await voiceAudioDataUrl(item)
      if (!url) {
        ui.notify('The audio file is missing from this device.', 'error')
        return
      }
      audioUrlCache[item.attachmentId] = url
    }
    const audio = new Audio(url)
    audio.preload = 'metadata'
    audioEl = audio
    activeItem = item
    playerCurrent.value = 0
    playerDuration.value = item.durationSeconds || 0
    audio.addEventListener('loadedmetadata', () => {
      if (audioEl === audio && Number.isFinite(audio.duration) && audio.duration > 0) {
        playerDuration.value = audio.duration
      }
    })
    audio.addEventListener('timeupdate', () => {
      if (audioEl === audio) {
        playerCurrent.value = audio.currentTime || 0
        playerProgress.value = playerDuration.value ? (playerCurrent.value / playerDuration.value) * 100 : 0
      }
    })
    audio.addEventListener('ended', () => {
      if (audioEl === audio) {
        playingId.value = null
        playerCurrent.value = 0
        playerProgress.value = 0
        audioEl = null
        activeItem = null
      }
    })
    audio.addEventListener('error', () => {
      if (audioEl === audio) {
        ui.notify('This recording format could not be played on this device.', 'error')
        stopAudio()
      }
    })
    playingId.value = item.attachmentId
    await audio.play()
  } catch (err) {
    stopAudio()
    ui.notify(err?.name === 'NotAllowedError' ? 'Tap play again to allow audio playback.' : (err?.message || 'This recording could not be played.'), 'error')
  } finally {
    if (audioBusyId.value === item.attachmentId) audioBusyId.value = null
  }
}

function seekAudio(value) {
  if (!audioEl) return
  const target = Number(value) || 0
  try {
    audioEl.currentTime = target
    playerCurrent.value = target
  } catch {
    // Some formats are not seekable until loaded.
  }
}

// ---------- Edit & delete ----------

function openEdit(item) {
  editItem.value = item
  editError.value = ''
  Object.assign(editForm, {
    title: item.title,
    entry_date: item.entryDate,
    mood: item.mood || '',
    tags: item.tags || '',
    description: item.description || '',
    is_favorite: Boolean(Number(item.isFavorite))
  })
  editTranscript.value = item.transcript || ''
  editOpen.value = true
}

async function saveTranscript() {
  if (!editItem.value || transcriptBusy.value) return
  transcriptBusy.value = true
  editError.value = ''
  try {
    const saved = await updateTranscript(editItem.value.attachmentId, editTranscript.value)
    editItem.value.transcript = saved
    editItem.value.transcriptStatus = saved ? 'manual' : 'not_available'
    await loadList()
    ui.notify(saved ? 'Transcription saved' : 'Transcription cleared')
  } catch (err) {
    editError.value = err?.message || 'The transcription could not be saved.'
  } finally {
    transcriptBusy.value = false
  }
}

async function saveEditMetadata() {
  if (!editItem.value || editSaving.value) return
  editError.value = ''
  if (!editForm.title.trim()) {
    editError.value = 'Give this voice note a short title.'
    return
  }
  if (!isValidISO(editForm.entry_date)) {
    editError.value = 'Choose a valid date.'
    return
  }
  editSaving.value = true
  try {
    await updateVoiceEntryMetadata(editItem.value.journalEntryId, { ...editForm })
    editOpen.value = false
    await loadList()
  } catch (err) {
    editError.value = err?.message || 'The voice entry could not be updated.'
  } finally {
    editSaving.value = false
  }
}

function askDelete(item) {
  Object.assign(confirmState, {
    open: true,
    item,
    title: `Delete “${item.title}”?`,
    text: 'The voice recording, its transcription and the linked journal entry will be removed from this device. This cannot be undone.'
  })
}

async function runConfirm() {
  if (confirmBusy.value || !confirmState.item) return
  confirmBusy.value = true
  try {
    if (playingId.value === confirmState.item.attachmentId) stopAudio()
    await deleteVoiceEntryById(confirmState.item.journalEntryId)
    confirmState.open = false
    confirmState.item = null
    await loadList()
  } catch (err) {
    ui.notify(err?.message || 'The voice entry could not be deleted.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

onMounted(async () => {
  await moodStore.load()
  await loadList()
})

onBeforeUnmount(() => {
  discardOnUnmount = true
  clearTimer()
  if (mediaRecorder) {
    try {
      if (mediaRecorder.state !== 'inactive') mediaRecorder.stop()
    } catch { /* ignore */ }
  }
  releaseStream()
  stopAudio()
})

watch(() => ui.tick, () => {
  // Keep the list fresh after background journal changes, without disrupting a recording.
  if (loaded.value && !saving.value && !editOpen.value && !confirmState.open) loadList()
})
</script>

<style scoped>
.recorder-card {
  position: relative;
  overflow: hidden;
}

.rec-bubble {
  width: 46px;
  height: 46px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.45);
  color: var(--tone-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.rec-bubble.is-live {
  animation: pulse 1.4s ease-in-out infinite;
}

.rec-title {
  font-size: 1.02rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--tone-ink);
  margin-top: 2px;
}

.rec-timer {
  font-size: 1rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: var(--tone-ink);
  background: rgba(255, 255, 255, 0.4);
  border-radius: 12px;
  padding: 6px 9px;
  flex-shrink: 0;
}

.rec-timer.is-live {
  background: rgba(255, 255, 255, 0.65);
}

.waveform {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 46px;
  margin-top: 13px;
  padding: 4px 5px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.28);
}

.waveform i {
  flex: 1;
  min-width: 2px;
  border-radius: 4px;
  background: rgba(69, 67, 74, 0.35);
  height: 30%;
  transition: height 0.2s ease;
}

.waveform.is-recording i {
  background: #A97862;
  animation: wave 0.9s ease-in-out infinite alternate;
}

.waveform.is-paused i {
  background: rgba(69, 67, 74, 0.45);
}

.rec-controls {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.rec-controls .btn {
  flex: 1;
}

.preview-box {
  margin-top: 12px;
  padding: 10px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.36);
}

.preview-audio {
  width: 100%;
  height: 38px;
}

.recorder-card .btn-soft,
.recorder-card .btn-ghost {
  background: rgba(255, 255, 255, 0.55);
  color: var(--tone-ink);
}

.search-box {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  padding: 0 10px 0 13px;
  border-radius: 17px;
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
  font-size: 0.87rem;
  font-weight: 600;
  outline: none;
  padding: 9px 0;
}

.filter-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.voice-card {
  border-radius: 22px;
}

.voice-icon {
  width: 38px;
  height: 38px;
  border-radius: 13px;
  background: var(--lavender);
  color: var(--tone-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.voice-description {
  font-size: 0.8rem;
  line-height: 1.5;
  color: var(--text-soft);
  margin-top: 8px;
}

.entry-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  row-gap: 5px;
}

.entry-meta .badge {
  font-size: 0.64rem;
  padding: 3px 7px;
}

.is-favorite {
  color: #D99A2B;
}

.player-row {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 11px;
  padding: 8px 9px;
  border-radius: 16px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.play-btn {
  width: 38px;
  height: 38px;
  border: 0;
  border-radius: 14px;
  background: var(--clay);
  color: var(--on-clay);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.play-btn:active {
  transform: scale(0.93);
}

.audio-progress {
  width: 100%;
  accent-color: #A97862;
  height: 18px;
  cursor: pointer;
  display: block;
}

.audio-progress--idle {
  height: 5px;
  border-radius: 4px;
  background: rgba(169, 120, 98, 0.18);
  overflow: hidden;
  margin: 6px 0;
}

.transcript-box {
  margin-top: 9px;
  padding: 9px 10px;
  border-radius: 14px;
  background: var(--surface-strong);
  box-shadow: var(--clay-raised);
}

.transcript-text {
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.clamp-4 {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.transcript-edit {
  padding: 10px;
  border-radius: 16px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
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

@keyframes pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(169, 120, 98, 0.35); }
  50% { box-shadow: 0 0 0 8px rgba(169, 120, 98, 0.08); }
}

@keyframes wave {
  from { transform: scaleY(0.45); }
  to { transform: scaleY(1); }
}
</style>
