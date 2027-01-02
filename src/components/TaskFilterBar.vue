<template>
  <ClayCard padding="sm" class="task-filter-bar">
    <div class="task-filter-grid">
      <label class="task-filter-search">
        <Search :size="16" />
        <input
          :value="modelValue.search"
          type="search"
          placeholder="Search tasks, notes, tags"
          aria-label="Search tasks"
          @input="update('search', $event.target.value)"
        />
      </label>

      <label class="task-filter-field">
        <span class="field-label">Status</span>
        <select class="field-select" :value="modelValue.status" aria-label="Filter by status" @change="update('status', $event.target.value)">
          <option v-for="item in statusOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </label>

      <label class="task-filter-field">
        <span class="field-label">Category</span>
        <select class="field-select" :value="modelValue.category" aria-label="Filter by category" @change="update('category', $event.target.value)">
          <option value="">All categories</option>
          <option v-for="item in categories" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
          <option v-if="modelValue.category && !categories.some(item => item.name === modelValue.category)" :value="modelValue.category">
            {{ modelValue.category }}
          </option>
        </select>
      </label>

      <label class="task-filter-field">
        <span class="field-label">Priority</span>
        <select class="field-select" :value="modelValue.priority" aria-label="Filter by priority" @change="update('priority', $event.target.value)">
          <option value="">Any priority</option>
          <option v-for="item in PRIORITIES" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </label>

      <label class="task-filter-field">
        <span class="field-label">Tag</span>
        <input
          class="field-input"
          type="text"
          list="task-filter-tag-options"
          placeholder="#tag"
          aria-label="Filter by tag"
          :value="modelValue.tag"
          @input="update('tag', $event.target.value)"
        />
        <datalist id="task-filter-tag-options">
          <option v-for="tag in tagOptions" :key="tag" :value="tag"></option>
        </datalist>
      </label>

      <label class="task-filter-field">
        <span class="field-label">Sort</span>
        <select class="field-select" :value="modelValue.sort" aria-label="Sort tasks" @change="update('sort', $event.target.value)">
          <option v-for="item in sortOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </label>
    </div>

    <div class="task-filter-actions">
      <button type="button" class="btn btn-soft btn-sm" @click="$emit('manage-categories')">
        <Tag :size="14" /> Manage categories
      </button>
      <button type="button" class="text-link" @click="$emit('reset')">Reset filters</button>
    </div>
  </ClayCard>
</template>

<script setup>
import { Search, Tag } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import { PRIORITIES } from 'src/utils/constants'

const props = defineProps({
  modelValue: { type: Object, required: true },
  categories: { type: Array, default: () => [] },
  tagOptions: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue', 'manage-categories', 'reset'])

const statusOptions = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Open (pending + in progress)' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'today', label: 'Due today' },
  { value: 'pending', label: 'Pending' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' }
]

const sortOptions = [
  { value: 'due_asc', label: 'Due date (soonest)' },
  { value: 'due_desc', label: 'Due date (latest)' },
  { value: 'created_desc', label: 'Newest first' },
  { value: 'title_asc', label: 'Title A–Z' },
  { value: 'priority', label: 'Priority' }
]

function update(key, value) {
  emit('update:modelValue', { ...props.modelValue, [key]: value })
}
</script>

<style scoped>
.task-filter-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px;
  align-items: end;
}

.task-filter-search {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 14px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  color: var(--text-faint);
}

.task-filter-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 0.86rem;
  outline: none;
}

.task-filter-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
}

.task-filter-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  flex-wrap: wrap;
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
