<template>
  <div class="ai-section-nav">
    <nav ref="scrollerEl" class="chip-row ai-section-nav__row" aria-label="Dawn AI sections">
      <router-link
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        class="chip ai-section-nav__chip"
        :class="{ 'chip--active': isActive(item) }"
        :aria-current="isActive(item) ? 'page' : undefined"
      >
        <component :is="item.icon" :size="14" aria-hidden="true" />
        <span>{{ item.label }}</span>
      </router-link>
    </nav>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Sparkles, Sun, Wallet, Sprout, NotebookPen, CalendarRange, Settings2 } from 'lucide-vue-next'

const route = useRoute()
const scrollerEl = ref(null)

const items = [
  { label: 'Hub', to: '/ai', icon: Sparkles, exact: true },
  { label: 'Daily', to: '/ai/daily', icon: Sun },
  { label: 'Budget', to: '/ai/budget', icon: Wallet },
  { label: 'Habits', to: '/ai/habits', icon: Sprout },
  { label: 'Journal', to: '/ai/journal', icon: NotebookPen },
  { label: 'Weekly', to: '/ai/weekly', icon: CalendarRange },
  { label: 'Settings', to: '/ai/settings', icon: Settings2 }
]

function isActive(item) {
  const path = String(route.path || '')
  if (item.exact) return path === item.to
  return path === item.to || path.startsWith(`${item.to}/`)
}

function revealActive(smooth = true) {
  const root = scrollerEl.value
  if (!root) return
  const active = root.querySelector('.chip--active')
  if (!active) return
  const rootRect = root.getBoundingClientRect()
  const activeRect = active.getBoundingClientRect()
  const fullyVisible = activeRect.left >= rootRect.left + 12 && activeRect.right <= rootRect.right - 12
  if (fullyVisible) return
  const activeCenter = activeRect.left - rootRect.left + root.scrollLeft + activeRect.width / 2
  const target = Math.max(0, activeCenter - root.clientWidth / 2)
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  root.scrollTo({ left: target, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' })
}

function handleResize() {
  revealActive(false)
}

watch(() => route.path, () => {
  nextTick(() => revealActive(true))
})

onMounted(() => {
  nextTick(() => revealActive(false))
  window.addEventListener('resize', handleResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
})
</script>

<style scoped>
.ai-section-nav {
  position: relative;
}
.ai-section-nav__row {
  gap: 7px;
  padding: 2px 2px 4px;
  margin: 0 0 2px;
  scrollbar-width: none;
}
.ai-section-nav__row::-webkit-scrollbar {
  display: none;
}
.ai-section-nav__chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  text-decoration: none;
  font-size: 0.76rem;
  padding: 7px 12px;
  flex-shrink: 0;
  white-space: nowrap;
}
</style>
