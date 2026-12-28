<template>
  <div
    class="progress-track"
    :style="{ height: `${height}px` }"
    role="progressbar"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(clamped)"
    :aria-label="ariaLabel"
  >
    <div
      class="progress-fill"
      :style="{ width: `${clamped}%`, background: color || undefined }"
    ></div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { clamp } from 'src/utils/format'

const props = defineProps({
  value: { type: Number, default: 0 },
  color: { type: String, default: '' },
  height: { type: Number, default: 10 },
  ariaLabel: { type: String, default: 'Progress' }
})

const clamped = computed(() => clamp(Number(props.value) || 0, 0, 100))
</script>
