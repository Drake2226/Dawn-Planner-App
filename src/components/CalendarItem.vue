<template>
  <button type="button" class="cal-item" :class="{ 'is-done': isDone, 'has-conflict': hasConflict }" @click="$emit('select', item)">
    <span class="cal-item__bar" :style="{ background: item.color || '#DCD2FF' }"></span>
    <span class="cal-item__time">{{ timeLabel }}</span>
    <span class="cal-item__body">
      <span class="cal-item__title">{{ item.title }}</span>
      <span class="cal-item__meta">{{ metaLabel }}</span>
    </span>
    <span v-if="item.external" class="cal-item__external" :title="`From ${item.source_label || 'external calendar'}`" :aria-label="`External calendar: ${item.source_label || 'external'}`">
      <Globe :size="13" />
    </span>
    <span v-if="hasConflict" class="cal-item__warn" :title="conflictText"><TriangleAlert :size="15" /></span>
  </button>
</template>

<script setup>
import { computed } from 'vue'
import { Globe, TriangleAlert } from 'lucide-vue-next'
import { useFormat } from 'src/composables/useFormat'

const props = defineProps({ item: { type: Object, required: true } })
defineEmits(['select'])

const { time } = useFormat()

const isDone = computed(() =>
  (props.item.item_type === 'task' && props.item.status === 'completed') ||
  (props.item.item_type === 'milestone' && props.item.status === 'completed')
)
const hasConflict = computed(() => Array.isArray(props.item.conflicts) && props.item.conflicts.length > 0)
const timeLabel = computed(() => {
  const item = props.item
  if (item.item_type === 'journal') return 'Memory'
  if (Number(item.all_day)) {
    return item.item_type === 'task' ? 'Anytime' : 'All day'
  }
  const start = time(item.start_at)
  const end = time(item.end_at)
  if (item.item_type === 'event' && end && end !== start) return `${start} – ${end}`
  return start
})
const metaLabel = computed(() => {
  const item = props.item
  if (item.item_type === 'task') return `${item.category || 'Personal'} · ${String(item.status || 'pending').replace('_', ' ')}${hasConflict.value ? ' · overlaps' : ''}`
  if (item.item_type === 'milestone') return `Milestone · ${item.source?.goal_title || 'Goal'}`
  if (item.item_type === 'goal-deadline') return 'Goal deadline'
  if (item.item_type === 'reminder') return 'Reminder'
  if (item.item_type === 'journal') {
    const count = Number(item.source?.photoCount) || 0
    return count > 1 ? `Journal memory · ${count} photos` : 'Journal memory'
  }
  const location = item.source?.location
  const base = location ? `${item.category || 'Personal'} · ${location}` : item.category || 'Personal'
  const source = item.external ? ` · ${item.source_label || 'External'}` : ''
  const overlap = hasConflict.value ? ' · overlaps' : ''
  return `${base}${source}${overlap}`
})
const conflictText = computed(() => `Overlaps with ${(props.item.conflicts || []).join(', ')}`)
</script>

<style scoped>
.cal-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  border: 0;
  background: var(--surface-strong);
  box-shadow: var(--clay-raised);
  border-radius: 16px;
  padding: 9px 11px;
  cursor: pointer;
  text-align: left;
  color: var(--text);
  transition: transform 0.12s ease, box-shadow 0.15s ease;
}

.cal-item:active {
  transform: scale(0.985);
  box-shadow: var(--clay-pressed);
}

.cal-item.is-done {
  opacity: 0.62;
}

.cal-item.is-done .cal-item__title {
  text-decoration: line-through;
  color: var(--text-soft);
}

.cal-item.has-conflict {
  box-shadow: 0 0 0 2px rgba(226, 174, 74, 0.45), var(--clay-raised);
}

.cal-item__bar {
  width: 4px;
  align-self: stretch;
  min-height: 32px;
  border-radius: 4px;
  flex-shrink: 0;
}

.cal-item__time {
  width: 74px;
  flex-shrink: 0;
  font-size: 0.72rem;
  font-weight: 800;
  color: var(--text-soft);
  line-height: 1.3;
}

.cal-item__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.cal-item__title {
  font-size: 0.88rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.cal-item__meta {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--text-soft);
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.cal-item__warn {
  flex-shrink: 0;
  color: var(--warning);
}

.cal-item__external {
  flex-shrink: 0;
  color: var(--clay-strong);
  display: inline-flex;
  align-items: center;
}
</style>
