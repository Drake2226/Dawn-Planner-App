<template>
  <ClaySheet
    :model-value="modelValue"
    :title="event ? 'Edit event' : 'New event'"
    :subtitle="event && form.recurrence !== 'none' ? 'Changes apply to the whole repeating series.' : 'Block time for what matters.'"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <p v-if="isReadOnly" class="form-note">
      <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
      <span>This event belongs to a read-only calendar and can only be viewed here.</span>
    </p>

    <form id="event-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <fieldset class="plain-fieldset" :disabled="isReadOnly">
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

        <label class="field">
          <span class="field-label">Calendar</span>
          <select v-model="form.destination_calendar_id" class="field-select">
            <option v-for="option in destinationOptions" :key="option.value" :value="option.value" :disabled="option.disabled">
              {{ option.label }}
            </option>
          </select>
          <span class="field-hint">Choose Dawn Planner for an offline local event, or a writable connected calendar to synchronize it.</span>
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
              <input ref="startTimeEl" v-model="form.start_time" class="field-input" type="time" />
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

        <LinkedLocationReminderFields
          v-if="!isReadOnly"
          v-model="locationReminder"
          :saved-locations="locationStore.savedLocations"
        />
      </fieldset>
    </form>

    <template #footer>
      <template v-if="deleteConfirm">
        <span class="tiny grow delete-copy">
          Delete this event?
          <template v-if="isExternal"> It will also be removed from the connected calendar when synced.</template>
        </span>
        <button type="button" class="btn btn-ghost" :disabled="saving" @click="deleteConfirm = false">Keep</button>
        <button type="button" class="btn btn-danger" :disabled="saving" @click="confirmDelete">
          <LoaderCircle v-if="saving" :size="16" class="spin" />
          Delete
        </button>
      </template>
      <template v-else>
        <button type="button" class="btn btn-ghost" :disabled="saving" @click="close">Cancel</button>
        <button v-if="event && !isReadOnly" type="button" class="btn btn-ghost" :disabled="saving" @click="deleteConfirm = true">
          <Trash2 :size="15" /> Delete
        </button>
        <button v-if="!isReadOnly" type="submit" form="event-editor-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : event ? 'Save changes' : 'Add event' }}
        </button>
      </template>
    </template>
  </ClaySheet>

  <ConflictWarningDialog
    v-model="conflictDialogOpen"
    :conflicts="pendingConflicts"
    :candidate="pendingCandidate"
    :busy="saving"
    context="event"
    @save-anyway="saveAnyway"
    @adjust="onAdjustConflict"
    @apply-slot="applySlot"
  />
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { CircleAlert, Info, LoaderCircle, Trash2 } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import ConflictWarningDialog from 'src/components/calendar/ConflictWarningDialog.vue'
import LinkedLocationReminderFields from 'src/components/calendar/LinkedLocationReminderFields.vue'
import { CLAY_COLORS, EVENT_RECURRENCES, EVENT_REMINDERS } from 'src/utils/constants'
import { isValidISO, todayISO } from 'src/utils/dates'
import { listCategories } from 'src/database/repositories/categoryRepository'
import {
  previewEventConflicts,
  saveEvent,
  deleteEventById
} from 'src/services/EventService'
import { listReminders, saveReminder, deleteReminder } from 'src/services/LocationReminderService'
import { getSavedLocation } from 'src/services/SavedLocationService'
import { useCalendarIntegrationStore } from 'src/stores/calendarIntegration'
import { useLocationRemindersStore } from 'src/stores/locationReminders'
import { useUiStore } from 'src/stores/ui'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  event: { type: Object, default: null },
  defaultDate: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'saved', 'deleted'])

const integration = useCalendarIntegrationStore()
const locationStore = useLocationRemindersStore()
const ui = useUiStore()

const saving = ref(false)
const error = ref('')
const categoryOptions = ref([])
const deleteConfirm = ref(false)
const startTimeEl = ref(null)
const conflictDialogOpen = ref(false)
const pendingConflicts = ref([])
const pendingCandidate = ref(null)
const linkedReminderOriginal = ref(null)
const locationReminder = ref({ enabled: false, trigger_type: 'arrive', location_id: '', body: '' })
const form = reactive(blankForm())

const isReadOnly = computed(() => Boolean(props.event && Number(props.event.is_read_only)))
const isExternal = computed(() => Boolean(props.event && props.event.source && props.event.source !== 'local'))

const destinationOptions = computed(() => {
  const options = [{ value: '', label: 'Dawn Planner (local, works offline)' }]
  const writable = integration.writableCalendars
  for (const calendar of writable) {
    options.push({
      value: String(calendar.id),
      label: `${calendar.name} · ${providerLabel(calendar.account_provider)}`
    })
  }
  const existingCalendarId = props.event?.external_calendar_id ? String(props.event.external_calendar_id) : ''
  if (existingCalendarId && !options.some(option => option.value === existingCalendarId)) {
    const calendar = integration.calendars.find(item => String(item.id) === existingCalendarId)
    options.push({
      value: existingCalendarId,
      label: `${calendar?.name || 'Connected calendar'} (read-only)`,
      disabled: true
    })
  }
  return options
})

