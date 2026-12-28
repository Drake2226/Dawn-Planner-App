<template>
  <div class="empty-state">
    <div class="empty-state__icon">
      <slot name="icon">
        <component :is="icon" v-if="icon" :size="28" />
      </slot>
    </div>
    <p class="empty-state__title">{{ title }}</p>
    <p v-if="text" class="empty-state__text">{{ text }}</p>
    <button
      v-if="actionLabel"
      type="button"
      class="btn btn-soft btn-sm"
      style="margin-top: 8px"
      @click="$emit('action')"
    >
      <Plus v-if="showPlus" :size="16" />
      {{ actionLabel }}
    </button>
  </div>
</template>

<script setup>
import { Plus } from 'lucide-vue-next'

defineProps({
  icon: { type: [Object, Function], default: null },
  title: { type: String, default: 'Nothing here yet' },
  text: { type: String, default: '' },
  actionLabel: { type: String, default: '' },
  showPlus: { type: Boolean, default: true }
})
defineEmits(['action'])
</script>
