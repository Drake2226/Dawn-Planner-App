<template>
  <div class="toast-host" aria-live="polite" aria-atomic="false">
    <TransitionGroup name="toast">
      <div
        v-for="toast in ui.toasts"
        :key="toast.id"
        class="clay-toast"
        :class="`clay-toast--${toast.type}`"
        role="status"
      >
        <span class="clay-toast__icon">
          <component :is="iconFor(toast.type)" :size="17" :stroke-width="2.5" />
        </span>
        <span>{{ toast.message }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { CheckCircle2, Info, CircleAlert, Award, Sparkles } from 'lucide-vue-next'
import { useUiStore } from 'src/stores/ui'

const ui = useUiStore()
const icons = {
  success: CheckCircle2,
  info: Info,
  error: CircleAlert,
  badge: Award,
  xp: Sparkles
}

function iconFor(type) {
  return icons[type] || icons.info
}
</script>
