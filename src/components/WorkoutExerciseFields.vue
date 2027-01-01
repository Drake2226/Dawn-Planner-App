<template>
  <div class="stack-sm">
    <div v-if="modelValue.length" class="stack-sm">
      <div v-for="(exercise, index) in modelValue" :key="index" class="exercise-row">
        <div class="row-between">
          <span class="tiny strong">Exercise {{ index + 1 }}</span>
          <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Remove exercise" @click="remove(index)">
            <Trash2 :size="15" />
          </button>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Exercise name</span>
            <input
              :value="exercise.exercise_name"
              class="field-input"
              type="text"
              maxlength="120"
              placeholder="e.g. Bench press"
              @input="set(index, 'exercise_name', $event.target.value)"
            />
          </label>
          <label class="field">
            <span class="field-label">Type</span>
            <select :value="exercise.exercise_type" class="field-select" @change="set(index, 'exercise_type', $event.target.value)">
              <option v-for="type in EXERCISE_TYPES" :key="type.value" :value="type.value">{{ type.label }}</option>
            </select>
          </label>
        </div>
        <div v-if="has(index, 'sets', 'repetitions', 'weight', 'rest_seconds')" class="field-row wrap-fields">
          <label v-if="has(index, 'sets')" class="field">
            <span class="field-label">Sets</span>
            <input :value="exercise.sets ?? ''" class="field-input" type="number" min="0" step="1" @input="setNumber(index, 'sets', $event.target.value)" />
          </label>
          <label v-if="has(index, 'repetitions')" class="field">
            <span class="field-label">Repetitions</span>
            <input :value="exercise.repetitions ?? ''" class="field-input" type="number" min="0" step="1" @input="setNumber(index, 'repetitions', $event.target.value)" />
          </label>
          <label v-if="has(index, 'weight')" class="field">
            <span class="field-label">Weight (kg)</span>
            <input :value="exercise.weight ?? ''" class="field-input" type="number" min="0" step="0.1" @input="setNumber(index, 'weight', $event.target.value)" />
          </label>
          <label v-if="has(index, 'rest_seconds')" class="field">
            <span class="field-label">Rest (sec)</span>
            <input :value="exercise.rest_seconds ?? ''" class="field-input" type="number" min="0" step="1" @input="setNumber(index, 'rest_seconds', $event.target.value)" />
          </label>
        </div>
        <div v-if="has(index, 'distance_km', 'duration_minutes', 'steps', 'heart_rate')" class="field-row wrap-fields">
          <label v-if="has(index, 'distance_km')" class="field">
            <span class="field-label">Distance (km)</span>
            <input :value="exercise.distance_km ?? ''" class="field-input" type="number" min="0" step="0.01" @input="setNumber(index, 'distance_km', $event.target.value)" />
          </label>
          <label v-if="has(index, 'duration_minutes')" class="field">
            <span class="field-label">Duration (min)</span>
            <input :value="exercise.duration_minutes ?? ''" class="field-input" type="number" min="0" step="0.1" @input="setNumber(index, 'duration_minutes', $event.target.value)" />
          </label>
          <label v-if="has(index, 'steps')" class="field">
            <span class="field-label">Steps</span>
            <input :value="exercise.steps ?? ''" class="field-input" type="number" min="0" step="1" @input="setNumber(index, 'steps', $event.target.value)" />
          </label>
          <label v-if="has(index, 'heart_rate')" class="field">
            <span class="field-label">Heart rate (bpm)</span>
            <input :value="exercise.heart_rate ?? ''" class="field-input" type="number" min="0" step="1" @input="setNumber(index, 'heart_rate', $event.target.value)" />
          </label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Exercise notes</span>
          <input :value="exercise.notes" class="field-input" type="text" maxlength="200" placeholder="Optional" @input="set(index, 'notes', $event.target.value)" />
        </label>
      </div>
    </div>
    <button type="button" class="btn btn-soft btn-sm" @click="add">
      <Plus :size="15" /> Add exercise
    </button>
  </div>
</template>

<script setup>
import { Plus, Trash2 } from 'lucide-vue-next'
import { EXERCISE_TYPES, exerciseFieldsFor } from 'src/utils/wellness'

const props = defineProps({
  modelValue: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue'])

function normalizeNumber(value) {
  if (value === '' || value === null || value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function has(index, ...fields) {
  const allowed = exerciseFieldsFor(props.modelValue[index]?.exercise_type)
  return fields.some(field => allowed.includes(field))
}

function set(index, field, value) {
  props.modelValue[index][field] = value
  if (field === 'exercise_type') {
    const allowed = exerciseFieldsFor(value)
    for (const key of ['sets', 'repetitions', 'weight', 'distance_km', 'duration_minutes', 'rest_seconds', 'steps', 'heart_rate']) {
      if (!allowed.includes(key)) props.modelValue[index][key] = null
    }
  }
  emit('update:modelValue', [...props.modelValue])
}

function setNumber(index, field, value) {
  set(index, field, normalizeNumber(value))
}

function add() {
  const next = [...props.modelValue, {
    exercise_name: '',
    exercise_type: 'strength',
    sets: null,
    repetitions: null,
    weight: null,
    distance_km: null,
    duration_minutes: null,
    rest_seconds: null,
    steps: null,
    heart_rate: null,
    notes: ''
  }]
  emit('update:modelValue', next)
}

function remove(index) {
  const next = props.modelValue.filter((_, i) => i !== index)
  emit('update:modelValue', next)
}
</script>

<style scoped>
.exercise-row {
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.wrap-fields {
  flex-wrap: wrap;
}

.wrap-fields .field {
  min-width: 105px;
}
</style>
