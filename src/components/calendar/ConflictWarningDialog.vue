<template>
  <ClaySheet
    :model-value="modelValue"
    :title="title"
    :subtitle="subtitle"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="stack-sm">
      <p class="form-note conflict-note">
        <TriangleAlert :size="17" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          {{ conflictSummaryLine }}
        </span>
      </p>
      <p class="tiny">
        Nothing has been changed yet. Review each overlap below, adjust the time, pick an open slot, or save anyway.
      </p>

      <div class="conflict-list">
        <div v-for="(conflict, index) in conflicts" :key="conflict.fingerprint || index" class="conflict-card">
          <div class="conflict-head">
            <span class="severity-chip" :class="`severity-chip--${conflict.severity}`">
              {{ severityLabel(conflict.severity) }}
            </span>
            <span class="tiny">{{ dateLabel(conflict.start_at) }}</span>
          </div>
          <p class="conflict-title">
            {{ conflict.primary_title || 'New item' }} <span class="muted">overlaps</span> {{ conflict.secondary_title }}
          </p>
          <p class="conflict-meta">
            <Clock :size="13" />
            <span>{{ timeRange(conflict) }} · {{ overlapText(conflict) }}</span>
          </p>
          <p class="conflict-meta">
            <CalendarDays :size="13" />
            <span>{{ sourceLabel(conflict.primary_source) }} / {{ sourceLabel(conflict.secondary_source) }}</span>
          </p>
          <p class="conflict-explain">{{ conflict.explanation }}</p>
        </div>
      </div>

      <div v-if="showSlots" class="slots-panel">
        <p class="field-label" style="margin-bottom: 6px">Available times</p>
        <AvailableSlotsList
          :slots="slots"
          :loading="loadingSlots"
          :error="slotError"
          @select="onPickSlot"
        />
        <p class="tiny" style="margin-top: 6px">Choosing a slot only updates this form — existing events are never moved automatically.</p>
      </div>
    </div>

    <template #footer>
      <div class="conflict-actions">
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="cancel">Cancel</button>
        <button type="button" class="btn btn-soft" :disabled="busy" @click="onAdjust">Adjust time</button>
        <button type="button" class="btn btn-soft" :disabled="busy || loadingSlots" @click="findTimes">
          <LoaderCircle v-if="loadingSlots" :size="15" class="spin" />
          <Clock v-else :size="15" />
          Find available time
        </button>
        <button type="button" class="btn btn-primary" :disabled="busy" @click="$emit('save-anyway')">
          <TriangleAlert :size="15" />
          {{ busy ? 'Saving…' : 'Save anyway' }}
        </button>
      </div>
    </template>
  </ClaySheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { CalendarDays, CircleAlert, Clock, Info, LoaderCircle, TriangleAlert } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import AvailableSlotsList from 'src/components/calendar/AvailableSlotsList.vue'
import { suggestSlots } from 'src/services/ConflictService'
import { formatLongDate, formatShortDate } from 'src/utils/dates'
import { formatTimeLabel } from 'src/utils/calendar/time'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  conflicts: { type: Array, default: () => [] },
  candidate: { type: Object, default: null },
  busy: { type: Boolean, default: false },
  context: { type: String, default: 'event' }
})
const emit = defineEmits(['update:modelValue', 'save-anyway', 'adjust', 'apply-slot'])

const showSlots = ref(false)
const slots = ref([])
const loadingSlots = ref(false)
const slotError = ref('')

const title = computed(() => (props.conflicts.length > 1 ? `${props.conflicts.length} scheduling conflicts` : 'Scheduling conflict'))
const subtitle = computed(() => `Saving this ${props.context} overlaps with something already on your calendar.`)
const conflictSummaryLine = computed(() => {
  const high = props.conflicts.filter(conflict => conflict.severity === 'high').length
  const medium = props.conflicts.filter(conflict => conflict.severity === 'medium').length
  const low = props.conflicts.filter(conflict => conflict.severity === 'low').length
  const parts = []
  if (high) parts.push(`${high} high-priority`)
  if (medium) parts.push(`${medium} medium`)
  if (low) parts.push(`${low} low-priority`)
  return `${parts.join(', ') || props.conflicts.length} conflict${props.conflicts.length === 1 ? '' : 's'} detected.`
})

watch(
  () => props.modelValue,
  open => {
    if (!open) return
    showSlots.value = false
    slots.value = []
    slotError.value = ''
    loadingSlots.value = false
  }
)

function severityLabel(severity) {
  return severity === 'high' ? 'High priority' : severity === 'medium' ? 'Medium' : 'Low'
}

function sourceLabel(source) {
  if (!source || source === 'local') return 'Dawn Planner'
  if (source === 'google') return 'Google Calendar'
  if (source === 'microsoft') return 'Outlook Calendar'
  if (source === 'apple') return 'Apple Calendar'
  if (source === 'ics') return 'ICS calendar'
  return source
}

function dateLabel(value) {
  const date = String(value || '').slice(0, 10)
  return date ? formatLongDate(date, true) : ''
}

function timeRange(conflict) {
  const start = formatTimeLabel(conflict.start_at)
  const end = formatTimeLabel(conflict.end_at)
  return start && end && start !== end ? `${start} – ${end}` : (start || 'All day')
}

function overlapText(conflict) {
  if (Number(conflict.overlap_minutes) > 0) {
    return `${conflict.overlap_minutes} min overlap`
  }
  if (Number(conflict.gap_minutes) > 0) {
    return `${conflict.gap_minutes} min gap`
  }
  return ''
}

async function findTimes() {
  showSlots.value = true
  if (!props.candidate) {
    slotError.value = 'Set a start and end time first to find alternatives.'
    return
  }
  loadingSlots.value = true
  slotError.value = ''
  try {
    slots.value = await suggestSlots(props.candidate, { maxSlots: 8 })
  } catch (error) {
    slotError.value = error?.message || 'Available times could not be calculated.'
    slots.value = []
  } finally {
    loadingSlots.value = false
  }
}

function onPickSlot(slot) {
  showSlots.value = false
  emit('apply-slot', slot)
}

function onAdjust() {
  showSlots.value = false
  emit('adjust')
}

function cancel() {
  emit('update:modelValue', false)
}
</script>

<style scoped>
.conflict-note {
  background: rgba(226, 174, 74, 0.18);
  color: var(--warning);
}

.conflict-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.conflict-card {
  border-radius: 16px;
  background: var(--surface-muted);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.conflict-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.severity-chip {
  font-size: 0.64rem;
  font-weight: 900;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 3px 8px;
  border-radius: 999px;
}

.severity-chip--high {
  background: rgba(224, 122, 122, 0.2);
  color: var(--danger, #b54848);
}

.severity-chip--medium {
  background: rgba(226, 174, 74, 0.2);
  color: var(--warning);
}

.severity-chip--low {
  background: rgba(111, 152, 123, 0.18);
  color: var(--success, #557c61);
}

.conflict-title {
  margin: 0;
  font-size: 0.86rem;
  font-weight: 800;
}

.conflict-meta {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-soft);
}

.conflict-explain {
  margin: 2px 0 0;
  font-size: 0.74rem;
  color: var(--text-soft);
  line-height: 1.4;
}

.slots-panel {
  border-radius: 16px;
  background: var(--surface-strong);
  padding: 10px 12px;
  box-shadow: var(--clay-raised);
}

.conflict-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
  justify-content: flex-end;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
