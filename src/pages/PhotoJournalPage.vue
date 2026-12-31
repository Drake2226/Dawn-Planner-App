<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Photo Journal" subtitle="A visual diary of moments you want to keep." :back="true" @back="router.push('/journal')">
      <template #actions>
        <button type="button" class="icon-btn" aria-label="Add photo entry from camera" @click="openNewSheet(true)">
          <Camera :size="20" />
        </button>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="New photo entry" @click="openNewSheet(false)">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <JournalNav />

    <div class="stack">
      <div class="photo-summary">
        <span class="badge badge--lavender"><ImageIcon :size="13" /> {{ storage.count }} {{ storage.count === 1 ? 'photo' : 'photos' }}</span>
        <span class="tiny">{{ formatBytes(storage.bytes) }} stored on this device</span>
        <button type="button" class="text-link" @click="openNewSheet(false)">
          <Plus :size="14" /> New memory
        </button>
      </div>

      <!-- Filters -->
      <ClayCard padding="md">
        <label class="search-box">
          <Search :size="17" class="search-icon" />
          <input v-model="filters.search" type="search" placeholder="Search titles, descriptions, tags…" aria-label="Search photo entries" autocomplete="off" />
          <button v-if="filters.search" type="button" class="icon-btn icon-btn--sm" aria-label="Clear search" @click="filters.search = ''">
            <X :size="15" />
          </button>
        </label>
        <div class="filter-grid" style="margin-top: 9px">
          <label class="field" style="margin: 0">
            <span class="field-label">Date</span>
            <input v-model="filters.date" class="field-input" type="date" />
          </label>
          <label class="field" style="margin: 0">
            <span class="field-label">Mood</span>
            <select v-model="filters.mood" class="field-select">
              <option value="">All moods</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
          <label class="field" style="margin: 0">
            <span class="field-label">Tag</span>
            <select v-model="filters.tag" class="field-select">
              <option value="">All tags</option>
              <option v-for="tag in tagOptions" :key="tag" :value="tag">#{{ tag }}</option>
            </select>
          </label>
          <label class="field" style="margin: 0">
            <span class="field-label">Sort</span>
            <select v-model="filters.sort" class="field-select">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>
        <div class="chip-row" style="margin-top: 9px">
          <button type="button" class="chip" :class="{ 'chip--active': filters.favoritesOnly }" :aria-pressed="filters.favoritesOnly" @click="filters.favoritesOnly = !filters.favoritesOnly">
            <Star :size="13" :fill="filters.favoritesOnly ? 'currentColor' : 'none'" /> Favorites only
          </button>
          <button v-if="hasFilters" type="button" class="chip chip--plain" @click="clearFilters">
            <X :size="13" /> Clear filters
          </button>
        </div>
      </ClayCard>

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Opening your photo memories…</p>
      </div>

      <ClayCard v-else-if="loadError" padding="lg">
        <EmptyState :icon="CircleAlert" title="Photos could not load" :text="loadError" action-label="Try again" :show-plus="false" @action="loadGallery" />
      </ClayCard>

      <template v-else>
        <div v-if="items.length" class="photo-grid">
          <button
            v-for="item in items"
            :key="item.id"
            type="button"
            class="photo-card"
            :aria-label="`Open photo from ${item.entry.title} on ${item.entry.entry_date}`"
            @click="openViewer(item)"
          >
            <span class="photo-thumb">
              <img v-if="thumbUrls[item.id]" :src="thumbUrls[item.id]" :alt="item.entry.title" loading="lazy" />
              <span v-else-if="thumbLoading[item.id]" class="thumb-loading"><LoaderCircle :size="18" class="spin" /></span>
              <span v-else class="thumb-missing">
                <ImageOff :size="20" />
                <span>Photo file missing</span>
              </span>
              <span v-if="Number(item.entry.is_favorite)" class="photo-fav" aria-hidden="true">
                <Star :size="14" fill="currentColor" />
              </span>
              <span v-if="item.entry.mood" class="photo-mood" :title="moodStore.meta(item.entry.mood).label" aria-hidden="true">
                {{ moodStore.meta(item.entry.mood).emoji }}
              </span>
            </span>
            <span class="photo-meta">
              <span class="photo-title">{{ item.entry.title }}</span>
              <span class="photo-date">{{ formatLongDate(item.entry.entry_date, false) }}</span>
            </span>
          </button>
        </div>

        <ClayCard v-else padding="lg">
          <EmptyState
            :icon="Camera"
            :title="hasFilters ? 'No photos match' : 'Your photo diary is empty'"
            :text="hasFilters ? 'Try another word, date, mood or clear the filters.' : 'Add a memory from your gallery or camera. Photos stay compressed on this device.'"
            :action-label="hasFilters ? 'Clear filters' : 'Add first photo'"
            @action="hasFilters ? clearFilters() : openNewSheet(false)"
          />
        </ClayCard>
      </template>
    </div>

    <!-- New photo entry sheet -->
    <ClaySheet v-model="newOpen" title="New photo memory" subtitle="Add photos and a few words about this moment.">
      <form id="photo-entry-form" novalidate @submit.prevent="saveNewEntry">
        <p v-if="newError" class="form-error" role="alert">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ newError }}</span>
        </p>

        <div class="field">
          <div class="row-between" style="margin-bottom: 7px">
            <span class="field-label" style="margin: 0">Photos ({{ newPhotos.length }})</span>
            <div class="photo-actions">
              <button type="button" class="btn btn-soft btn-sm" :disabled="photoBusy" @click="pickNewPhotos(false)">
                <ImagePlus :size="15" /> Gallery
              </button>
              <button type="button" class="btn btn-soft btn-sm" :disabled="photoBusy" @click="pickNewPhotos(true)">
                <Camera :size="15" /> Camera
              </button>
            </div>
          </div>
          <p v-if="photoBusy" class="tiny">Preparing photos…</p>
          <div v-if="newPhotos.length" class="pending-grid">
            <div v-for="(photo, index) in newPhotos" :key="index" class="pending-tile">
              <img :src="photo.previewUrl" :alt="`New photo ${index + 1}`" />
              <button type="button" class="photo-remove" :aria-label="`Remove new photo ${index + 1}`" @click="newPhotos.splice(index, 1)">
                <Trash2 :size="13" />
              </button>
            </div>
          </div>
          <div v-else class="add-photo-empty">
            <Camera :size="21" />
            <p class="tiny">No photos yet. Choose from your gallery or take one now.</p>
          </div>
        </div>

        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="newForm.title" class="field-input" type="text" maxlength="160" placeholder="Give this memory a name (optional)" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="newForm.entry_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Mood</span>
            <select v-model="newForm.mood" class="field-select">
              <option value="">No mood</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Location (optional)</span>
          <input v-model.trim="newForm.location" class="field-input" type="text" maxlength="200" placeholder="Where was this?" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Description</span>
          <textarea v-model.trim="newForm.description" class="field-textarea" style="min-height: 84px" maxlength="3000" placeholder="What do you want to remember about this moment?"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Tags</span>
          <input v-model.trim="newForm.tags" class="field-input" type="text" maxlength="120" placeholder="family, trip, sunset (separate with commas)" autocomplete="off" />
        </label>
        <div class="switch-row" style="margin-bottom: 8px">
          <div class="switch-copy">
            <span class="switch-title">Favorite memory</span>
            <span class="tiny">Keep this photo entry close.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="newForm.is_favorite" aria-label="Favorite memory" @click="newForm.is_favorite = !newForm.is_favorite"></button>
        </div>
        <p class="tiny">Photos are resized to fit 1600px and saved with a thumbnail. The original audio or journal text is never changed.</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="newOpen = false">Cancel</button>
        <button type="submit" form="photo-entry-form" class="btn btn-primary" :disabled="savingNew || photoBusy">
          <LoaderCircle v-if="savingNew" :size="16" class="spin" />
          {{ savingNew ? 'Saving…' : 'Save memory' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Photo viewer -->
    <ClaySheet v-model="viewerOpen" :title="viewerItem?.entry.title || 'Photo memory'" :subtitle="viewerSubtitle" @update:model-value="onViewerVisible">
      <div v-if="viewerItem" class="viewer">
        <div
          class="viewer-stage"
          @touchstart.passive="onTouchStart"
          @touchend.passive="onTouchEnd"
        >
          <button
            v-if="viewerPhotos.length > 1"
            type="button"
            class="viewer-arrow viewer-arrow--left"
            aria-label="Previous photo"
            @click="viewerIndex = (viewerIndex - 1 + viewerPhotos.length) % viewerPhotos.length"
          >
            <ChevronLeft :size="20" />
          </button>
          <div v-if="viewerLoading" class="viewer-placeholder"><LoaderCircle :size="24" class="spin" /></div>
          <img v-else-if="viewerUrl" :src="viewerUrl" :alt="`Photo from ${viewerItem.entry.title}`" class="viewer-image" />
          <div v-else class="viewer-placeholder">
            <ImageOff :size="26" />
            <p class="tiny">Photo file missing from this device.</p>
          </div>
          <button
            v-if="viewerPhotos.length > 1"
            type="button"
            class="viewer-arrow viewer-arrow--right"
            aria-label="Next photo"
            @click="viewerIndex = (viewerIndex + 1) % viewerPhotos.length"
          >
            <ChevronRight :size="20" />
          </button>
        </div>
        <p v-if="viewerPhotos.length > 1" class="tiny center" style="margin-top: 6px">
          {{ viewerIndex + 1 }} of {{ viewerPhotos.length }} · swipe or use arrows
        </p>

        <div class="viewer-info">
          <div class="row-start" style="gap: 7px; flex-wrap: wrap">
            <span class="badge badge--lavender">{{ formatLongDate(viewerItem.entry.entry_date, false) }}</span>
            <span v-if="viewerItem.entry.mood" class="badge" :style="{ background: moodStore.meta(viewerItem.entry.mood).color }">
              {{ moodStore.meta(viewerItem.entry.mood).emoji }} {{ moodStore.meta(viewerItem.entry.mood).label }}
            </span>
            <span v-if="Number(viewerItem.entry.is_favorite)" class="badge badge--butter"><Star :size="12" fill="currentColor" /> Favorite</span>
            <span v-if="viewerItem.entry.location" class="badge badge--pastel"><MapPin :size="12" /> {{ viewerItem.entry.location }}</span>
          </div>
          <p v-if="viewerItem.entry.description" class="viewer-desc">{{ viewerItem.entry.description }}</p>
          <div v-if="viewerItem.entry.tagList.length" class="chip-row" style="margin-top: 7px">
            <span v-for="tag in viewerItem.entry.tagList" :key="tag" class="badge">#{{ tag }}</span>
          </div>
          <p class="tiny" style="margin-top: 8px">
            {{ viewerItem.originalName }} · {{ formatBytes(viewerItem.fileSize) }}
            <template v-if="viewerItem.metadata?.width"> · {{ viewerItem.metadata.width }} × {{ viewerItem.metadata.height }}</template>
          </p>
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="askDeletePhoto">
          <Trash2 :size="15" /> Delete photo
        </button>
        <button type="button" class="btn btn-soft" @click="editViewerEntry">
          <Pencil :size="15" /> Edit entry
        </button>
        <button type="button" class="btn btn-primary" @click="openInJournal">
          Open in journal
        </button>
      </template>
    </ClaySheet>

    <!-- Edit entry sheet -->
    <JournalEditorSheet v-model="editOpen" :entry="editingEntry" @saved="onEntryEdited" />

    <!-- Confirm delete photo -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="16" class="spin" />
          Delete photo
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import {
  Camera, Plus, Search, X, Star, LoaderCircle, CircleAlert, ChevronLeft, ChevronRight, Trash2, Pencil,
  MapPin, Image as ImageIcon, ImageOff, ImagePlus
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import JournalEditorSheet from 'src/components/JournalEditorSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useMoodStore } from 'src/services/MoodSettingsService'
import {
  createPhotoEntry, formatBytes, getPhotoStorageSummary, listPhotoGallery, photoDataUrl, removePhotoAttachment
} from 'src/services/PhotoJournalService'
import { getJournalEntryWithAttachments } from 'src/services/JournalService'
import { pickImageFiles } from 'src/utils/files'
import { formatLongDate, isValidISO, todayISO } from 'src/utils/dates'

const router = useRouter()
const ui = useUiStore()
const moodStore = useMoodStore()

const filters = reactive({ search: '', date: '', mood: '', tag: '', favoritesOnly: false, sort: 'newest' })
const items = ref([])
const tagOptions = ref([])
const storage = reactive({ count: 0, bytes: 0 })
const thumbUrls = reactive({})
const thumbLoading = reactive({})
const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
let loadSeq = 0
let filterTimer = null

const newOpen = ref(false)
const newForm = reactive(blankNewForm())
const newPhotos = ref([])
const photoBusy = ref(false)
const savingNew = ref(false)
const newError = ref('')

const viewerOpen = ref(false)
const viewerItem = ref(null)
const viewerPhotos = ref([])
const viewerIndex = ref(0)
const viewerUrl = ref('')
const viewerLoading = ref(false)
let viewerSeq = 0
let touchStartX = 0
let touchStartY = 0

const editOpen = ref(false)
const editingEntry = ref(null)

const confirmState = reactive({ open: false, title: '', text: '', attachment: null })
const confirmBusy = ref(false)

const hasFilters = computed(() => Boolean(filters.search.trim() || filters.date || filters.mood || filters.tag || filters.favoritesOnly))
const viewerSubtitle = computed(() => {
  if (!viewerItem.value) return ''
  const count = viewerPhotos.value.length
  return `${viewerItem.value.entry.entry_date}${count > 1 ? ` · photo ${viewerIndex.value + 1} of ${count}` : ''}`
})

function blankNewForm() {
  return {
    title: '',
    entry_date: todayISO(),
    mood: '',
    location: '',
    description: '',
    tags: '',
    is_favorite: false
  }
}

async function loadGallery() {
  const seq = ++loadSeq
  loading.value = true
  loadError.value = ''
  try {
    const [rows, allRows, summary] = await Promise.all([
      listPhotoGallery({ ...filters }),
      listPhotoGallery({}),
      getPhotoStorageSummary()
    ])
    if (seq !== loadSeq) return
    items.value = rows
    tagOptions.value = [...new Set(allRows.flatMap(item => item.entry.tagList))].sort((a, b) => a.localeCompare(b))
    storage.count = summary.count
    storage.bytes = summary.bytes
    loaded.value = true
    loadThumbs(rows)
  } catch (err) {
    if (seq === loadSeq) loadError.value = err?.message || 'Your photo memories could not be loaded.'
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

async function loadThumbs(rows) {
  for (const row of rows) {
    if (thumbUrls[row.id] || thumbLoading[row.id]) continue
    thumbLoading[row.id] = true
    try {
      const url = await photoDataUrl(row, { thumb: true })
      if (url) thumbUrls[row.id] = url
    } catch {
      // Missing-file state stays visible.
    } finally {
      delete thumbLoading[row.id]
    }
  }
}

function clearFilters() {
  Object.assign(filters, { search: '', date: '', mood: '', tag: '', favoritesOnly: false, sort: 'newest' })
}

function openNewSheet(camera = false) {
  Object.assign(newForm, blankNewForm())
  newPhotos.value = []
  newError.value = ''
  photoBusy.value = false
  savingNew.value = false
  newOpen.value = true
  if (camera) pickNewPhotos(true)
}

async function pickNewPhotos(camera = false) {
  if (photoBusy.value) return
  newError.value = ''
  photoBusy.value = true
  try {
    const remaining = 20 - newPhotos.value.length
    if (remaining <= 0) throw new Error('An entry can hold up to 20 photos.')
    const photos = await pickImageFiles({ multiple: !camera, camera, limit: Math.min(10, remaining) })
    for (const photo of photos) newPhotos.value.push({ ...photo, previewUrl: photo.dataUrl })
  } catch (err) {
    newError.value = err?.message || 'Those photos could not be added.'
  } finally {
    photoBusy.value = false
  }
}

async function saveNewEntry() {
  if (savingNew.value) return
  newError.value = ''
  if (!newPhotos.value.length) {
    newError.value = 'Add at least one photo before saving.'
    return
  }
  if (!isValidISO(newForm.entry_date)) {
    newError.value = 'Choose a valid date for this memory.'
    return
  }
  savingNew.value = true
  try {
    await createPhotoEntry({ ...newForm, photos: newPhotos.value })
    newOpen.value = false
    await loadGallery()
  } catch (err) {
    newError.value = err?.message || 'This photo memory could not be saved.'
  } finally {
    savingNew.value = false
  }
}

// ---------- Viewer ----------

function photosForEntry(entryId) {
  return items.value
    .filter(item => item.journalEntryId === entryId)
    .sort((a, b) => a.id - b.id)
}

async function openViewer(item) {
  viewerItem.value = item
  viewerPhotos.value = photosForEntry(item.journalEntryId)
  if (!viewerPhotos.value.length) viewerPhotos.value = [item]
  viewerIndex.value = Math.max(0, viewerPhotos.value.findIndex(photo => photo.id === item.id))
  viewerOpen.value = true
  await loadViewerImage()
}

async function loadViewerImage() {
  const seq = ++viewerSeq
  const current = viewerPhotos.value[viewerIndex.value]
  viewerUrl.value = ''
  viewerItem.value = current || null
  if (!current) {
    viewerLoading.value = false
    return
  }
  viewerLoading.value = true
  try {
    const url = await photoDataUrl(current, { thumb: false })
    if (seq === viewerSeq) viewerUrl.value = url
  } catch {
    if (seq === viewerSeq) viewerUrl.value = ''
  } finally {
    if (seq === viewerSeq) viewerLoading.value = false
  }
}

function onViewerVisible(open) {
  if (!open) {
    viewerItem.value = null
    viewerPhotos.value = []
    viewerUrl.value = ''
  }
}

function onTouchStart(event) {
  const touch = event.changedTouches?.[0]
  if (!touch) return
  touchStartX = touch.clientX
  touchStartY = touch.clientY
}

function onTouchEnd(event) {
  if (viewerPhotos.value.length < 2) return
  const touch = event.changedTouches?.[0]
  if (!touch) return
  const dx = touch.clientX - touchStartX
  const dy = touch.clientY - touchStartY
  if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return
  if (dx < 0) viewerIndex.value = (viewerIndex.value + 1) % viewerPhotos.value.length
  else viewerIndex.value = (viewerIndex.value - 1 + viewerPhotos.value.length) % viewerPhotos.value.length
}

async function editViewerEntry() {
  if (!viewerItem.value) return
  try {
    const full = await getJournalEntryWithAttachments(viewerItem.value.journalEntryId)
    if (!full) throw new Error('Journal entry not found.')
    editingEntry.value = full
    viewerOpen.value = false
    editOpen.value = true
  } catch (err) {
    ui.notify(err?.message || 'The journal entry could not be opened.', 'error')
  }
}

function openInJournal() {
  if (!viewerItem.value) return
  const query = { entry: viewerItem.value.journalEntryId, date: viewerItem.value.entry.entry_date }
  viewerOpen.value = false
  router.push({ path: '/journal/entries', query })
}

function askDeletePhoto() {
  if (!viewerItem.value) return
  Object.assign(confirmState, {
    open: true,
    attachment: viewerItem.value,
    title: 'Delete this photo?',
    text: 'The photo and its thumbnail will be removed from this device. The journal entry and other photos stay.'
  })
}

async function runConfirm() {
  if (confirmBusy.value || !confirmState.attachment) return
  confirmBusy.value = true
  const attachment = confirmState.attachment
  try {
    await removePhotoAttachment(attachment.id)
    delete thumbUrls[attachment.id]
    confirmState.open = false
    confirmState.attachment = null
    await loadGallery()
    const remaining = photosForEntry(attachment.journalEntryId)
    if (!remaining.length) {
      viewerOpen.value = false
      viewerItem.value = null
    } else {
      viewerPhotos.value = remaining
      viewerIndex.value = Math.min(viewerIndex.value, remaining.length - 1)
      await loadViewerImage()
    }
  } catch (err) {
    ui.notify(err?.message || 'The photo could not be deleted.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

async function onEntryEdited() {
  editOpen.value = false
  await loadGallery()
  if (viewerItem.value) {
    const fresh = items.value.find(item => item.id === viewerItem.value.id) || null
    if (fresh) {
      await openViewer(fresh)
    } else {
      viewerOpen.value = false
      viewerItem.value = null
    }
  }
}

watch(
  () => [filters.search, filters.date, filters.mood, filters.tag, filters.favoritesOnly, filters.sort],
  () => {
    clearTimeout(filterTimer)
    filterTimer = setTimeout(loadGallery, 220)
  }
)

watch(viewerIndex, () => {
  if (viewerOpen.value && viewerPhotos.value.length) loadViewerImage()
})

onMounted(async () => {
  await moodStore.load()
  await loadGallery()
})

onBeforeUnmount(() => {
  clearTimeout(filterTimer)
  viewerSeq += 1
})
</script>

<style scoped>
.photo-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 0 3px;
}

.photo-summary .text-link {
  margin-left: auto;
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

.photo-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

@media (min-width: 720px) {
  .photo-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

.photo-card {
  border: 0;
  padding: 0;
  background: var(--surface-strong);
  border-radius: 20px;
  overflow: hidden;
  box-shadow: var(--clay-raised);
  text-align: left;
  color: var(--text);
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  transition: transform 0.12s ease, box-shadow 0.15s ease;
}

.photo-card:active {
  transform: scale(0.985);
  box-shadow: var(--clay-pressed);
}

.photo-thumb {
  position: relative;
  display: block;
  aspect-ratio: 1;
  background: var(--surface-muted);
  overflow: hidden;
}

.photo-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.thumb-loading,
.thumb-missing {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  color: var(--text-faint);
  font-size: 0.64rem;
  font-weight: 800;
  text-align: center;
  padding: 8px;
}

.photo-fav {
  position: absolute;
  top: 7px;
  left: 7px;
  width: 26px;
  height: 26px;
  border-radius: 10px;
  background: rgba(255, 248, 239, 0.9);
  color: #D99A2B;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.photo-mood {
  position: absolute;
  bottom: 7px;
  right: 7px;
  width: 28px;
  height: 28px;
  border-radius: 10px;
  background: rgba(255, 248, 239, 0.9);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1rem;
}

.photo-meta {
  padding: 8px 10px 9px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.photo-title {
  font-size: 0.8rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}

.photo-date {
  font-size: 0.67rem;
  font-weight: 700;
  color: var(--text-soft);
}

.photo-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.pending-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.pending-tile {
  position: relative;
  aspect-ratio: 1;
  border-radius: 15px;
  overflow: hidden;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.pending-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.photo-remove {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 10px;
  background: rgba(255, 248, 239, 0.92);
  color: var(--danger);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.12);
}

.add-photo-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 100px;
  padding: 12px;
  border-radius: 17px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--text-faint);
  text-align: center;
}

.viewer-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 220px;
  max-height: 58vh;
  border-radius: 18px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  overflow: hidden;
  touch-action: pan-y;
}

.viewer-image {
  max-width: 100%;
  max-height: 58vh;
  object-fit: contain;
  display: block;
}

.viewer-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 200px;
  padding: 16px;
  text-align: center;
  color: var(--text-faint);
}

.viewer-arrow {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 13px;
  background: rgba(255, 248, 239, 0.9);
  color: var(--tone-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 2px 7px rgba(0, 0, 0, 0.14);
  z-index: 1;
}

.viewer-arrow--left {
  left: 7px;
}

.viewer-arrow--right {
  right: 7px;
}

.viewer-info {
  margin-top: 10px;
  padding: 10px 11px;
  border-radius: 17px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.viewer-desc {
  font-size: 0.84rem;
  line-height: 1.55;
  color: var(--text);
  margin-top: 8px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.center {
  text-align: center;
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
