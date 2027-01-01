<template>
  <div class="slots-list">
    <div v-if="loading" class="slots-state">
      <LoaderCircle :size="16" class="spin" />
      <span>Finding open times…</span>
    </div>
    <p v-else-if="error" class="form-error" role="alert">
      <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
      <span>{{ error }}</span>
    </p>
    <p v-else-if="!slots.length" class="slots-state">
      <Info :size="16" />
      <span>No open times match your working hours in this range. Try a different day or shorten the duration.</span>
    </p>
    <div v-else class="slot-grid" role="list">
      <button
        v-for="slot in slots"
        :key="slot.start_at"
        type="button"
        class="slot-btn"
        role="listitem"
        :aria-label="`Use ${slotLabel(slot)}`"
        @click="$emit('select', slot)"
      >
        <span class="slot-date">{{ dateLabel(slot.date) }}</span>
        <span class="slot-time">{{ timeLabel(slot.start_at) }} – {{ timeLabel(slot.end_at) }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { CircleAlert, Info, LoaderCircle } from 'lucide-vue-next'
import { formatLocalDateTime, formatTimeLabel } from 'src/utils/calendar/time'
import { formatShortDate } from 'src/utils/dates'

defineProps({
  slots: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
})
defineEmits(['select'])

function timeLabel(value) {
  return formatTimeLabel(value) || String(value || '').slice(11, 16)
}

function dateLabel(iso) {
  return formatShortDate(iso) || iso
}

function slotLabel(slot) {
  return `${dateLabel(slot.date)} ${timeLabel(slot.start_at)}`
}
</script>

<style scoped>
.slots-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.slots-state {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 0.78rem;
  color: var(--text-soft);
  margin: 0;
}

.slot-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
  gap: 8px;
}

.slot-btn {
  border: 0;
  border-radius: 14px;
  padding: 9px 10px;
  background: var(--surface-muted);
  box-shadow: var(--clay-raised);
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  color: var(--text);
  cursor: pointer;
  transition: transform 0.12s ease;
}

.slot-btn:active {
  transform: scale(0.97);
}

.slot-date {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--text-soft);
}

.slot-time {
  font-size: 0.82rem;
  font-weight: 800;
}

.spin {
  animation: spin 0.8s linear infinite;
  flex-shrink: 0;
}
</style>
