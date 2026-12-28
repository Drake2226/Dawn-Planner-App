<template>
  <ClaySheet
    :model-value="modelValue"
    :title="event ? 'Edit event' : 'New event'"
    :subtitle="event && form.recurrence !== 'none' ? 'Changes apply to the whole repeating series.' : 'Block time for what matters.'"
    @update:model-value="onVisible"
  >
    <form id="event-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <div v-if="existingConflicts.length" class="form-note conflict-note">
        <TriangleAlert :size="17" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          This event overlaps with
          <strong>{{ existingConflictText }}</strong>.
        </span>
      </div>

      <label class="field">
        <span class="field-label">Event title</span>
        <input
          v-model.trim="form.title"
          class="field-input"
          type="text"
          maxlength="140"
          placeholder="What is happening?"
          autocomplete="off"
        />
      </label>

      <div class="switch-row">
        <div class="switch-copy">
          <span class="switch-title">All-day event</span>
          <span class="tiny">No start or end time needed.</span>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          :aria-checked="form.all_day"
          aria-label="All-day event"
          @click="form.all_day = !form.all_day"
        ></button>
      </div>

      <div v-if="form.all_day" class="field-row">
        <label class="field">
          <span class="field-label">Start date</span>
          <input v-model="form.start_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">End date</span>
          <input v-model="form.end_date" class="field-input" type="date" />
        </label>
      </div>

      <template v-else>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Start date</span>
            <input v-model="form.start_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Start time</span>
            <input v-model="form.start_time" class="field-input" type="time" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">End date</span>
            <input v-model="form.end_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">End time</span>
            <input v-model="form.end_time" class="field-input" type="time" />
          </label>
        </div>
      </template>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="form.category" class="field-select" @change="onCategoryChange">
            <option v-for="item in categoryOptions" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
            <option v-if="form.category && !categoryOptions.some(item => item.name === form.category)" :value="form.category">{{ form.category }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Location</span>
          <input v-model.trim="form.location" class="field-input" type="text" maxlength="120" placeholder="Optional" />
        </label>
      </div>

      <div class="field">
        <span class="field-label">Event color</span>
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

      <div class="field-row">
        <label class="field">
          <span class="field-label">Repeat</span>
          <select v-model="form.recurrence" class="field-select">
            <option v-for="item in EVENT_RECURRENCES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Reminder</span>
          <select v-model.number="form.reminder_minutes" class="field-select">
            <option v-for="item in EVENT_REMINDERS" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
      </div>

      <label class="field">
        <span class="field-label">Description and notes</span>
        <textarea
          v-model.trim="form.description"
          class="field-textarea"
          maxlength="1500"
          placeholder="Agenda, address, people to meet…"
        ></textarea>
      </label>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="event-editor-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : event ? 'Save changes' : 'Add event' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { CircleAlert, TriangleAlert, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { CLAY_COLORS, EVENT_RECURRENCES, EVENT_REMINDERS } from 'src/utils/constants'
import { isValidISO, todayISO } from 'src/utils/dates'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { findConflictsForEvent, saveEvent } from 'src/services/EventService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  event: { type: Object, default: null },
  defaultDate: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const saving = ref(false)
const error = ref('')
const categoryOptions = ref([])
const existingConflicts = ref([])
const form = reactive(blankForm())

const existingConflictText = computed(() => {
  const names = [...new Set(existingConflicts.value.map(item => item.title).filter(Boolean))]
  return names.slice(0, 2).join(' and ') + (names.length > 2 ? ` and ${names.length - 2} more` : '')
})

function datePart(value, fallback = todayISO()) {
  const part = String(value || '').slice(0, 10)
  return isValidISO(part) ? part : fallback
}

function timePart(value, fallback) {
  const match = String(value || '').match(/T(\d{2}:\d{2})/)
  return match ? match[1] : fallback
}

function blankForm() {
  const date = isValidISO(props.defaultDate) ? props.defaultDate : todayISO()
  return {
    title: '',
    description: '',
    all_day: false,
    start_date: date,
    end_date: date,
    start_time: '09:00',
    end_time: '10:00',
    category: 'Personal',
    color: '#C9E1FA',
    location: '',
    recurrence: 'none',
    reminder_minutes: 15
  }
}

function fillForm() {
  const base = blankForm()
  const event = props.event
  if (event) {
    const startDate = datePart(event.start_at)
    Object.assign(base, {
      title: event.title || '',
      description: event.description || '',
      all_day: Boolean(Number(event.all_day)),
      start_date: startDate,
      end_date: datePart(event.end_at, startDate),
      start_time: timePart(event.start_at, '09:00'),
      end_time: timePart(event.end_at, '10:00'),
      category: event.category || 'Personal',
      color: event.color || '#C9E1FA',
      location: event.location || '',
      recurrence: EVENT_RECURRENCES.some(item => item.value === event.recurrence) ? event.recurrence : 'none',
      reminder_minutes: Number(event.reminder_minutes ?? 15)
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

async function submit() {
  if (saving.value) return
  error.value = ''
  if (!form.title.trim()) {
    error.value = 'Please give your event a title.'
    return
  }
  if (!form.all_day) {
    if (!form.start_time || !form.end_time) {
      error.value = 'Add a start time and an end time, or turn on all-day.'
      return
    }
    if (form.start_date === form.end_date && form.end_time <= form.start_time) {
      error.value = 'End time must be after the start time.'
      return
    }
  }
  saving.value = true
  try {
    const result = await saveEvent(form, { id: props.event?.id ?? null })
    emit('saved', result)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The event could not be saved.'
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
    existingConflicts.value = []
    try {
      categoryOptions.value = await listCategories('event')
    } catch {
      categoryOptions.value = [{ id: 'default', name: 'Personal', color: '#C9E1FA' }]
    }
    if (props.event) {
      try {
        existingConflicts.value = await findConflictsForEvent(props.event, props.event.id)
      } catch {
        existingConflicts.value = []
      }
    }
  }
)
</script>

<style scoped>
.conflict-note {
  background: rgba(226, 174, 74, 0.18);
  color: var(--warning);
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
