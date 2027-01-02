<template>
  <q-page class="page page--with-fab">
    <PageHeader :title="header.title" :subtitle="header.subtitle">
      <template #actions>
        <button
          v-if="header.action"
          type="button"
          class="icon-btn"
          :class="{ 'icon-btn--primary': header.action.primary }"
          :aria-label="header.action.label"
          @click="header.action.run()"
        >
          <component :is="header.action.icon" :size="20" />
        </button>
      </template>
    </PageHeader>

    <JournalNav v-model="activeTab" />

    <KeepAlive>
      <component :is="activePanel" ref="panelRef" :embedded="true" />
    </KeepAlive>
  </q-page>
</template>

<script setup>
import { ref, computed, provide, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Plus, Palette } from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import JournalOverviewPanel from 'src/components/journal/JournalOverviewPanel.vue'
import JournalPage from 'src/pages/JournalPage.vue'
import YearInPixelsPage from 'src/pages/YearInPixelsPage.vue'
import MoodCorrelationPage from 'src/pages/MoodCorrelationPage.vue'

const TAB_KEYS = ['overview', 'entries', 'year', 'mood']

const route = useRoute()
const panelRef = ref(null)
const entryIntent = ref(null)
let intentSeq = 0

const panels = {
  overview: JournalOverviewPanel,
  entries: JournalPage,
  year: YearInPixelsPage,
  mood: MoodCorrelationPage
}

const headers = {
  overview: {
    title: 'Journal',
    subtitle: 'Your private place to reflect, remember and notice.',
    action: { icon: Plus, label: 'Write journal entry', primary: true, run: () => panelRef.value?.openWrite?.() }
  },
  entries: {
    title: 'Journal & Mood',
    subtitle: 'A private space for your thoughts.',
    action: { icon: Plus, label: 'New journal entry', primary: true, run: () => panelRef.value?.openNewEntry?.() }
  },
  year: {
    title: 'Year in Pixels',
    subtitle: 'A year of feelings, one square at a time.',
    action: { icon: Palette, label: 'Customize mood colors and labels', run: () => panelRef.value?.openCustomize?.() }
  },
  mood: {
    title: 'Mood Correlation',
    subtitle: 'Gentle patterns from your own records — never a diagnosis.'
  }
}

function tabFromQuery() {
  const tab = String(route.query.tab || '')
  if (TAB_KEYS.includes(tab)) return tab
  if (route.query.entry || route.query.date || route.query.new) return 'entries'
  return 'overview'
}

const activeTab = ref(tabFromQuery())
const activePanel = computed(() => panels[activeTab.value])
const header = computed(() => headers[activeTab.value] || headers.overview)

function sendEntryIntent(intent) {
  entryIntent.value = { ...intent, nonce: ++intentSeq }
}

function selectTab(tab) {
  if (!TAB_KEYS.includes(tab)) return
  activeTab.value = tab
}

function selectTabWithIntent(tab, intent) {
  if (!TAB_KEYS.includes(tab)) return
  activeTab.value = tab
  if (tab === 'entries' && intent) sendEntryIntent(intent)
}

provide('journalTabs', {
  activeTab: computed(() => activeTab.value),
  entryIntent,
  selectTab: selectTabWithIntent
})

watch(
  () => [route.query.tab, route.query.entry, route.query.date, route.query.new],
  () => {
    if (route.path !== '/journal' && route.path !== '/journal/') return
    const tab = tabFromQuery()
    if (route.query.tab || route.query.entry || route.query.date || route.query.new) activeTab.value = tab
    if (route.query.entry || route.query.date || route.query.new) {
      sendEntryIntent({
        entry: route.query.entry,
        date: route.query.date,
        new: route.query.new ? '1' : ''
      })
    }
  },
  { immediate: true }
)
</script>
