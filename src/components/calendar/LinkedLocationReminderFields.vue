<template>
  <div class="linked-reminder">
    <div class="switch-row">
      <div class="switch-copy">
        <span class="switch-title">Location reminder</span>
        <span class="tiny">Get notified when you arrive, leave or are near a saved place.</span>
      </div>
      <button
        type="button"
        class="switch"
        role="switch"
        :aria-checked="Boolean(value.enabled)"
        aria-label="Enable location reminder"
        @click="update({ enabled: !value.enabled })"
      ></button>
    </div>
    <template v-if="value.enabled">
      <div class="field-row">
        <label class="field">
          <span class="field-label">Saved place</span>
          <select
            class="field-select"
            :value="value.location_id || ''"
            @change="onLocationChange($event.target.value)"
          >
            <option value="">Choose a saved place…</option>
            <option v-for="place in savedLocations" :key="place.id" :value="place.id">{{ place.name }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">When</span>
          <select class="field-select" :value="value.trigger_type || 'arrive'" @change="update({ trigger_type: $event.target.value })">
            <option value="arrive">When I arrive</option>
            <option value="depart">When I leave</option>
            <option value="nearby">When I am nearby</option>
          </select>
        </label>
      </div>
      <label class="field">
        <span class="field-label">Reminder note (optional)</span>
        <input
          class="field-input"
          type="text"
          maxlength="200"
          :value="value.body || ''"
          placeholder="What should the reminder say?"
          @input="update({ body: $event.target.value })"
        />
      </label>
      <p v-if="!savedLocations.length" class="form-note">
        <MapPin :size="15" style="flex-shrink: 0; margin-top: 1px" />
        <span>No saved places yet. Add home, work or any place in Calendar settings → Location reminders.</span>
      </p>
    </template>
  </div>
</template>

<script setup>
import { MapPin } from 'lucide-vue-next'

const props = defineProps({
  modelValue: { type: Object, default: () => ({ enabled: false, trigger_type: 'arrive', location_id: '', body: '' }) },
  savedLocations: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue'])

function update(patch) {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}

function onLocationChange(raw) {
  const id = raw ? Number(raw) : null
  const place = props.savedLocations.find(item => Number(item.id) === id) || null
  update({
    location_id: id,
    location_name: place?.name || '',
    address: place?.address || '',
    latitude: place?.latitude ?? null,
    longitude: place?.longitude ?? null,
    radius_m: place?.radius_m ?? 150,
    enabled: Boolean(id)
  })
}
</script>

<style scoped>
.linked-reminder {
  border-radius: 16px;
  background: var(--surface-muted);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
