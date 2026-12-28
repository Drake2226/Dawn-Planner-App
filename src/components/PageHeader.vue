<template>
  <header class="page-header">
    <div class="page-header-left">
      <button
        v-if="back"
        type="button"
        class="icon-btn"
        aria-label="Go back"
        @click="$emit('back')"
      >
        <ArrowLeft :size="20" />
      </button>
      <div class="grow">
        <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
        <h1 class="page-title">{{ title }}</h1>
        <p v-if="subtitle" class="page-subtitle">{{ subtitle }}</p>
      </div>
    </div>
    <div v-if="$slots.actions" class="page-header-actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup>
import { ArrowLeft } from 'lucide-vue-next'

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  eyebrow: { type: String, default: '' },
  back: { type: Boolean, default: false }
})
defineEmits(['back'])
</script>
