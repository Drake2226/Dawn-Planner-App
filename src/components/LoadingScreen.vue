<template>
  <div class="loading-screen" role="status" aria-live="polite" aria-label="Loading Dawn Planner">
    <div class="load-backdrop" aria-hidden="true">
      <span class="load-blob load-blob--peach"></span>
      <span class="load-blob load-blob--lavender"></span>
      <span class="load-sun"></span>
    </div>

    <div class="load-content">
      <div class="load-mark">
        <span class="load-aura" aria-hidden="true"></span>
        <BrandMark :size="104" />
      </div>

      <p class="eyebrow load-eyebrow">Private · Local · Yours</p>
      <h1 class="boot-title load-title">Dawn Planner</h1>
      <p class="load-stage">{{ stage }}</p>

      <div class="load-progress" aria-hidden="true">
        <div class="load-progress-fill" :style="{ width: `${progress}%` }">
          <span class="load-progress-shimmer"></span>
        </div>
      </div>
      <p class="load-privacy tiny">Everything stays on this device.</p>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import BrandMark from 'src/components/BrandMark.vue'
import { useUiStore } from 'src/stores/ui'

const ui = useUiStore()

const stage = computed(() => ui.bootStep || 'Waking up your planner…')
const progress = computed(() => {
  const value = Number(ui.bootProgress) || 0
  return Math.max(6, Math.min(100, value))
})

onMounted(() => {
  // Drop the static pre-mount splash from index.html once the real screen paints.
  const splash = document.getElementById('app-splash')
  if (splash) splash.remove()
})
</script>

<style scoped>
.loading-screen {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(32px + env(safe-area-inset-top, 0px)) 24px calc(32px + env(safe-area-inset-bottom, 0px));
  background: var(--bg);
  box-sizing: border-box;
  overflow: hidden;
}

.load-backdrop {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.load-blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(46px);
  opacity: 0.5;
}

.load-blob--peach {
  width: 260px;
  height: 260px;
  top: -70px;
  left: -80px;
  background: var(--peach);
  animation: load-drift-a 9s ease-in-out infinite alternate;
}

.load-blob--lavender {
  width: 280px;
  height: 280px;
  right: -90px;
  bottom: -90px;
  background: var(--lavender);
  animation: load-drift-b 11s ease-in-out infinite alternate;
}

.load-sun {
  position: absolute;
  left: 50%;
  top: 40%;
  width: 320px;
  height: 320px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--butter), transparent 68%);
  opacity: 0.55;
  transform: translate(-50%, -50%);
  animation: load-breathe 4.2s ease-in-out infinite;
}

.load-content {
  position: relative;
  width: 100%;
  max-width: 320px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
}

.load-mark {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 10px;
  animation: load-mark-in 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) both;
}

.load-aura {
  position: absolute;
  inset: -12px;
  border-radius: 36px;
  border: 2px solid var(--clay-soft);
  opacity: 0;
  animation: load-aura 2.4s ease-out 0.35s infinite;
}

.load-eyebrow {
  margin: 0;
  animation: load-rise 0.55s ease 0.18s both;
}

.load-title {
  margin: 0;
  font-size: 1.75rem;
  animation: load-rise 0.55s ease 0.26s both;
}

.load-stage {
  margin: 2px 0 12px;
  min-height: 1.4em;
  font-size: 0.86rem;
  font-weight: 650;
  color: var(--text-soft);
  animation: load-rise 0.55s ease 0.34s both;
}

.load-progress {
  width: 190px;
  height: 10px;
  border-radius: 999px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  overflow: hidden;
  animation: load-rise 0.55s ease 0.4s both;
}

.load-progress-fill {
  position: relative;
  height: 100%;
  min-width: 10px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--butter), var(--peach) 55%, var(--clay));
  box-shadow: 1px 1px 3px rgba(169, 120, 98, 0.25);
  overflow: hidden;
  transition: width 0.5s cubic-bezier(0.22, 1, 0.36, 1);
}

.load-progress-shimmer {
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 20%, rgba(255, 255, 255, 0.55) 50%, transparent 80%);
  transform: translateX(-100%);
  animation: load-shimmer 1.6s ease-in-out infinite;
}

.load-privacy {
  margin: 2px 0 0;
  color: var(--text-faint);
  font-weight: 650;
  animation: load-rise 0.55s ease 0.5s both;
}

@keyframes load-mark-in {
  from {
    opacity: 0;
    transform: translateY(12px) scale(0.82) rotate(-4deg);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1) rotate(0deg);
  }
}

@keyframes load-rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes load-aura {
  0% {
    transform: scale(0.86);
    opacity: 0.85;
  }
  70%,
  100% {
    transform: scale(1.18);
    opacity: 0;
  }
}

@keyframes load-breathe {
  0%,
  100% {
    opacity: 0.45;
    transform: translate(-50%, -50%) scale(0.94);
  }
  50% {
    opacity: 0.8;
    transform: translate(-50%, -50%) scale(1.06);
  }
}

@keyframes load-drift-a {
  from {
    transform: translate(0, 0);
  }
  to {
    transform: translate(26px, 22px);
  }
}

@keyframes load-drift-b {
  from {
    transform: translate(0, 0);
  }
  to {
    transform: translate(-24px, -18px);
  }
}

@keyframes load-shimmer {
  0% {
    transform: translateX(-100%);
  }
  60%,
  100% {
    transform: translateX(100%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .load-mark,
  .load-aura,
  .load-sun,
  .load-blob,
  .load-eyebrow,
  .load-title,
  .load-stage,
  .load-progress,
  .load-privacy,
  .load-progress-shimmer {
    animation: none !important;
  }

  .load-progress-fill {
    transition: none;
  }
}
</style>
