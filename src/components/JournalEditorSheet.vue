<template>
  <ClaySheet
    :model-value="modelValue"
    :title="entry ? 'Edit journal entry' : 'New journal entry'"
    subtitle="A private page that stays on your device."
    @update:model-value="onVisible"
  >
    <form id="journal-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <div class="prompt-box">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--butter); color: var(--tone-ink)">
            <Lightbulb :size="17" />
          </span>
          <div class="grow">
            <p class="eyebrow">Reflection prompt</p>
            <p class="prompt-text">{{ prompt }}</p>
          </div>
        </div>
        <button type="button" class="btn btn-soft btn-sm" style="margin-top: 10px" @click="usePrompt">
          <Plus :size="15" /> Add prompt to entry
        </button>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Date</span>
          <input v-model="form.entry_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="form.category" class="field-select">
            <option v-for="item in categoryOptions" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
          </select>
        </label>
      </div>

      <label class="field">
        <span class="field-label">Title</span>
        <input
          v-model.trim="form.title"
          class="field-input"
          type="text"
          maxlength="160"
          placeholder="Give this page a name"
          autocomplete="off"
        />
      </label>

      <div class="field">
        <span class="field-label">Mood</span>
        <div class="mood-picker">
          <button
            v-for="mood in moodStore.moodOptions"
            :key="mood.value"
            type="button"
            class="mood-chip"
            :class="{ active: form.mood === mood.value }"
            :aria-pressed="form.mood === mood.value"
            @click="form.mood = form.mood === mood.value ? '' : mood.value"
          >
            <span class="mood-emoji">{{ mood.emoji }}</span>
            <span>{{ mood.label }}</span>
          </button>
        </div>
      </div>

      <div v-if="form.mood" class="field">
        <span class="field-label">Mood intensity (optional)</span>
        <div class="intensity-row" role="group" aria-label="Mood intensity">
          <button
            v-for="level in 5"
            :key="level"
            type="button"
            class="intensity-btn"
            :class="{ active: Number(form.mood_intensity) === level }"
            :aria-pressed="Number(form.mood_intensity) === level"
            :aria-label="`Intensity ${level} of 5`"
            @click="form.mood_intensity = Number(form.mood_intensity) === level ? null : level"
          >
            {{ level }}
          </button>
        </div>
      </div>

      <label class="field">
        <span class="field-label">Location (optional)</span>
        <input
          v-model.trim="form.location"
          class="field-input"
          type="text"
          maxlength="200"
          placeholder="Where was this moment?"
          autocomplete="off"
        />
      </label>

      <label class="field">
        <span class="field-label">Tags</span>
        <input
          v-model.trim="form.tags"
          class="field-input"
          type="text"
          maxlength="120"
          placeholder="gratitude, family, calm (separate with commas)"
        />
      </label>

      <div class="field">
        <div class="row-between" style="margin-bottom: 7px">
          <span class="field-label" style="margin: 0">Photos ({{ keptAttachments.length + pendingPhotos.length }})</span>
          <div class="photo-actions">
            <button type="button" class="btn btn-soft btn-sm" :disabled="photoBusy" @click="pickPhotos(false)">
              <ImagePlus :size="15" /> Add photos
            </button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="photoBusy" @click="pickPhotos(true)">
              <Camera :size="15" /> Take photo
            </button>
          </div>
        </div>
        <p v-if="photoBusy" class="tiny">Preparing photos…</p>
        <div v-if="keptAttachments.length || pendingPhotos.length" class="photo-grid">
          <div v-for="photo in keptAttachments" :key="`existing-${photo.id}`" class="photo-tile">
            <img v-if="photo.previewUrl" :src="photo.previewUrl" alt="Attached journal photo" />
            <div v-else class="photo-missing">File missing</div>
            <button type="button" class="photo-remove" :aria-label="`Remove photo ${photo.id}`" @click="markRemoved(photo)">
              <Trash2 :size="13" />
            </button>
          </div>
          <div v-for="(photo, index) in pendingPhotos" :key="`pending-${index}`" class="photo-tile">
            <img :src="photo.previewUrl" alt="New journal photo" />
            <button type="button" class="photo-remove" :aria-label="`Remove new photo ${index + 1}`" @click="pendingPhotos.splice(index, 1)">
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
        <p v-else class="tiny">Photos are compressed and stay on this device. Up to 20 per entry.</p>
      </div>

      <div class="switch-row" style="margin-bottom: 8px">
        <div class="switch-copy">
          <span class="switch-title">Favorite entry</span>
          <span class="tiny">Keep this page close for easy finding.</span>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          :aria-checked="form.is_favorite"
          aria-label="Favorite entry"
          @click="form.is_favorite = !form.is_favorite"
        ></button>
      </div>

      <div class="field" style="margin-bottom: 0">
        <span class="field-label">Your thoughts</span>
        <div class="editor-shell">
          <div class="editor-toolbar" role="toolbar" aria-label="Text formatting">
            <button type="button" class="tool-btn" aria-label="Bold" @mousedown.prevent @click="exec('bold')"><Bold :size="17" /></button>
            <button type="button" class="tool-btn" aria-label="Italic" @mousedown.prevent @click="exec('italic')"><Italic :size="17" /></button>
            <button type="button" class="tool-btn" aria-label="Underline" @mousedown.prevent @click="exec('underline')"><Underline :size="17" /></button>
            <span class="tool-sep"></span>
            <button type="button" class="tool-btn" aria-label="Bulleted list" @mousedown.prevent @click="exec('insertUnorderedList')"><List :size="17" /></button>
            <button type="button" class="tool-btn" aria-label="Numbered list" @mousedown.prevent @click="exec('insertOrderedList')"><ListOrdered :size="17" /></button>
            <button type="button" class="tool-btn" aria-label="Quote" @mousedown.prevent @click="exec('formatBlock', 'blockquote')"><Quote :size="17" /></button>
            <button type="button" class="tool-btn" aria-label="Clear formatting" @mousedown.prevent @click="exec('removeFormat')"><Eraser :size="17" /></button>
          </div>
          <div
            ref="editorEl"
            class="rich-editor"
            contenteditable="true"
            role="textbox"
            aria-multiline="true"
            aria-label="Journal entry content"
            data-placeholder="Write freely… no one else can read this."
            @input="syncFromEditor"
          ></div>
        </div>
      </div>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="journal-editor-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : entry ? 'Save changes' : 'Save entry' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, computed, nextTick, watch } from 'vue'
