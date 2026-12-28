<template>
  <component
    :is="tag"
    class="clay-card"
    :class="[
      tone ? `tone-${tone}` : '',
      padding === 'sm' ? 'clay-card--sm' : padding === 'lg' ? 'clay-card--lg' : '',
      flat ? 'clay-card--flat' : '',
      interactive ? 'clay-card--tap' : ''
    ]"
    @click="interactive ? $emit('click', $event) : null"
  >
    <slot />
  </component>
</template>

<script setup>
defineProps({
  tone: { type: String, default: '' },
  padding: { type: String, default: 'md' },
  flat: { type: Boolean, default: false },
  interactive: { type: Boolean, default: false },
  tag: { type: String, default: 'div' }
})
defineEmits(['click'])
</script>
