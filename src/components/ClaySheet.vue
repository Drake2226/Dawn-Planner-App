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
      <div ref="bodyEl" class="sheet-body hide-scrollbar">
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
import { ref, onMounted, onBeforeUnmount } from 'vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'close'])

const bodyEl = ref(null)

function onFocusIn(event) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  // On iOS the soft keyboard scrolls the wrong container (the pinned body)
  // when a field is focused inside a bottom sheet. Re-anchor the scroll to
  // the sheet body and reset the page scroll so only the sheet moves.
  requestAnimationFrame(() => {
    try {
      target.scrollIntoView({ block: 'nearest', behavior: 'auto' })
    } catch {
      // ignore
    }
    // Only iOS pins the body in place and scrolls the visual viewport,
    // so resetting the page scroll is only safe (and useful) there.
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    if (isIOS) {
      try {
        window.scrollTo(0, 0)
      } catch {
        // ignore
      }
    }
  })
}

onMounted(() => {
  bodyEl.value?.addEventListener('focusin', onFocusIn)
})

onBeforeUnmount(() => {
  bodyEl.value?.removeEventListener('focusin', onFocusIn)
})

function onUpdate(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
  emit('close')
}

defineExpose({ props })
</script>