import {
  CircleAlert, Lightbulb, Plus, Bold, Italic, Underline, List, ListOrdered, Quote, Eraser, LoaderCircle,
  ImagePlus, Camera, Trash2
} from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { JOURNAL_CATEGORIES_FALLBACK } from 'src/utils/constants'
import { todayISO } from 'src/utils/dates'
import { journalPromptFor } from 'src/utils/journal'
import { pickImageFiles } from 'src/utils/files'
import { listCategories } from 'src/database/repositories/categoryRepository'
import * as journalRepo from 'src/database/repositories/journalRepository'
import { saveJournalEntry } from 'src/services/JournalService'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { attachPhotosToEntry, photoDataUrl, removePhotoAttachment } from 'src/services/PhotoJournalService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  entry: { type: Object, default: null },
  defaultDate: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const moodStore = useMoodStore()
const saving = ref(false)
const error = ref('')
const photoBusy = ref(false)
const categoryOptions = ref(JOURNAL_CATEGORIES_FALLBACK.map(name => ({ id: name, name })))
const editorEl = ref(null)
const existingAttachments = ref([])
const removedIds = ref([])
const pendingPhotos = ref([])

const form = reactive(blankForm())
const prompt = computed(() => journalPromptFor(form.entry_date || todayISO()))

