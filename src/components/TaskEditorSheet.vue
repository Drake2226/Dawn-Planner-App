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

      <label class="field">
        <span class="field-label">Tags</span>
        <input
          v-model.trim="form.tags"
          class="field-input"
          type="text"
          maxlength="200"
          placeholder="work, errands, focus"
          autocomplete="off"
        />
        <span class="field-hint">Separate tags with commas. Case-insensitive duplicates are removed.</span>
      </label>

      <div class="field">
        <span class="field-label">Priority matrix flags</span>
        <div class="row wrap">
          <button
            type="button"
            class="chip"
            :class="{ 'chip--active': form.is_urgent }"
            :aria-pressed="form.is_urgent"
            @click="form.is_urgent = !form.is_urgent"
          >
            Urgent
          </button>
          <button
            type="button"
            class="chip"
            :class="{ 'chip--active': form.is_important }"
            :aria-pressed="form.is_important"
            @click="form.is_important = !form.is_important"
          >
            Important
          </button>
        </div>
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
        <div class="row wrap" style="margin-top: 8px">
          <button type="button" class="chip" @click="setReminderPreset('due')">At due time</button>
          <button type="button" class="chip" @click="setReminderPreset('1h')">1 hour before</button>
          <button type="button" class="chip" @click="setReminderPreset('1d')">1 day before</button>
        </div>
        <span class="field-hint">Uses the start time, or 9:00 AM when no start time is set. A local notification is scheduled on this device.</span>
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

      <LinkedLocationReminderFields
        v-model="locationReminder"
        :saved-locations="locationStore.savedLocations"
      />

      <div class="field" style="margin-bottom: 0">
        <span class="field-label">Subtasks and checklist</span>
        <div v-if="form.subtasks.length" class="stack-sm" style="margin-bottom: 8px">
          <div v-for="(subtask, index) in form.subtasks" :key="subtask.id || `new-${index}`" class="row">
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

  <ConflictWarningDialog
    v-model="conflictDialogOpen"
    :conflicts="pendingConflicts"
    :candidate="pendingCandidate"
    :busy="saving"
    context="task"
    @save-anyway="saveAnyway"
    @adjust="onAdjustConflict"
    @apply-slot="applySlot"
  />
</template>

<script setup>
import { ref, reactive, watch } from 'vue'
import { CircleAlert, X, Plus, Check, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import ConflictWarningDialog from 'src/components/calendar/ConflictWarningDialog.vue'
import LinkedLocationReminderFields from 'src/components/calendar/LinkedLocationReminderFields.vue'
import { CLAY_COLORS, PRIORITIES, TASK_RECURRENCES, TASK_STATUSES } from 'src/utils/constants'
import { todayISO } from 'src/utils/dates'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { getTaskWithSubtasks, previewTaskConflicts, saveTask } from 'src/services/TaskService'
import { listReminders, saveReminder, deleteReminder } from 'src/services/LocationReminderService'
import { getSavedLocation } from 'src/services/SavedLocationService'
import { useLocationRemindersStore } from 'src/stores/locationReminders'
import { useUiStore } from 'src/stores/ui'
import { newTaskKey } from 'src/utils/taskDedupe'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  task: { type: Object, default: null },
  defaultDate: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const locationStore = useLocationRemindersStore()
const ui = useUiStore()
const saving = ref(false)
const error = ref('')
const subtaskDraft = ref('')
const categoryOptions = ref([])
const conflictDialogOpen = ref(false)
const pendingConflicts = ref([])
const pendingCandidate = ref(null)
const linkedReminderOriginal = ref(null)
const locationReminder = ref({ enabled: false, trigger_type: 'arrive', location_id: '', body: '' })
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
    tags: '',
    is_urgent: false,
    is_important: false,
    subtasks: []
  }
}