function providerLabel(provider) {
  if (provider === 'google') return 'Google Calendar'
  if (provider === 'microsoft') return 'Outlook Calendar'
  if (provider === 'apple') return 'Apple Calendar feed'
  if (provider === 'ics') return 'ICS calendar'
  return provider || 'External calendar'
}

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
    reminder_minutes: 15,
    timezone: '',
    destination_calendar_id: ''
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
      reminder_minutes: Number(event.reminder_minutes ?? 15),
      timezone: event.timezone || '',
      destination_calendar_id: event.external_calendar_id ? String(event.external_calendar_id) : ''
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

function buildCandidate() {
  const allDay = Boolean(form.all_day)
  const startDate = form.start_date || todayISO()
  const endDate = form.end_date || startDate
  return {
    item_type: 'event',
    id: props.event?.id ?? null,
    title: form.title || 'Event',
    start_at: allDay ? `${startDate}T00:00` : `${startDate}T${form.start_time || '09:00'}`,
    end_at: allDay ? `${endDate}T23:59` : `${endDate}T${form.end_time || '10:00'}`,
    all_day: allDay ? 1 : 0,
    source: form.destination_calendar_id ? 'external' : 'local',
    external_calendar_id: form.destination_calendar_id ? Number(form.destination_calendar_id) : null
  }
}

async function submit() {
  if (saving.value || isReadOnly.value) return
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
  if (form.end_date < form.start_date) {
    error.value = 'The end date cannot be before the start date.'
    return
  }
  if (locationReminder.value.enabled && !locationReminder.value.location_id && !linkedReminderOriginal.value?.id) {
    error.value = 'Choose a saved place for the location reminder, or turn it off.'
    return
  }
  try {
    const conflicts = await previewEventConflicts(form, props.event?.id ?? null)
    if (conflicts.length) {
      pendingConflicts.value = conflicts
      pendingCandidate.value = buildCandidate()
      conflictDialogOpen.value = true
      return
    }
    await performSave(false)
  } catch (err) {
    error.value = err?.message || 'The event could not be saved.'
  }
}

async function performSave(saveAnyway) {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const result = await saveEvent(form, { id: props.event?.id ?? null, saveAnyway })
    await syncLinkedLocationReminder(result.id)
    conflictDialogOpen.value = false
    emit('saved', result)
    emit('update:modelValue', false)
  } catch (err) {
    conflictDialogOpen.value = false
    error.value = err?.message || 'The event could not be saved.'
  } finally {
    saving.value = false
  }
}

function saveAnyway() {
  performSave(true)
}

function onAdjustConflict() {
  conflictDialogOpen.value = false
  nextTick(() => {
    try {
      startTimeEl.value?.focus()
    } catch {
      // Focus is best-effort.
    }
    ui.notify('Adjust the time, then save again.', 'info', 2800)
  })
}

async function applySlot(slot) {
  conflictDialogOpen.value = false
  form.all_day = false
  form.start_date = String(slot.start_at).slice(0, 10)
  form.start_time = String(slot.start_at).slice(11, 16)
  form.end_date = String(slot.end_at).slice(0, 10)
  form.end_time = String(slot.end_at).slice(11, 16)
  await submit()
}

async function syncLinkedLocationReminder(eventId) {
  const reminder = locationReminder.value
  const original = linkedReminderOriginal.value
  if (!reminder.enabled) {
    if (original?.id) {
      try {
        await deleteReminder(original.id)
      } catch {
        // Removing the linked reminder is best-effort.
      }
    }
    return
  }
  let payload
  if (reminder.location_id) {
    let place = locationStore.savedLocations.find(item => Number(item.id) === Number(reminder.location_id))
    if (!place) {
      try {
        place = await getSavedLocation(Number(reminder.location_id))
      } catch {
        place = null
      }
    }
    if (!place) {
      ui.notify('The event was saved, but the selected saved place could not be found. Edit the event to choose another place.', 'warning', 4200)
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
      linked_type: 'event',
      linked_id: eventId,
      enabled: true
    }
  } else if (original?.id) {
    payload = {
      title: form.title.trim(),
      body: reminder.body || '',
      trigger_type: reminder.trigger_type || 'arrive',
      linked_type: 'event',
      linked_id: eventId
    }
  } else {
    return
  }
  try {
    await saveReminder(payload, original?.id || null)
  } catch (err) {
    ui.notify(err?.message || 'The event was saved, but its location reminder could not be updated.', 'warning', 4200)
  }
}

async function confirmDelete() {
  if (!props.event?.id || saving.value) return
  saving.value = true
  error.value = ''
  try {
    await deleteEventById(props.event.id)
    const original = linkedReminderOriginal.value
    if (original?.id) {
      try {
        await deleteReminder(original.id)
      } catch {
        // Best-effort cleanup of the linked reminder.
      }
    }
    deleteConfirm.value = false
    emit('deleted', props.event.id)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The event could not be deleted.'
    deleteConfirm.value = false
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
    deleteConfirm.value = false
    conflictDialogOpen.value = false
    pendingConflicts.value = []
    linkedReminderOriginal.value = null
    locationReminder.value = { enabled: false, trigger_type: 'arrive', location_id: '', body: '' }
    try {
      categoryOptions.value = await listCategories('event')
    } catch {
      categoryOptions.value = [{ id: 'default', name: 'Personal', color: '#C9E1FA' }]
    }
    try {
      await Promise.all([
        integration.refresh(),
        locationStore.refresh()
      ])
    } catch {
      // Integration/location data may not be loaded yet; local events still work.
    }
    if (props.event?.id) {
      try {
        const linked = await listReminders({ linkedType: 'event', linkedId: props.event.id })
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
.plain-fieldset {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}

.delete-copy {
  flex: 1 1 160px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
