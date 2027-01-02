<template>
  <q-page class="page page--with-fab">
    <PageHeader title="More" subtitle="Everything else, neatly in one place." />

    <div class="stack">
      <!-- Search shortcut -->
      <button type="button" class="more-search" aria-label="Search everything" @click="router.push('/search')">
        <Search :size="18" class="more-search__icon" />
        <span class="grow">Search tasks, journal, events, books…</span>
        <kbd>Go</kbd>
      </button>

      <!-- Profile / progress hero -->
      <ClayCard tone="lavender" padding="md" class="more-hero" interactive role="button" tabindex="0" @click="goProgress" @keydown.enter="goProgress">
        <span class="more-hero__blob" aria-hidden="true"></span>
        <div class="more-hero__row">
          <BrandMark :size="54" />
          <div class="grow">
            <p class="eyebrow">Your planner</p>
            <h2 class="more-hero__title">{{ settings.name ? settings.name : 'Dawn Planner' }}</h2>
            <p class="more-hero__sub">
              {{ settings.gamification ? (level ? `Level ${level.level} · ${level.xp} XP` : 'Your progress lives here') : 'Personal growth, quietly tracked' }}
            </p>
          </div>
          <ProgressRing
            v-if="settings.gamification && level"
            :value="level.progressPercent"
            :size="62"
            :stroke="6.5"
            color="#A97862"
            aria-label="Progress to next level"
          >
            <span class="more-hero__level">{{ level.level }}</span>
          </ProgressRing>
          <span v-else class="icon-bubble more-hero__icon"><Sparkles :size="22" /></span>
        </div>
        <p v-if="settings.gamification && level" class="more-hero__hint">
          {{ level.xpRemaining }} XP to level {{ level.level + 1 }} · Tap to see achievements
        </p>
      </ClayCard>

      <!-- Module sections -->
      <section v-for="section in sections" :key="section.title">
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">{{ section.title }}</h2>
        </div>
        <div class="more-grid">
          <ClayCard
            v-for="item in section.items"
            :key="item.to"
            padding="sm"
            interactive
            role="button"
            tabindex="0"
            class="more-tile"
            @click="openMoreItem(item)"
            @keydown.enter="openMoreItem(item)"
          >
            <div class="more-tile__top">
              <span class="more-tile__icon" :style="{ background: item.bg, color: 'var(--tone-ink)' }">
                <component :is="item.icon" :size="21" />
              </span>
              <ChevronRight :size="18" class="muted" />
            </div>
            <p class="more-tile__title">{{ item.label }}</p>
            <p class="more-tile__desc">{{ item.desc }}</p>
            <span v-if="item.count > 0" class="badge more-tile__badge">{{ item.count }}</span>
          </ClayCard>
        </div>
      </section>

      <!-- Settings -->
      <div class="section-head" style="margin: 4px 2px 0">
        <h2 class="section-title">Preferences</h2>
      </div>
      <ClayCard padding="sm" interactive role="button" tabindex="0" @click="router.push('/settings')" @keydown.enter="router.push('/settings')">
        <div class="more-setting-row">
          <span class="more-tile__icon" style="background: var(--sky); color: var(--tone-ink)">
            <Settings :size="21" />
          </span>
          <div class="grow">
            <p class="more-tile__title" style="margin-top: 0">Settings</p>
            <p class="more-tile__desc">Theme, currency, formats, notifications, app lock, backup & restore.</p>
          </div>
          <ChevronRight :size="18" class="muted" />
        </div>
      </ClayCard>
      <ClayCard padding="sm" interactive role="button" tabindex="0" @click="router.push('/ai/settings')" @keydown.enter="router.push('/ai/settings')">
        <div class="more-setting-row">
          <span class="more-tile__icon" style="background: var(--lavender); color: var(--tone-ink)">
            <Settings2 :size="21" />
          </span>
          <div class="grow">
            <p class="more-tile__title" style="margin-top: 0">Dawn AI settings</p>
            <p class="more-tile__desc">AI gateway, sharing switches, journal consent, privacy and generated data.</p>
          </div>
          <ChevronRight :size="18" class="muted" />
        </div>
      </ClayCard>

      <!-- Privacy note -->
      <ClayCard padding="sm" class="privacy-card">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink)">
            <ShieldCheck :size="17" />
          </span>
          <div class="grow">
            <p class="strong" style="font-size: 0.88rem">Private by design</p>
            <p class="tiny" style="margin-top: 2px; line-height: 1.45">
              No accounts, no cloud, no tracking. All your records stay in a local database on this device.
              <template v-if="totalRecords >= 0"> {{ totalRecords }} {{ totalRecords === 1 ? 'record' : 'records' }} stored locally.</template>
            </p>
          </div>
        </div>
      </ClayCard>
    </div>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Search, Sparkles, ChevronRight, Settings, Settings2, ShieldCheck, CalendarDays, CalendarRange, BookOpen, Target,
  Wallet, HeartPulse, Trophy, Bell, Zap, Dumbbell, Utensils, Apple, Pill, Inbox, Sun, Sprout, NotebookPen, ShoppingBasket
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import BrandMark from 'src/components/BrandMark.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { levelInfo } from 'src/utils/gamification'
import { getProgress } from 'src/database/repositories/gamificationRepository'
import { countAllRecords } from 'src/services/BackupService'