const keptAttachments = computed(() =>
  existingAttachments.value.filter(item => !removedIds.value.includes(item.id))
)

function blankForm() {
  return {
    title: '',
    content: '',
    entry_date: props.defaultDate || todayISO(),
    category: 'Daily',
    tags: '',
    mood: '',
    mood_intensity: null,
    location: '',
    is_favorite: false,
    entry_type: 'text'
  }
}

function fillForm() {
  const base = blankForm()
  if (props.entry) {
    Object.assign(base, {
      title: props.entry.title || '',
      content: props.entry.content || '',
      entry_date: props.entry.entry_date || todayISO(),
      category: props.entry.category || 'Daily',
      tags: props.entry.tags || '',
      mood: props.entry.mood || '',
      mood_intensity: props.entry.mood_intensity ?? null,
      location: props.entry.location || '',
      is_favorite: Boolean(Number(props.entry.is_favorite)),
      entry_type: props.entry.entry_type || 'text'
    })
  }
  Object.assign(form, base)
}

function setEditorContent(html) {
  if (editorEl.value) editorEl.value.innerHTML = html || ''
  form.content = html || ''
}

function syncFromEditor() {
  if (editorEl.value) form.content = editorEl.value.innerHTML
}

function exec(command, value = null) {
  if (!editorEl.value) return
  editorEl.value.focus()
  try {
    document.execCommand(command, false, value)
  } catch {
    // Formatting commands depend on the WebView; typing still works.
  }
  syncFromEditor()
}

function usePrompt() {
  if (!editorEl.value) return
  editorEl.value.innerHTML += `<p><em>${prompt.value}</em></p><p><br></p>`
  syncFromEditor()
  editorEl.value.focus()
}

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

function markRemoved(photo) {
  if (!removedIds.value.includes(photo.id)) removedIds.value.push(photo.id)
}

async function pickPhotos(camera) {
  if (photoBusy.value) return
  error.value = ''
  photoBusy.value = true
  try {
    const remaining = 20 - keptAttachments.value.length - pendingPhotos.value.length
    if (remaining <= 0) throw new Error('An entry can hold up to 20 photos.')
    const photos = await pickImageFiles({ multiple: !camera, camera, limit: Math.min(10, remaining) })
    for (const photo of photos) {
      pendingPhotos.value.push({ ...photo, previewUrl: photo.dataUrl })
    }
  } catch (err) {
    error.value = err?.message || 'Those photos could not be added.'
  } finally {
    photoBusy.value = false
  }
}

async function loadExistingAttachments(entryId) {
  existingAttachments.value = []
  removedIds.value = []
  pendingPhotos.value = []
  if (!entryId) return
  try {
    const rows = (await journalRepo.listAttachmentsForEntry(entryId)).filter(row => row.attachment_type === 'photo')
    const withPreviews = []
    for (const row of rows) {
      let previewUrl = ''
      try {
        previewUrl = await photoDataUrl(row, { thumb: true })
      } catch {
        previewUrl = ''
      }
      withPreviews.push({ ...row, previewUrl })
    }
    existingAttachments.value = withPreviews
  } catch {
    existingAttachments.value = []
  }
}

async function submit() {
  if (saving.value) return
  syncFromEditor()
  error.value = ''
  const plain = form.content.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
  const hasPhotos = pendingPhotos.value.length > 0 || keptAttachments.value.length > 0
  if (!form.title.trim() && !plain && !hasPhotos) {
    error.value = 'Write a title or some words before saving.'
    return
  }
  if (!form.title.trim() && hasPhotos) {
    form.title = `Photo memory · ${form.entry_date || todayISO()}`
  }
  if (hasPhotos && ['text', 'photo'].includes(form.entry_type) && (pendingPhotos.value.length || keptAttachments.value.length)) {
    form.entry_type = 'photo'
  }
  saving.value = true
  try {
    const entryId = await saveJournalEntry(form, { id: props.entry?.id ?? null })
    if (pendingPhotos.value.length) {
      await attachPhotosToEntry(entryId, pendingPhotos.value)
    }
    for (const attachmentId of removedIds.value) {
      await removePhotoAttachment(attachmentId)
    }
    emit('saved', entryId)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'Your entry could not be saved.'
  } finally {
    saving.value = false
  }
}

