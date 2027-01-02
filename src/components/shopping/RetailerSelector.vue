<template>
  <div class="retailer-selector">
    <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 6px">
      <div>
        <p class="field-label" style="margin: 0">Supermarkets</p>
        <p class="tiny" style="margin-top: 2px">All 12 supported retailers. Live prices appear only where a verified provider is active.</p>
      </div>
      <button v-if="selected.length" type="button" class="text-link" @click="clear">Show all retailers</button>
    </div>
    <div class="retailer-selector__list" role="group" aria-label="Select supermarkets">
      <button
        v-for="retailer in retailers"
        :key="retailer.slug"
        type="button"
        class="retailer-chip"
        :class="{ 'retailer-chip--active': selected.includes(retailer.slug) }"
        :aria-pressed="selected.includes(retailer.slug)"
        :style="{ '--retailer-color': retailer.color || '#E3DEE2' }"
        @click="toggle(retailer.slug)"
      >
        <span class="retailer-chip__dot" aria-hidden="true"></span>
        <span class="retailer-chip__text">
          <strong>{{ retailer.name }}</strong>
          <small>{{ integrationStatusLabel(retailer.integration_status) }}</small>
        </span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { integrationStatusLabel } from 'src/utils/shopping/retailers'

const props = defineProps({
  retailers: { type: Array, default: () => [] },
  modelValue: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue'])
const selected = computed(() => (props.modelValue || []).map(String))

function toggle(slug) {
  const set = new Set(selected.value)
  if (set.has(slug)) set.delete(slug)
  else set.add(slug)
  emit('update:modelValue', [...set])
}
function clear() {
  emit('update:modelValue', [])
}
</script>

<style scoped>
.retailer-selector__list {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.retailer-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 42px;
  padding: 5px 11px 5px 8px;
  border: 2px solid transparent;
  border-radius: 14px;
  background: var(--surface-muted);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.12s ease;
}
.retailer-chip:active {
  transform: translateY(1px);
}
.retailer-chip--active {
  border-color: var(--clay);
  background: var(--surface);
  box-shadow: var(--clay-shadow-sm);
}
.retailer-chip__dot {
  width: 24px;
  height: 24px;
  border-radius: 9px;
  background: var(--retailer-color);
  flex-shrink: 0;
}
.retailer-chip__text {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}
.retailer-chip__text strong {
  font-size: 0.74rem;
  font-weight: 800;
}
.retailer-chip__text small {
  margin-top: 2px;
  font-size: 0.6rem;
  font-weight: 700;
  color: var(--text-soft);
}
</style>
