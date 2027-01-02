<template>
  <ClaySheet
    :model-value="modelValue"
    title="Task categories"
    subtitle="Organize your tasks. Renaming updates existing tasks; deleting moves them to Personal."
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <p v-if="error" class="form-error" role="alert">
      <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
      <span>{{ error }}</span>
    </p>

    <div v-if="loading" class="category-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading categories…</p>
    </div>

    <div v-else class="stack-sm">
      <div v-for="category in categories" :key="category.id" class="category-row">
        <span class="category-dot" :style="{ background: category.color || '#FFC9B5' }"></span>
        <input
          v-model.trim="drafts[category.id]"
          class="field-input grow"
          type="text"
          maxlength="40"
          :aria-label="`Rename ${category.name}`"
          @keydown.enter.prevent="rename(category)"
        />
        <button
          type="button"
          class="btn btn-soft btn-sm"
          :disabled="busy || !drafts[category.id] || drafts[category.id] === category.name"
          @click="rename(category)"
        >
          Save
        </button>
        <button
          v-if="!Number(category.is_default)"
          type="button"
          class="icon-btn icon-btn--sm icon-btn--danger"
          :aria-label="`Delete ${category.name}`"
          :disabled="busy"
          @click="remove(category)"
        >
          <Trash2 :size="15" />
        </button>
      </div>

      <div class="category-add">
        <p class="field-label" style="margin-bottom: 4px">Add a category</p>
        <div class="row">
          <input
            v-model.trim="newName"
            class="field-input grow"
            type="text"
            maxlength="40"
            placeholder="Category name"
            @keydown.enter.prevent="create"
          />
          <button type="button" class="btn btn-primary btn-sm" :disabled="busy || !newName" @click="create">
            <Plus :size="15" /> Add
          </button>
        </div>
        <div class="swatch-row" style="margin-top: 8px">
          <button
            v-for="color in CLAY_COLORS"
            :key="color"
            type="button"
            class="swatch"
            :class="{ active: newColor === color }"
            :style="{ background: color }"
            :aria-label="`Use color ${color}`"
            :aria-pressed="newColor === color"
            @click="newColor = color"
          ></button>
        </div>
      </div>
    </div>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, watch } from 'vue'
import { CircleAlert, Trash2, Plus } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { CLAY_COLORS } from 'src/utils/constants'
import {
  createTaskCategory,
  deleteTaskCategory,
  listTaskCategories,
  renameTaskCategory
} from 'src/services/TaskCategoryService'

const props = defineProps({
  modelValue: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'changed'])

const categories = ref([])
const drafts = reactive({})
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const newName = ref('')
const newColor = ref(CLAY_COLORS[0])

async function load() {
  loading.value = true
  error.value = ''
  try {
    categories.value = await listTaskCategories()
    for (const key of Object.keys(drafts)) delete drafts[key]
    for (const category of categories.value) drafts[category.id] = category.name
  } catch (err) {
    error.value = err?.message || 'Categories could not be loaded.'
  } finally {
    loading.value = false
  }
}

async function run(action) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await action()
    await load()
    emit('changed')
  } catch (err) {
    error.value = err?.message || 'That change could not be saved.'
  } finally {
    busy.value = false
  }
}

function rename(category) {
  const name = String(drafts[category.id] || '').trim()
  if (!name || name === category.name) return
  return run(() => renameTaskCategory(category.id, { name }))
}

function remove(category) {
  return run(() => deleteTaskCategory(category.id))
}

function create() {
  const name = String(newName.value || '').trim()
  if (!name) return
  return run(async () => {
    await createTaskCategory({ name, color: newColor.value })
    newName.value = ''
  })
}

watch(
  () => props.modelValue,
  open => {
    if (open) load()
  }
)
</script>

<style scoped>
.category-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.category-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  flex-shrink: 0;
  box-shadow: var(--clay-inset);
}

.category-add {
  margin-top: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--line, rgba(0, 0, 0, 0.08));
}

.category-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 24px 0;
}

.swatch-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.swatch {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 0;
  box-shadow: var(--clay-raised);
  cursor: pointer;
  padding: 0;
}

.swatch.active {
  box-shadow: 0 0 0 2px var(--surface-strong), 0 0 0 4px var(--clay);
}
</style>