watch(
  () => props.modelValue,
  async open => {
    if (!open) return
    fillForm()
    error.value = ''
    saving.value = false
    photoBusy.value = false
    existingAttachments.value = []
    removedIds.value = []
    pendingPhotos.value = []
    try {
      await Promise.all([
        moodStore.load(),
        (async () => {
          const rows = await listCategories('journal')
          categoryOptions.value = rows.length ? rows : JOURNAL_CATEGORIES_FALLBACK.map(name => ({ id: name, name }))
        })()
      ])
    } catch {
      categoryOptions.value = JOURNAL_CATEGORIES_FALLBACK.map(name => ({ id: name, name }))
    }
    loadExistingAttachments(props.entry?.id)
    await nextTick()
    setEditorContent(form.content)
  }
)
</script>

<style scoped>
.prompt-box {
  background: var(--surface-muted);
  border-radius: 18px;
  padding: 12px 13px;
  margin-bottom: 14px;
  box-shadow: var(--clay-inset);
}

.prompt-text {
  font-size: 0.87rem;
  font-weight: 700;
  line-height: 1.4;
  color: var(--text);
  margin-top: 2px;
}

.mood-picker {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 7px;
}

.mood-chip {
  border: 0;
  background: var(--input-bg);
  border-radius: 15px;
  padding: 8px 4px 7px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--text-soft);
  cursor: pointer;
  box-shadow: var(--clay-inset);
  transition: transform 0.12s ease, background 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
}

.mood-chip:active {
  transform: scale(0.95);
}

.mood-chip.active {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay), 3px 4px 9px rgba(169, 120, 98, 0.18);
}

.mood-emoji {
  font-size: 1.25rem;
  line-height: 1.1;
}

.intensity-row {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 7px;
}

.intensity-btn {
  min-height: 40px;
  border: 0;
  border-radius: 13px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
  font: inherit;
  font-weight: 800;
  cursor: pointer;
}

.intensity-btn.active {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay);
}

.photo-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.photo-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.photo-tile {
  position: relative;
  aspect-ratio: 1;
  border-radius: 15px;
  overflow: hidden;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.photo-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.photo-missing {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 6px;
  font-size: 0.64rem;
  font-weight: 800;
  color: var(--text-faint);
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

.editor-shell {
  border-radius: 18px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  overflow: hidden;
}

.editor-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 7px 8px;
  border-bottom: 1px solid var(--border-soft);
}

.tool-btn {
  width: 34px;
  height: 32px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--text-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.tool-btn:active {
  background: var(--surface-muted);
  color: var(--text);
}

.tool-sep {
  width: 1px;
  height: 18px;
  background: var(--border-soft);
  margin: 0 2px;
}

.rich-editor {
  min-height: 190px;
  max-height: 46vh;
  overflow-y: auto;
  padding: 12px 14px;
  font-size: 0.95rem;
  line-height: 1.6;
  color: var(--text);
  outline: none;
}

.rich-editor:empty::before {
  content: attr(data-placeholder);
  color: var(--text-faint);
  font-weight: 500;
  pointer-events: none;
}

.rich-editor :deep(p) {
  margin: 0 0 8px;
}

.rich-editor :deep(blockquote) {
  margin: 6px 0;
  padding: 4px 12px;
  border-left: 4px solid var(--clay);
  color: var(--text-soft);
  border-radius: 4px;
}

.rich-editor :deep(ul),
.rich-editor :deep(ol) {
  margin: 4px 0 8px;
  padding-left: 22px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