function fillForm(task = props.task) {
  const base = blankForm()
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
      tags: task.tags || '',
      is_urgent: Boolean(Number(task.is_urgent)),
      is_important: Boolean(Number(task.is_important)),
      subtasks: (task.subtasks || []).map(item => {
        const subtask = {
          title: item.title || '',
          is_done: Boolean(Number(item.is_done))
        }
        if (item.id !== undefined && item.id !== null) subtask.id = item.id
        return subtask
      })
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

function pad(value) {
  return String(value).padStart(2, '0')
}

function formatLocalDateTime(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function setReminderPreset(kind) {
  const date = form.due_date || todayISO()
  const time = form.start_time || '09:00'
  const [hours, minutes] = String(time).split(':').map(Number)
  const base = new Date(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
    Number.isFinite(hours) ? hours : 9,
    Number.isFinite(minutes) ? minutes : 0,
    0,
    0
  )
  if (Number.isNaN(base.getTime())) {
    ui.notify('Choose a valid due date first.', 'error')
    return
  }
  const target = new Date(base.getTime())
  if (kind === '1h') target.setHours(target.getHours() - 1)
  if (kind === '1d') target.setDate(target.getDate() - 1)
  form.reminder_at = formatLocalDateTime(target)
}

function buildCandidate() {
  return {
    item_type: 'task',
    id: props.task?.id ?? null,
    title: form.title || 'Task',
    due_date: form.due_date || todayISO(),
    start_time: form.start_time || '09:00',
    end_time: form.end_time || '',
    priority: form.priority || 'medium',
    status: form.status || 'pending'
  }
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
  if (form.start_time && form.end_time && form.end_time <= form.start_time) {
    error.value = 'End time must be after the start time.'
    return
  }
  if (locationReminder.value.enabled && !locationReminder.value.location_id && !linkedReminderOriginal.value?.id) {
    error.value = 'Choose a saved place for the location reminder, or turn it off.'
    return
  }
  try {
    if (form.start_time) {
      const conflicts = await previewTaskConflicts(form, props.task?.id ?? null)
      if (conflicts.length) {
        pendingConflicts.value = conflicts
        pendingCandidate.value = buildCandidate()
        conflictDialogOpen.value = true
        return
      }
    }
    await performSave(false, cleanSubtasks)
  } catch (err) {
    error.value = err?.message || 'The task could not be saved.'
  }
}

async function performSave(saveAnyway, cleanSubtasks) {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const id = await saveTask(form, {
      id: props.task?.id ?? null,
      subtasks: cleanSubtasks,
      idempotencyKey: props.task ? null : submissionKey,
      saveAnyway
    })
    submissionKey = ''
    await syncLinkedLocationReminder(id)
    conflictDialogOpen.value = false
    emit('saved', id)
    emit('update:modelValue', false)
  } catch (err) {
    conflictDialogOpen.value = false
    error.value = err?.message || 'The task could not be saved.'
  } finally {
    saving.value = false
  }
}

function saveAnyway() {
  const cleanSubtasks = form.subtasks.filter(item => item.title.trim())
  performSave(true, cleanSubtasks)
}

function onAdjustConflict() {
  conflictDialogOpen.value = false
  ui.notify('Adjust the start or end time, then save again.', 'info', 2800)
}

async function applySlot(slot) {
  conflictDialogOpen.value = false
  form.due_date = String(slot.start_at).slice(0, 10)
  form.start_time = String(slot.start_at).slice(11, 16)
  form.end_time = String(slot.end_at).slice(11, 16)
  await submit()
}

async function syncLinkedLocationReminder(taskId) {
  const reminder = locationReminder.value
  const original = linkedReminderOriginal.value
  if (!reminder.enabled) {
    if (original?.id) {
      try {
        await deleteReminder(original.id)
      } catch {
        // best-effort
      }
    }
    return
  }
  try {
    let payload
    if (reminder.location_id) {
      let place = locationStore.savedLocations.find(item => Number(item.id) === Number(reminder.location_id))
      if (!place) place = await getSavedLocation(Number(reminder.location_id))
      if (!place) {
        ui.notify('The task was saved, but the selected saved place could not be found.', 'warning', 3600)
        return
      }
      payload = {
        title: form.title.trim(),
        body: reminder.body || '',
        trigger_type: reminder.trigger_type || 'arrive',
        location_id: place.id,
        location_name: place.name,
        address: place.address || '',
        latitude: place.latitude,
        longitude: place.longitude,
        radius_m: place.radius_m,
        linked_type: 'task',
        linked_id: taskId,
        enabled: true
      }
    } else if (original?.id) {
      payload = {
        title: form.title.trim(),
        body: reminder.body || '',
        trigger_type: reminder.trigger_type || 'arrive',
        linked_type: 'task',
        linked_id: taskId
      }
    } else {
      return
    }
    await saveReminder(payload, original?.id || null)
  } catch (err) {
    ui.notify(err?.message || 'The task was saved, but its location reminder could not be updated.', 'warning', 3800)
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
    conflictDialogOpen.value = false
    pendingConflicts.value = []
    linkedReminderOriginal.value = null
    locationReminder.value = { enabled: false, trigger_type: 'arrive', location_id: '', body: '' }
    submissionKey = newTaskKey()
    const taskId = props.task?.id || null
    const [categoryResult] = await Promise.all([
      listCategories('task').catch(() => [{ id: 'default', name: 'Personal', color: '#FFC9B5' }]),
      locationStore.refresh().catch(() => {})
    ])
    categoryOptions.value = categoryResult
    if (!props.modelValue) return
    if (taskId) {
      // Always load the complete task with subtasks so saving cannot wipe rows
      // that were missing from a lightweight list payload.
      try {
        const full = await getTaskWithSubtasks(taskId)
        if (full && props.modelValue && props.task?.id === taskId) fillForm(full)
      } catch {
        // Fall back to the passed task.
      }
      try {
        const linked = await listReminders({ linkedType: 'task', linkedId: taskId })
        if (linked.length) {
          const reminder = linked[0]
          linkedReminderOriginal.value = reminder
          locationReminder.value = {
            enabled: true,
            trigger_type: reminder.trigger_type || 'arrive',
            location_id: reminder.location_id || '',
            body: reminder.body || ''
          }
        }
      } catch {
        linkedReminderOriginal.value = null
      }
    }
  }
)
</script>

<style scoped>
.spin {
  animation: spin 0.8s linear infinite;
}
</style>
