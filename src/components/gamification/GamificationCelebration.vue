<template>
  <div class="celebration-layer" aria-live="polite" aria-atomic="false">
    <TransitionGroup name="celebration">
      <div
        v-for="item in store.celebrations"
        :key="item.id"
        class="celebration-card"
        :class="`celebration-tone-${item.tone || 'lavender'}`"
        role="status"
      >
        <span class="celebration-icon">
          <AppIcon :name="item.icon || 'sparkles'" :size="22" />
        </span>
        <div class="celebration-copy">
          <p class="celebration-title">{{ item.title }}</p>
          <p v-if="item.message" class="celebration-message">{{ item.message }}</p>
        </div>
        <button
          type="button"
          class="celebration-close"
          aria-label="Dismiss celebration"
          @click="store.dismissCelebration(item.id)"
        >
          ×
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { onBeforeUnmount, watch } from 'vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useGamificationStore } from 'src/stores/gamification'

const store = useGamificationStore()
const timers = new Map()
const DURATION_MS = 4600

watch(
  () => store.celebrations.map(item => item.id),
  ids => {
    for (const id of ids) {
      if (timers.has(id)) continue
      const timer = setTimeout(() => {
        timers.delete(id)
        store.dismissCelebration(id)
      }, DURATION_MS)
      timers.set(id, timer)
    }
    for (const [id, timer] of timers.entries()) {
      if (!ids.includes(id)) {
        clearTimeout(timer)
        timers.delete(id)
      }
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
})
</script>

<style scoped>
.celebration-layer {
  position: fixed;
  top: max(14px, env(safe-area-inset-top));
  left: 0;
  right: 0;
  z-index: 4000;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  pointer-events: none;
}

.celebration-card {
  pointer-events: auto;
  width: 100%;
  max-width: 420px;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px 12px 12px 13px;
  border-radius: 22px;
  background: var(--surface, #fffaf5);
  box-shadow: 0 14px 32px rgba(106, 81, 70, 0.22), 0 2px 0 rgba(255, 255, 255, 0.8) inset;
  border: 1.5px solid rgba(255, 255, 255, 0.7);
}

.celebration-icon {
  width: 42px;
  height: 42px;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--tone-ink, #4c3a32);
}

.celebration-tone-lavender .celebration-icon { background: var(--lavender, #dcd2ff); }
.celebration-tone-butter .celebration-icon { background: var(--butter, #ffe8a8); }
.celebration-tone-mint .celebration-icon { background: var(--mint, #c9ebd9); }
.celebration-tone-rose .celebration-icon { background: var(--rose, #f5c9d9); }
.celebration-tone-sky .celebration-icon { background: var(--sky, #cfe2f7); }
.celebration-tone-peach .celebration-icon { background: var(--peach, #ffd9c2); }

.celebration-copy {
  flex: 1;
  min-width: 0;
}

.celebration-title {
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--text, #4c3a32);
  margin: 0;
}

.celebration-message {
  font-size: 0.72rem;
  font-weight: 650;
  line-height: 1.35;
  color: var(--text-soft, #8a7468);
  margin: 2px 0 0;
  overflow-wrap: anywhere;
}

.celebration-close {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: var(--text-faint, #a9998f);
  font-size: 1.2rem;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.celebration-enter-active,
.celebration-leave-active {
  transition: opacity 0.24s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

.celebration-enter-from,
.celebration-leave-to {
  opacity: 0;
  transform: translateY(-14px) scale(0.96);
}

.celebration-leave-active {
  position: absolute;
}

@media (prefers-reduced-motion: reduce) {
  .celebration-enter-active,
  .celebration-leave-active {
    transition: opacity 0.15s ease;
  }
}
</style>
