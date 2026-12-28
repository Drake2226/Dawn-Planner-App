<template>
  <q-dialog
    :model-value="modelValue"
    position="bottom"
    transition-show="slide-up"
    transition-hide="slide-down"
    @update:model-value="onUpdate"
  >
    <div class="clay-sheet" role="dialog" aria-modal="true" :aria-label="title">
      <div class="sheet-handle" aria-hidden="true"></div>
      <header class="sheet-header">
        <div class="grow">
          <h2 class="sheet-title">{{ title }}</h2>
          <p v-if="subtitle" class="sheet-subtitle">{{ subtitle }}</p>
        </div>
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Close" @click="close">
          <X :size="18" />
        </button>
      </header>
      <div class="sheet-body hide-scrollbar">
        <slot />
      </div>
      <footer v-if="$slots.footer" class="sheet-footer">
        <slot name="footer" />
      </footer>
    </div>
  </q-dialog>
</template>

<script setup>
import { X } from 'lucide-vue-next'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'close'])

function onUpdate(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
  emit('close')
}

defineExpose({ props })
</script>
