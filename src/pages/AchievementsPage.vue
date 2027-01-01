<template>
  <q-page class="page">
    <PageHeader title="Progress" subtitle="Your journey, daily rhythm, companion and rewards." />

    <div class="stack">
      <div class="tab-bar" role="tablist" aria-label="Progress sections">
        <button
          v-for="tab in tabs"
          :key="tab.value"
          type="button"
          class="tab-btn"
          :class="{ 'is-active': activeTab === tab.value }"
          role="tab"
          :aria-selected="activeTab === tab.value"
          @click="activeTab = tab.value"
        >
          <AppIcon :name="tab.icon" :size="15" />
          <span>{{ tab.label }}</span>
        </button>
      </div>

      <OverviewPanel v-show="activeTab === 'overview'" :active="activeTab === 'overview'" @navigate="activeTab = $event" />
      <ChallengesPanel v-show="activeTab === 'challenges'" :active="activeTab === 'challenges'" />
      <QuestsPanel v-show="activeTab === 'quests'" :active="activeTab === 'quests'" />
      <CompanionPanel v-show="activeTab === 'companion'" :active="activeTab === 'companion'" @navigate="activeTab = $event" />
      <ShopPanel v-show="activeTab === 'shop'" :active="activeTab === 'shop'" @navigate="activeTab = $event" />
      <ProtectPanel v-show="activeTab === 'protect'" :active="activeTab === 'protect'" />
      <HistoryPanel v-show="activeTab === 'history'" :active="activeTab === 'history'" />
      <BadgesPanel v-show="activeTab === 'badges'" :active="activeTab === 'badges'" />
    </div>
  </q-page>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import PageHeader from 'src/components/PageHeader.vue'
import AppIcon from 'src/components/AppIcon.vue'
import OverviewPanel from 'src/components/gamification/OverviewPanel.vue'
import ChallengesPanel from 'src/components/gamification/ChallengesPanel.vue'
import QuestsPanel from 'src/components/gamification/QuestsPanel.vue'
import CompanionPanel from 'src/components/gamification/CompanionPanel.vue'
import ShopPanel from 'src/components/gamification/ShopPanel.vue'
import ProtectPanel from 'src/components/gamification/ProtectPanel.vue'
import HistoryPanel from 'src/components/gamification/HistoryPanel.vue'
import BadgesPanel from 'src/components/gamification/BadgesPanel.vue'
import { useGamificationStore } from 'src/stores/gamification'

const tabs = [
  { value: 'overview', label: 'Overview', icon: 'home' },
  { value: 'challenges', label: 'Daily', icon: 'target' },
  { value: 'quests', label: 'Quests', icon: 'flag' },
  { value: 'companion', label: 'Companion', icon: 'heart' },
  { value: 'shop', label: 'Shop', icon: 'gift' },
  { value: 'protect', label: 'Shields', icon: 'shield' },
  { value: 'history', label: 'History', icon: 'book-open' },
  { value: 'badges', label: 'Badges', icon: 'award' }
]

const activeTab = ref('overview')
const store = useGamificationStore()

onMounted(() => {
  if (!store.loaded) store.refresh()
})
</script>

<style scoped>
.tab-bar {
  display: flex;
  gap: 7px;
  overflow-x: auto;
  padding: 2px 2px 6px;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.tab-bar::-webkit-scrollbar {
  display: none;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  padding: 8px 12px;
  border-radius: 999px;
  border: 1.5px solid transparent;
  background: var(--surface, #fff);
  color: var(--text-soft, #8a7468);
  font-size: 0.73rem;
  font-weight: 750;
  cursor: pointer;
  box-shadow: var(--clay-shadow-sm, 0 3px 8px rgba(169, 120, 98, 0.12));
  transition: background 0.18s ease, color 0.18s ease, transform 0.15s ease;
}

.tab-btn:active {
  transform: scale(0.97);
}

.tab-btn.is-active {
  background: var(--clay, #a97862);
  border-color: var(--clay-strong, #8f614e);
  color: var(--on-clay, #ffffff);
}
</style>
