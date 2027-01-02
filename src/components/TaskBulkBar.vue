<template>
  <div class="task-bulk-bar" role="region" aria-label="Bulk task actions">
    <div class="task-bulk-top">
      <span class="strong">{{ count }} selected</span>
      <button type="button" class="text-link" :disabled="busy" @click="$emit('clear')">Clear selection</button>
    </div>

    <div class="task-bulk-actions">
      <button type="button" class="btn btn-soft btn-sm" :disabled="busy || !count" @click="$emit('complete')">
        <Check :size="14" /> Complete
      </button>
      <button type="button" class="btn btn-soft btn-sm" :disabled="busy || !count" @click="$emit('delete')">
        <Trash2 :size="14" /> Delete
      </button>
    </div>

    <div class="task-bulk-row">
      <input v-model="moveDate" class="field-input" type="date" aria-label="Move selected tasks to date" />
      <button type="button" class="btn btn-soft btn-sm" :disabled="busy || !count || !moveDate" @click="$emit('move', moveDate)">
        <MoveRight :size="14" /> Move
      </button>
    </div>

    <div v-if="categories.length" class="task-bulk-row">
      <select v-model="category" class="field-select" aria-label="Category for selected tasks">
        <option value="">Change category…</option>
        <option v-for="item in categories" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
      </select>
      <button
        type="button"
        class="btn btn-soft btn-sm"
        :disabled="busy || !count || !category"
        @click="applyCategory"
      >
        Apply
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { Check, Trash2, MoveRight } from 'lucide-vue-next'
import { addDays, todayISO } from 'src/utils/dates'

const props = defineProps({
  count: { type: Number, default: 0 },
  busy: { type: Boolean, default: false },
  categories: { type: Array, default: () => [] }
})
const emit = defineEmits(['clear', 'complete', 'delete', 'move', 'category'])

const moveDate = ref(addDays(todayISO(), 1))
const category = ref('')
let lastCount = 0

watch(
  () => props.count,
  value => {
    if (value && !lastCount) category.value = ''
    lastCount = value
  }
)

function applyCategory() {
  if (!category.value) return
  emit('category', category.value)
  category.value = ''
}
</script>

<style scoped>
.task-bulk-bar {
  position: sticky;
  bottom: 78px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px;
  border-radius: 20px;
  background: var(--surface-strong);
  box-shadow: var(--clay-raised);
}

.task-bulk-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.task-bulk-actions,
.task-bulk-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.task-bulk-row .field-input,
.task-bulk-row .field-select {
  flex: 1;
  min-width: 0;
}

.text-link {
  border: 0;
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  padding: 4px 2px;
}
</style>
