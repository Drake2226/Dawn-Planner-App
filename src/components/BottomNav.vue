<template>
  <nav class="bottom-nav" aria-label="Main navigation">
    <router-link
      v-for="item in items"
      :key="item.key"
      :to="item.to"
      class="nav-item"
      :class="{ active: active === item.key }"
      :aria-current="active === item.key ? 'page' : undefined"
    >
      <span class="nav-icon">
        <component :is="item.icon" :size="20" :stroke-width="2.3" />
      </span>
      <span class="nav-label">{{ item.label }}</span>
    </router-link>
  </nav>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { House, CalendarCheck, Sprout, NotebookPen, LayoutGrid } from 'lucide-vue-next'

const route = useRoute()

const items = [
  { key: 'home', label: 'Home', to: '/', icon: House },
  { key: 'planner', label: 'Planner', to: '/planner', icon: CalendarCheck },
  { key: 'habits', label: 'Habits', to: '/habits', icon: Sprout },
  { key: 'journal', label: 'Journal', to: '/journal', icon: NotebookPen },
  { key: 'more', label: 'More', to: '/more', icon: LayoutGrid }
]

const active = computed(() => {
  const nav = route.meta?.nav
  return ['home', 'planner', 'habits', 'journal', 'more'].includes(nav) ? nav : 'more'
})
</script>
