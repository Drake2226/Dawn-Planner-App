<template>
  <nav class="journal-nav" aria-label="Journal sections">
    <button
      v-for="tab in tabs"
      :key="tab.to"
      type="button"
      class="chip journal-nav__chip"
      :class="{ 'chip--active': isActive(tab) }"
      :aria-current="isActive(tab) ? 'page' : undefined"
      @click="router.push(tab.to)"
    >
      <component :is="tab.icon" :size="14" />
      {{ tab.label }}
    </button>
  </nav>
</template>

<script setup>
import { useRoute, useRouter } from 'vue-router'
import { LayoutGrid, NotebookPen, CalendarRange, ChartNoAxesCombined } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()

const tabs = [
  { label: 'Overview', to: '/journal', icon: LayoutGrid },
  { label: 'All entries', to: '/journal/entries', icon: NotebookPen },
  { label: 'Year in Pixels', to: '/journal/year-in-pixels', icon: CalendarRange },
  { label: 'Mood Correlation', to: '/journal/mood-correlation', icon: ChartNoAxesCombined }
]

function isActive(tab) {
  if (tab.to === '/journal') return route.path === '/journal' || route.path === '/journal/'
  return route.path === tab.to
}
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
