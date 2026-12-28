<template>
  <div
    class="progress-ring"
    :style="{ width: `${size}px`, height: `${size}px` }"
    role="progressbar"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(clamped)"
    :aria-label="ariaLabel"
  >
    <svg :width="size" :height="size" :viewBox="`0 0 ${size} ${size}`" aria-hidden="true">
      <circle
        class="progress-ring__track"
        :cx="size / 2"
        :cy="size / 2"
        :r="radius"
        :stroke-width="stroke"
      />
      <circle
        class="progress-ring__fill"
        :cx="size / 2"
        :cy="size / 2"
        :r="radius"
        :stroke-width="stroke"
        :stroke="strokeColor"
        :stroke-dasharray="circumference"
        :stroke-dashoffset="offset"
      />
    </svg>
    <div class="progress-ring__label" :style="{ fontSize: `${Math.max(11, Math.round(size * 0.23))}px` }">
      <slot>
        <span>{{ Math.round(clamped) }}<span style="font-size: 0.62em; font-weight: 700">%</span></span>
      </slot>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { clamp } from 'src/utils/format'

const props = defineProps({
  value: { type: Number, default: 0 },
  size: { type: Number, default: 76 },
  stroke: { type: Number, default: 8 },
  color: { type: String, default: 'var(--clay)' },
  ariaLabel: { type: String, default: 'Progress' }
})

const clamped = computed(() => clamp(Number(props.value) || 0, 0, 100))
const radius = computed(() => (props.size - props.stroke) / 2)
const circumference = computed(() => 2 * Math.PI * radius.value)
const offset = computed(() => circumference.value * (1 - clamped.value / 100))
const strokeColor = computed(() => props.color)
</script>
