<template>
  <ClaySheet
    :model-value="modelValue"
    :title="goal ? 'Edit goal' : 'New goal'"
    subtitle="Dream it, then give it a date."
    @update:model-value="onVisible"
  >
    <form id="goal-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <label class="field">
        <span class="field-label">Goal title</span>
        <input v-model.trim="form.title" class="field-input" type="text" maxlength="140" placeholder="What do you want to achieve?" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">Description</span>
        <textarea v-model.trim="form.description" class="field-textarea" style="min-height: 76px" maxlength="2000" placeholder="Describe the goal and why it matters to you"></textarea>
      </label>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="form.category" class="field-select" @change="onCategoryChange">
            <option v-for="item in categoryOptions" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Goal type</span>
          <select v-model="form.goal_type" class="field-select">
            <option value="short">Short-term</option>
            <option value="long">Long-term</option>
          </select>
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Target date</span>
          <input v-model="form.target_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">Status</span>
          <select v-model="form.status" class="field-select">
            <option value="active">Active</option>
            <option value="completed">Completed</option>
          </select>
        </label>
      </div>

      <div class="field">
        <span class="field-label">Goal color</span>
        <div class="swatch-row">
          <button
            v-for="color in GOAL_COLORS"
            :key="color"
            type="button"
            class="swatch"
            :class="{ active: form.color === color }"
            :style="{ background: color }"
            :aria-label="`Use color ${color}`"
            :aria-pressed="form.color === color"
            @click="form.color = color"
          ></button>
        </div>
      </div>

      <div class="field">
        <span class="field-label">Vision image (optional)</span>
        <div v-if="form.image" class="vision-preview">
          <img :src="form.image" alt="Goal vision preview" />
          <div class="vision-actions">
            <button type="button" class="btn btn-soft btn-sm" :disabled="uploading" @click="chooseImage">
              <ImagePlus :size="15" /> Change
            </button>
            <button type="button" class="btn btn-ghost btn-sm" @click="form.image = ''">Remove</button>
          </div>
        </div>
        <button v-else type="button" class="vision-empty" :disabled="uploading" @click="chooseImage">
          <ImagePlus :size="24" />
          <span>{{ uploading ? 'Preparing image…' : 'Add a vision board image' }}</span>
          <small>Saved inside your local database.</small>
        </button>
      </div>

      <div class="field">
        <div class="row-between">
          <span class="field-label">Progress</span>
          <span class="badge badge--pastel">{{ displayProgress }}%</span>
        </div>
        <template v-if="hasMilestones">
          <p class="form-note" style="margin-bottom: 0">
            <ListChecks :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span>Progress is calculated from this goal's milestones. Open the goal to check them off.</span>
          </p>
        </template>
        <template v-else>
          <input v-model.number="form.progress" class="range" type="range" min="0" max="100" step="5" aria-label="Goal progress" />
          <div class="row-between tiny"><span>Just starting</span><span>Halfway there</span><span>Achieved</span></div>
        </template>
      </div>

      <div class="field" style="margin-bottom: 0">
        <span class="field-label">Reminder (optional)</span>
        <div class="row">
          <input v-model="form.reminder_at" class="field-input grow" type="datetime-local" />
          <button
            v-if="form.reminder_at"
            type="button"
            class="icon-btn icon-btn--sm"
            aria-label="Clear goal reminder"
            @click="form.reminder_at = ''"
          >
            <X :size="16" />
          </button>
        </div>
        <span class="field-hint">A gentle local notification nudges you toward this goal.</span>
      </div>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="goal-editor-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : goal ? 'Save changes' : 'Create goal' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { CircleAlert, X, ImagePlus, ListChecks, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { GOAL_COLORS } from 'src/utils/constants'
import { pickImageFile } from 'src/utils/files'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { saveGoal } from 'src/services/GoalService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  goal: { type: Object, default: null }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const saving = ref(false)
const uploading = ref(false)
const error = ref('')
const categoryOptions = ref([{ id: 'default', name: 'Personal', color: '#FFC9B5' }])
const form = reactive(blankForm())

const hasMilestones = computed(() => Boolean(props.goal?.milestones?.length))
const displayProgress = computed(() => {
  if (!hasMilestones.value) return Math.round(Number(form.progress) || 0)
  const list = props.goal?.milestones || []
  const done = list.filter(item => Number(item.is_done) === 1).length
  return list.length ? Math.round((done / list.length) * 100) : 0
})

function blankForm() {
  return {
    title: '',
    description: '',
    category: 'Personal',
    goal_type: 'short',
    target_date: '',
    progress: 0,
    status: 'active',
    image: '',
    color: '#DCD2FF',
    reminder_at: ''
  }
}

function fillForm() {
  const base = blankForm()
  const goal = props.goal
  if (goal) {
    Object.assign(base, {
      title: goal.title || '',
      description: goal.description || '',
      category: goal.category || 'Personal',
      goal_type: goal.goal_type === 'long' ? 'long' : 'short',
      target_date: goal.target_date || '',
      progress: Number(goal.progress) || 0,
      status: goal.status === 'archived' ? 'active' : (goal.status || 'active'),
      image: goal.image || '',
      color: goal.color || '#DCD2FF',
      reminder_at: goal.reminder_at || ''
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

function onCategoryChange() {
  const match = categoryOptions.value.find(item => item.name === form.category)
  if (match?.color) form.color = match.color
}

async function chooseImage() {
  if (uploading.value) return
  error.value = ''
  uploading.value = true
  try {
    const dataUrl = await pickImageFile(1000)
    if (dataUrl) form.image = dataUrl
  } catch (err) {
    error.value = err?.message || 'The image could not be loaded.'
  } finally {
    uploading.value = false
  }
}

async function submit() {
  if (saving.value) return
  error.value = ''
  if (!form.title.trim()) {
    error.value = 'Please give your goal a title.'
    return
  }
  saving.value = true
  try {
    const id = await saveGoal(form, { id: props.goal?.id ?? null })
    emit('saved', id)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The goal could not be saved.'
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
      const rows = await listCategories('goal')
      if (rows.length) categoryOptions.value = rows
    } catch {
      // Keep the default category.
    }
  }
)
</script>

<style scoped>
.vision-preview {
  position: relative;
  border-radius: 20px;
  overflow: hidden;
  background: var(--surface-muted);
  min-height: 140px;
}

.vision-preview img {
  width: 100%;
  max-height: 220px;
  object-fit: cover;
  display: block;
}

.vision-actions {
  display: flex;
  gap: 8px;
  padding: 10px;
}

.vision-empty {
  width: 100%;
  border: 0;
  border-radius: 20px;
  background: var(--input-bg);
  color: var(--text-soft);
  box-shadow: var(--clay-inset);
  padding: 20px 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  font-weight: 800;
  font-size: 0.86rem;
  cursor: pointer;
}

.vision-empty small {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-faint);
}

.range {
  width: 100%;
  accent-color: var(--clay);
  height: 28px;
  cursor: pointer;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
