<template>
  <ClaySheet
    :model-value="modelValue"
    :title="task ? 'Edit task' : 'New task'"
    subtitle="Plan it, set a reminder, and make it happen."
    @update:model-value="onVisible"
  >
    <form id="task-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <label class="field">
        <span class="field-label">Task title</span>
        <input
          v-model.trim="form.title"
          class="field-input"
          type="text"
          maxlength="140"
          placeholder="What needs to get done?"
          autocomplete="off"
        />
      </label>

      <label class="field">
        <span class="field-label">Description</span>
        <textarea
          v-model.trim="form.description"
          class="field-textarea"
          style="min-height: 70px"
          maxlength="600"
          placeholder="Add a little detail (optional)"
        ></textarea>
      </label>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Due date</span>
          <input v-model="form.due_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">Priority</span>
          <select v-model="form.priority" class="field-select">
            <option v-for="item in PRIORITIES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Start time</span>
          <input v-model="form.start_time" class="field-input" type="time" />
        </label>
        <label class="field">
          <span class="field-label">End time</span>
          <input v-model="form.end_time" class="field-input" type="time" />
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="form.category" class="field-select" @change="onCategoryChange">
            <option v-for="item in categoryOptions" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
            <option v-if="form.category && !categoryOptions.some(item => item.name === form.category)" :value="form.category">{{ form.category }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Status</span>
          <select v-model="form.status" class="field-select">
            <option v-for="item in TASK_STATUSES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
      </div>

      <div class="field">
        <span class="field-label">Task color</span>
        <div class="swatch-row">
          <button
            v-for="color in CLAY_COLORS"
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

      <label class="field">
        <span class="field-label">Recurrence</span>
        <select v-model="form.recurrence" class="field-select">
          <option v-for="item in TASK_RECURRENCES" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
        <span v-if="form.recurrence !== 'none'" class="field-hint">
          When you complete this task, the next one is created automatically.
        </span>
      </label>

      <div class="field">
        <span class="field-label">Reminder (optional)</span>
        <div class="row">
          <input v-model="form.reminder_at" class="field-input grow" type="datetime-local" />
          <button
            v-if="form.reminder_at"
            type="button"
            class="icon-btn icon-btn--sm"
            aria-label="Clear reminder"
            @click="form.reminder_at = ''"
          >
            <X :size="16" />
          </button>
        </div>
        <span class="field-hint">A local notification is scheduled on this device.</span>
      </div>

      <label class="field">
        <span class="field-label">Notes</span>
        <textarea
          v-model.trim="form.notes"
          class="field-textarea"
          style="min-height: 70px"
          maxlength="1500"
          placeholder="Extra notes attached to this task"
        ></textarea>
      </label>

      <div class="field" style="margin-bottom: 0">
        <span class="field-label">Subtasks and checklist</span>
        <div v-if="form.subtasks.length" class="stack-sm" style="margin-bottom: 8px">
          <div v-for="(subtask, index) in form.subtasks" :key="index" class="row">
            <button
              type="button"
              class="check check--round"
              role="checkbox"
              :aria-checked="subtask.is_done"
              :aria-label="`Toggle subtask ${subtask.title}`"
              @click="subtask.is_done = !subtask.is_done"
            >
              <Check :size="15" :stroke-width="3" />
            </button>
            <input
              v-model.trim="subtask.title"
              class="field-input grow"
              style="min-height: 42px; padding: 9px 12px"
              type="text"
              maxlength="120"
              aria-label="Subtask title"
            />
            <button
              type="button"
              class="icon-btn icon-btn--sm icon-btn--danger"
              aria-label="Remove subtask"
              @click="form.subtasks.splice(index, 1)"
            >
              <X :size="15" />
            </button>
          </div>
        </div>
        <div class="row">
          <input
            v-model.trim="subtaskDraft"
            class="field-input grow"
            style="min-height: 44px; padding: 10px 13px"
            type="text"
            maxlength="120"
            placeholder="Add a step…"
            @keydown.enter.prevent="addSubtask"
          />
          <button type="button" class="btn btn-soft btn-sm" :disabled="!subtaskDraft" @click="addSubtask">
            <Plus :size="16" /> Add
          </button>
        </div>
      </div>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="task-editor-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : task ? 'Save changes' : 'Add task' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, watch } from 'vue'
import { CircleAlert, X, Plus, Check, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { CLAY_COLORS, PRIORITIES, TASK_RECURRENCES, TASK_STATUSES } from 'src/utils/constants'
import { todayISO } from 'src/utils/dates'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { saveTask } from 'src/services/TaskService'
import { newTaskKey } from 'src/utils/taskDedupe'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  task: { type: Object, default: null },
  defaultDate: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const saving = ref(false)
const error = ref('')
const subtaskDraft = ref('')
const categoryOptions = ref([])
let submissionKey = ''

const form = reactive(blankForm())

function blankForm() {
  return {
    title: '',
    description: '',
    due_date: props.defaultDate || todayISO(),
    start_time: '',
    end_time: '',
    priority: 'medium',
    category: 'Personal',
    color: '#FFC9B5',
    status: 'pending',
    recurrence: 'none',
    reminder_at: '',
    notes: '',
    subtasks: []
  }
}

function fillForm() {
  const base = blankForm()
  const task = props.task
  if (task) {
    Object.assign(base, {
      title: task.title || '',
      description: task.description || '',
      due_date: task.due_date || todayISO(),
      start_time: task.start_time || '',
      end_time: task.end_time || '',
      priority: task.priority || 'medium',
      category: task.category || 'Personal',
      color: task.color || '#FFC9B5',
      status: task.status || 'pending',
      recurrence: Number(task.is_recurring) ? (task.recurrence || 'daily') : 'none',
      reminder_at: task.reminder_at || '',
      notes: task.notes || '',
      subtasks: (task.subtasks || []).map(item => ({
        title: item.title || '',
        is_done: Boolean(Number(item.is_done))
      }))
    })
    if (base.recurrence === 'none' && Number(task.is_recurring)) base.recurrence = 'daily'
  }
  Object.assign(form, base)
}

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

function addSubtask() {
  const title = subtaskDraft.value.trim()
  if (!title) return
  form.subtasks.push({ title, is_done: false })
  subtaskDraft.value = ''
}

function onCategoryChange() {
  const match = categoryOptions.value.find(item => item.name === form.category)
  if (match?.color) form.color = match.color
}

async function submit() {
  if (saving.value) return
  error.value = ''
  if (subtaskDraft.value.trim()) addSubtask()
  const cleanSubtasks = form.subtasks.filter(item => item.title.trim())
  if (!form.title.trim()) {
    error.value = 'Please give your task a title.'
    return
  }
  saving.value = true
  try {
    const id = await saveTask(form, {
      id: props.task?.id ?? null,
      subtasks: cleanSubtasks,
      idempotencyKey: props.task ? null : submissionKey
    })
    submissionKey = ''
    emit('saved', id)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The task could not be saved.'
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
    subtaskDraft.value = ''
    saving.value = false
    submissionKey = newTaskKey()
    try {
      categoryOptions.value = await listCategories('task')
    } catch {
      categoryOptions.value = [{ id: 'default', name: 'Personal', color: '#FFC9B5' }]
    }
  }
)
</script>

<style scoped>
.spin {
  animation: spin 0.8s linear infinite;
}
</style>
