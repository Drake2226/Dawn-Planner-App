<template>
  <ClaySheet
    :model-value="modelValue"
    :title="book ? 'Edit book' : 'Add a book'"
    subtitle="Your little shelf, kept offline."
    @update:model-value="onVisible"
  >
    <form id="book-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <div class="cover-row">
        <div class="cover-preview">
          <img v-if="form.cover" :src="form.cover" alt="Book cover preview" />
          <div v-else class="cover-placeholder">
            <BookOpen :size="28" />
            <span>No cover</span>
          </div>
        </div>
        <div class="stack-sm grow">
          <p class="strong">{{ form.title || 'Your next read' }}</p>
          <p class="tiny">{{ form.author || 'Author name' }}</p>
          <div class="wrap" style="margin-top: 4px">
            <button type="button" class="btn btn-soft btn-sm" :disabled="uploading" @click="chooseCover">
              <ImagePlus :size="15" /> {{ form.cover ? 'Change cover' : 'Upload cover' }}
            </button>
            <button v-if="form.cover" type="button" class="btn btn-ghost btn-sm" @click="form.cover = ''">
              Remove
            </button>
          </div>
          <p class="tiny">Cover images are resized and stored only on this device.</p>
        </div>
      </div>

      <label class="field">
        <span class="field-label">Book title</span>
        <input v-model.trim="form.title" class="field-input" type="text" maxlength="180" placeholder="Title of the book" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">Author</span>
        <input v-model.trim="form.author" class="field-input" type="text" maxlength="140" placeholder="Who wrote it?" autocomplete="off" />
      </label>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Total pages</span>
          <input v-model.number="form.total_pages" class="field-input" type="number" inputmode="numeric" min="0" step="1" placeholder="0" />
        </label>
        <label class="field">
          <span class="field-label">Current page</span>
          <input v-model.number="form.current_page" class="field-input" type="number" inputmode="numeric" min="0" :max="form.total_pages || undefined" step="1" placeholder="0" />
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Status</span>
          <select v-model="form.status" class="field-select">
            <option v-for="item in BOOK_STATUSES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Shelf</span>
          <select v-model="form.shelf" class="field-select">
            <option v-for="shelf in shelfOptions" :key="shelf" :value="shelf">{{ shelf }}</option>
          </select>
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Started on</span>
          <input v-model="form.start_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">Finished on</span>
          <input v-model="form.completion_date" class="field-input" type="date" :disabled="form.status !== 'completed'" />
        </label>
      </div>

      <label class="field">
        <span class="field-label">Personal notes</span>
        <textarea v-model.trim="form.notes" class="field-textarea" maxlength="2500" placeholder="Favorite quotes, ideas, how this book made you feel…"></textarea>
      </label>

      <div class="switch-row" style="margin-bottom: 0">
        <div class="switch-copy">
          <span class="switch-title">Favorite book</span>
          <span class="tiny">Show a little heart on your shelf.</span>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          :aria-checked="form.is_favorite"
          aria-label="Favorite book"
          @click="form.is_favorite = !form.is_favorite"
        ></button>
      </div>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="book-editor-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : book ? 'Save changes' : 'Add to shelf' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { CircleAlert, ImagePlus, BookOpen, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { BOOK_SHELVES, BOOK_STATUSES } from 'src/utils/constants'
import { pickImageFile } from 'src/utils/files'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { saveBook } from 'src/services/ReadingService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  book: { type: Object, default: null }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const saving = ref(false)
const uploading = ref(false)
const error = ref('')
const loadedShelves = ref([])
const shelfOptions = computed(() => {
  const names = loadedShelves.value.length ? loadedShelves.value : BOOK_SHELVES
  const list = [...new Set([...names, 'Uncategorized'])]
  if (form.shelf && !list.includes(form.shelf)) list.push(form.shelf)
  return list
})
const form = reactive(blankForm())

function blankForm() {
  return {
    title: '',
    author: '',
    cover: '',
    total_pages: '',
    current_page: '',
    status: 'want_to_read',
    shelf: 'Uncategorized',
    start_date: '',
    completion_date: '',
    notes: '',
    is_favorite: false
  }
}

function fillForm() {
  const base = blankForm()
  const book = props.book
  if (book) {
    Object.assign(base, {
      title: book.title || '',
      author: book.author || '',
      cover: book.cover || '',
      total_pages: Number(book.total_pages) || '',
      current_page: Number(book.current_page) || '',
      status: book.status || 'want_to_read',
      shelf: book.shelf || 'Uncategorized',
      start_date: book.start_date || '',
      completion_date: book.completion_date || '',
      notes: book.notes || '',
      is_favorite: Boolean(Number(book.is_favorite))
    })
  }
  Object.assign(form, base)
}

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

async function chooseCover() {
  if (uploading.value) return
  error.value = ''
  uploading.value = true
  try {
    const dataUrl = await pickImageFile(700)
    if (dataUrl) form.cover = dataUrl
  } catch (err) {
    error.value = err?.message || 'The cover image could not be loaded.'
  } finally {
    uploading.value = false
  }
}

async function submit() {
  if (saving.value) return
  error.value = ''
  if (!form.title.trim()) {
    error.value = 'Please add the book title.'
    return
  }
  const total = Number(form.total_pages) || 0
  const current = Number(form.current_page) || 0
  if (total < 0 || current < 0) {
    error.value = 'Page numbers cannot be negative.'
    return
  }
  if (total === 0 && current > 0) {
    error.value = 'Add the total page count so progress can be calculated.'
    return
  }
  if (total > 0 && current > total) {
    error.value = 'Current page cannot be more than the total pages.'
    return
  }
  saving.value = true
  try {
    const id = await saveBook(
      {
        ...form,
        total_pages: total,
        current_page: current
      },
      { id: props.book?.id ?? null }
    )
    emit('saved', id)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The book could not be saved.'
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
    uploading.value = false
    try {
      const rows = await listCategories('book')
      loadedShelves.value = rows.map(row => row.name)
    } catch {
      loadedShelves.value = []
    }
  }
)
</script>

<style scoped>
.cover-row {
  display: flex;
  gap: 14px;
  align-items: center;
  margin-bottom: 16px;
}

.cover-preview {
  width: 94px;
  height: 132px;
  border-radius: 18px;
  overflow: hidden;
  flex-shrink: 0;
  background: linear-gradient(145deg, var(--lavender), var(--sky));
  box-shadow: 5px 6px 14px rgba(169, 120, 98, 0.22), -3px -3px 9px rgba(255, 255, 255, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
}

.cover-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.cover-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  color: var(--tone-ink-soft);
  font-size: 0.68rem;
  font-weight: 800;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
