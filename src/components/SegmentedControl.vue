<template>
  <div class="segmented" role="tablist" :aria-label="ariaLabel">
    <button
      v-for="option in normalizedOptions"
      :key="option.value"
      type="button"
      role="tab"
      :aria-selected="option.value === modelValue"
      :class="{ active: option.value === modelValue }"
      @click="$emit('update:modelValue', option.value)"
    >
      <component :is="option.icon" v-if="option.icon" :size="15" />
      <span>{{ option.label }}</span>
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  modelValue: { type: [String, Number, Boolean], default: '' },
  options: { type: Array, default: () => [] },
  ariaLabel: { type: String, default: 'View options' }
})
defineEmits(['update:modelValue'])

const normalizedOptions = computed(() =>
  props.options.map(option => {
    if (option && typeof option === 'object') {
      return { label: option.label ?? String(option.value), value: option.value, icon: option.icon }
    }
    return { label: String(option), value: option }
  })
)
</script>
