<template>
  <div ref="rootEl" class="segmented" role="tablist" :aria-label="ariaLabel">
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
import { computed, nextTick, onMounted, ref, watch } from 'vue'

const props = defineProps({
  modelValue: { type: [String, Number, Boolean], default: '' },
  options: { type: Array, default: () => [] },
  ariaLabel: { type: String, default: 'View options' }
})
defineEmits(['update:modelValue'])

const rootEl = ref(null)

const normalizedOptions = computed(() =>
  props.options.map(option => {
    if (option && typeof option === 'object') {
      return { label: option.label ?? String(option.value), value: option.value, icon: option.icon }
    }
    return { label: String(option), value: option }
  })
)

function revealActive() {
  const root = rootEl.value
  if (!root) return
  const active = root.querySelector('button.active')
  if (!active) return
  const target = active.offsetLeft - (root.clientWidth - active.offsetWidth) / 2
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  root.scrollTo({ left: Math.max(0, target), behavior: reduceMotion ? 'auto' : 'smooth' })
}

watch(() => props.modelValue, () => nextTick(revealActive))
onMounted(revealActive)
</script>
