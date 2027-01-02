<template>
  <nav ref="navEl" class="journal-nav" :role="controlled ? 'tablist' : undefined" aria-label="Journal sections">
    <button
      v-for="tab in tabs"
      :key="tab.key"
      type="button"
      class="chip journal-nav__chip"
      :class="{ 'chip--active': isActive(tab) }"
      :role="controlled ? 'tab' : undefined"
      :aria-selected="controlled ? isActive(tab) : undefined"
      :aria-current="!controlled && isActive(tab) ? 'page' : undefined"
      @click="selectTab(tab)"
    >
      <component :is="tab.icon" :size="14" />
      {{ tab.label }}
    </button>
  </nav>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { LayoutGrid, NotebookPen, CalendarRange, ChartNoAxesCombined } from 'lucide-vue-next'

const props = defineProps({
  modelValue: { type: String, default: null }
})
const emit = defineEmits(['update:modelValue'])

const route = useRoute()
const router = useRouter()
const navEl = ref(null)

const tabs = [
  { key: 'overview', label: 'Overview', to: '/journal', icon: LayoutGrid },
  { key: 'entries', label: 'All entries', to: '/journal/entries', icon: NotebookPen },
  { key: 'year', label: 'Year in Pixels', to: '/journal/year-in-pixels', icon: CalendarRange },
  { key: 'mood', label: 'Mood Correlation', to: '/journal/mood-correlation', icon: ChartNoAxesCombined }
]

const controlled = computed(() => props.modelValue !== null)

function isActive(tab) {
  if (controlled.value) return props.modelValue === tab.key
  if (tab.to === '/journal') return route.path === '/journal' || route.path === '/journal/'
  return route.path === tab.to
}

function selectTab(tab) {
  if (controlled.value) {
    if (!isActive(tab)) emit('update:modelValue', tab.key)
    return
  }
  router.push(tab.to)
}

function revealActive(smooth = true) {
  const root = navEl.value
  if (!root) return
  const active = root.querySelector('.chip--active')
  if (!active) return
  const rootRect = root.getBoundingClientRect()
  const activeRect = active.getBoundingClientRect()
  const fullyVisible = activeRect.left >= rootRect.left + 8 && activeRect.right <= rootRect.right - 8
  if (fullyVisible) return
  const activeCenter = activeRect.left - rootRect.left + root.scrollLeft + activeRect.width / 2
  const target = Math.max(0, activeCenter - root.clientWidth / 2)
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  root.scrollTo({ left: target, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' })
}

watch(
  () => [props.modelValue, route.path],
  () => nextTick(() => revealActive(false)),
  { immediate: true }
)
</script>

<style scoped>
.journal-nav {
  display: flex;
  gap: 7px;
  overflow-x: auto;
  padding: 2px 2px 4px;
  margin-bottom: 2px;
  scrollbar-width: none;
}

.journal-nav::-webkit-scrollbar {
  display: none;
}

.journal-nav__chip {
  flex-shrink: 0;
  gap: 5px;
  white-space: nowrap;
}
</style>