const router = useRouter()
const settings = useSettingsStore()
const ui = useUiStore()

const progress = ref(null)
const counts = ref({})
const totalRecords = ref(-1)

const level = computed(() => (progress.value ? levelInfo(progress.value.xp) : null))

const sections = computed(() => [
  {
    title: 'Dawn AI',
    items: [
      { label: 'Dawn AI Hub', desc: 'Ask, command and open every AI feature', icon: Sparkles, bg: '#DCD2FF', to: '/ai', count: 0 },
      { label: 'Daily Planning', desc: 'Priorities and focus blocks around real commitments', icon: Sun, bg: '#FFC9B5', to: '/ai/daily', count: 0 },
      { label: 'Budget Intelligence', desc: 'Spending patterns, anomalies and forecasts', icon: Wallet, bg: '#FFE8A8', to: '/ai/budget', count: 0 },
      { label: 'Habit Intelligence', desc: 'Consistency patterns and goal links', icon: Sprout, bg: '#C9EBD9', to: '/ai/habits', count: 0 },
      { label: 'Journal Intelligence', desc: 'Consent-first reflections, never diagnoses', icon: NotebookPen, bg: '#F5C9D9', to: '/ai/journal', count: 0 },
      { label: 'Weekly Life Review', desc: 'Your week compared with real records', icon: CalendarRange, bg: '#C9E1FA', to: '/ai/weekly', count: 0 }
    ]
  },
  {
    title: 'Plan & reflect',
    items: [
      { label: 'Calendar', desc: 'Events, tasks and reminders together', icon: CalendarDays, bg: '#C9E1FA', to: '/calendar', count: (counts.value.events || 0) + (counts.value.tasks || 0) },
      { label: 'Weekly Planner', desc: 'Your week, goals and reflection', icon: CalendarRange, bg: '#DCD2FF', to: '/weekly', count: 0 },
      { label: 'Reading', desc: 'Books, logs and reading goals', icon: BookOpen, bg: '#FFC9B5', to: '/reading', count: counts.value.books || 0 },
      { label: 'Goals & Vision', desc: 'Milestones and vision board', icon: Target, bg: '#C9EBD9', to: '/goals', count: counts.value.personal_goals || 0 }
    ]
  },
  {
    title: 'Productivity',
    items: [
      { label: 'Productivity Center', desc: 'Focus, matrix, kanban, time blocks, quick tasks', icon: Zap, bg: '#DCD2FF', to: '/productivity', count: 0 },
      { label: 'Capture Inbox', desc: 'Unprocessed notes, ideas and captures', icon: Inbox, bg: '#C9E1FA', to: '/inbox', count: counts.value.quick_captures || 0 }
    ]
  },
  {
    title: 'Wellness',
    items: [
      { label: 'Workout Tracker', desc: 'Sessions, exercises, routines and records', icon: Dumbbell, bg: '#FFC9B5', to: '/wellness/workouts', count: counts.value.workout_sessions || 0 },
      { label: 'Meal Planner', desc: 'Weekly meal plans, templates and shopping list', icon: Utensils, bg: '#C9EBD9', to: '/wellness/meals', count: counts.value.meal_plans || 0 },
      { label: 'Food Diary', desc: 'Food database, meals and nutrition totals', icon: Apple, bg: '#FFE8A8', to: '/wellness/food-diary', count: counts.value.food_diary_entries || 0 },
      { label: 'Medications', desc: 'Schedules, reminders and intake history', icon: Pill, bg: '#DCD2FF', to: '/wellness/medications', count: counts.value.medications || 0 },
      { label: 'Self-Care', desc: 'Activities, routines and completion tracking', icon: Sparkles, bg: '#F5C9D9', to: '/wellness/self-care', count: counts.value.self_care_routines || 0 }
    ]
  },
  {
    title: 'Care & growth',
    items: [
      { label: 'AI Shopping', desc: 'Nearby stores, price comparison and budget planner', icon: ShoppingBasket, bg: '#C9EBD9', to: '/finance/shopping', count: 0 },
      { label: 'Finance', desc: 'Budgets, spending and savings', icon: Wallet, bg: '#FFE8A8', to: '/finance', count: counts.value.transactions || 0 },
      { label: 'Wellness', desc: 'Water, sleep and mindfulness', icon: HeartPulse, bg: '#F5C9D9', to: '/wellness', count: (counts.value.wellness_logs || 0) + (counts.value.sleep_logs || 0) },
      { label: 'Achievements', desc: 'XP, levels and badges', icon: Trophy, bg: '#DCD2FF', to: '/achievements', count: 0 },
      { label: 'Reminders', desc: 'Local notifications and schedules', icon: Bell, bg: '#C9E1FA', to: '/reminders', count: counts.value.notification_records || 0 }
    ]
  }
])

function openMoreItem(item) {
  if (item.to === '/finance/shopping') router.push({ path: item.to, query: { from: 'more' } })
  else router.push(item.to)
}

function goProgress() {
  router.push(settings.gamification ? '/achievements' : '/settings')
}

async function loadData() {
  try {
    const [progressRow, summary] = await Promise.all([getProgress(), countAllRecords()])
    progress.value = progressRow
    counts.value = summary?.counts || {}
    totalRecords.value = Number(summary?.total || 0)
  } catch (err) {
    console.error('[Dawn Planner] More overview failed to load:', err)
  }
}

onMounted(loadData)
watch(() => ui.tick, loadData)
watch(() => settings.gamification, loadData)
</script>

<style scoped>
.more-search {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 50px;
  padding: 0 12px 0 16px;
  border: 0;
  border-radius: 18px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
  font: inherit;
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
  transition: box-shadow 0.15s ease;
}

.more-search:focus-visible {
  outline: none;
  box-shadow: var(--clay-inset), 0 0 0 2px var(--clay);
}

.more-search:active {
  box-shadow: var(--clay-inset), 0 0 0 2px var(--clay);
}

.more-search__icon {
  flex-shrink: 0;
  color: var(--text-faint);
}

.more-search span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more-search kbd {
  flex-shrink: 0;
  font: inherit;
  font-size: 0.66rem;
  font-weight: 800;
  color: var(--text-soft);
  background: var(--surface-strong);
  border-radius: 9px;
  padding: 4px 8px;
  box-shadow: none;
}

.more-hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

.more-hero__blob {
  position: absolute;
  width: 150px;
  height: 150px;
  border-radius: 50%;
  right: -52px;
  top: -68px;
  background: rgba(255, 255, 255, 0.25);
  pointer-events: none;
  z-index: 0;
}

.more-hero__row {
  display: flex;
  align-items: center;
  gap: 12px;
  position: relative;
  z-index: 1;
}

.more-hero__title {
  font-size: 1.15rem;
  font-weight: 800;
  line-height: 1.22;
  color: var(--tone-ink);
  margin-top: 2px;
  overflow-wrap: anywhere;
}

.more-hero__sub {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--tone-ink-soft);
  margin-top: 2px;
}

.more-hero :deep(.progress-ring__track) {
  stroke: rgba(255, 255, 255, 0.45);
}

.more-hero :deep(.progress-ring__label) {
  color: var(--tone-ink);
}

.more-hero__level {
  font-size: 1.02rem;
  font-weight: 800;
  line-height: 1;
}

.more-hero__icon {
  background: rgba(255, 255, 255, 0.4);
  color: var(--tone-ink);
  box-shadow: none;
  flex-shrink: 0;
}

.more-hero__hint {
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--tone-ink-soft);
  margin-top: 11px;
  position: relative;
  z-index: 1;
}

.more-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.more-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 128px;
  border-radius: 22px;
}

.more-tile__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 10px;
}

.more-tile__icon {
  width: 42px;
  height: 42px;
  border-radius: 15px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: none;
}

.more-tile__title {
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--text);
}

.more-tile__desc {
  font-size: 0.7rem;
  font-weight: 600;
  line-height: 1.35;
  color: var(--text-soft);
  margin-top: 3px;
}

.more-tile__badge {
  position: absolute;
  top: 12px;
  right: 34px;
  background: var(--surface-muted);
  color: var(--text-soft);
  font-size: 0.62rem;
  padding: 2px 7px;
}

.more-setting-row {
  display: flex;
  align-items: center;
  gap: 11px;
}

.privacy-card {
  border-radius: 20px;
}

.center {
  text-align: center;
}
</style>
