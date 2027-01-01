<template>
  <div class="stack">
    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Counting your wins…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not load badges"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else>
      <div class="stat-grid">
        <StatTile label="Badges earned" :value="`${unlockedCount}/${achievements.length}`" :icon="Award" icon-bg="var(--butter)" />
        <StatTile label="Badge XP" :value="number(badgeXp)" :icon="Sparkles" icon-bg="var(--lavender)" />
      </div>

      <button type="button" class="btn btn-soft btn-block" :disabled="checking || !settings.gamification" @click="checkBadges">
        <LoaderCircle v-if="checking" :size="16" class="spin" />
        <Award v-else :size="16" />
        {{ checking ? 'Checking…' : 'Check for new badges' }}
      </button>

      <div class="chip-row" role="group" aria-label="Filter badges">
        <button
          v-for="option in filterOptions"
          :key="option.value"
          type="button"
          class="chip"
          :class="{ 'chip--active': filter === option.value }"
          :aria-pressed="filter === option.value"
          @click="filter = option.value"
        >
          {{ option.label }}
          <template v-if="option.value === 'all'"> ({{ achievements.length }})</template>
          <template v-else-if="option.value === 'unlocked'"> ({{ unlockedCount }})</template>
          <template v-else> ({{ achievements.length - unlockedCount }})</template>
        </button>
      </div>

      <div v-if="visibleAchievements.length" class="badge-grid">
        <div
          v-for="badge in visibleAchievements"
          :key="badge.id"
          class="badge-tile"
          :class="[
            { 'is-locked': !badge.unlocked_at },
            store.badgeFrame ? `frame-${store.badgeFrame}` : ''
          ]"
        >
          <span class="badge-icon">
            <AppIcon :name="badge.icon" :size="24" />
          </span>
          <p class="badge-title">{{ badge.title }}</p>
          <p class="badge-desc">{{ badge.description }}</p>
          <div class="badge-foot">
            <span class="badge-xp">+{{ badge.xp_reward }} XP</span>
            <span v-if="badge.unlocked_at" class="badge-date">{{ date(badge.unlocked_at) }}</span>
            <span v-else class="badge-lock"><Lock :size="11" /> Locked</span>
          </div>
        </div>
      </div>

      <ClayCard v-else padding="lg">
        <EmptyState
          :icon="Award"
          :title="filter === 'unlocked' ? 'No badges earned yet' : filter === 'locked' ? 'Every badge is unlocked' : 'No badges available'"
          :text="filter === 'unlocked' ? 'Complete a task, keep a habit, or finish a book to earn your first badge.' : 'Beautiful work. More badges will arrive as the app grows.'"
          :show-plus="false"
        />
      </ClayCard>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { Award, Sparkles, LoaderCircle, Lock, CircleAlert } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useGamificationStore } from 'src/stores/gamification'
import { useFormat } from 'src/composables/useFormat'
import { listAchievements } from 'src/database/repositories/gamificationRepository'
import { evaluateAchievements } from 'src/services/GamificationService'

const props = defineProps({
  active: { type: Boolean, default: false }
})

const ui = useUiStore()
const settings = useSettingsStore()
const store = useGamificationStore()
const { number, date } = useFormat()

const filterOptions = [
  { value: 'all', label: 'All' },
  { value: 'unlocked', label: 'Earned' },
  { value: 'locked', label: 'Locked' }
]

const loading = ref(true)
const loaded = ref(false)
const checking = ref(false)
const error = ref('')
const filter = ref('all')
const achievements = ref([])

const unlockedCount = computed(() => achievements.value.filter(badge => Boolean(badge.unlocked_at)).length)
const badgeXp = computed(() =>
  achievements.value
    .filter(badge => Boolean(badge.unlocked_at))
    .reduce((total, badge) => total + (Number(badge.xp_reward) || 0), 0)
)
const visibleAchievements = computed(() => {
  if (filter.value === 'unlocked') return achievements.value.filter(badge => Boolean(badge.unlocked_at))
  if (filter.value === 'locked') return achievements.value.filter(badge => !badge.unlocked_at)
  return achievements.value
})

async function checkBadges() {
  if (checking.value) return
  checking.value = true
  try {
    const unlocked = await evaluateAchievements()
    ui.notify(
      unlocked.length
        ? `${unlocked.length} new ${unlocked.length === 1 ? 'badge' : 'badges'} unlocked!`
        : 'No new badges yet — keep going.',
      unlocked.length ? 'success' : 'info',
      3200
    )
    await store.refresh()
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not check for badges.', 'error')
  } finally {
    checking.value = false
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    achievements.value = (await listAchievements()) || []
    loaded.value = true
    if (!store.loaded) await store.refresh()
  } catch (err) {
    error.value = err?.message || 'Could not load badges.'
  } finally {
    loading.value = false
  }
}

onMounted(() => { if (props.active) load() })
watch(() => props.active, active => { if (active) load() })
watch(() => ui.tick, () => { if (props.active) load() })
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.badge-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.badge-tile {
  position: relative;
  background: var(--surface, #fff);
  border-radius: 20px;
  padding: 14px;
  box-shadow: var(--clay-shadow, 0 6px 16px rgba(169, 120, 98, 0.14));
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-height: 168px;
  border: 2px solid transparent;
}

.badge-tile.frame-gilded {
  border-color: #e6c26a;
  box-shadow: 0 0 0 2px rgba(244, 198, 79, 0.28), var(--clay-shadow, 0 6px 16px rgba(169, 120, 98, 0.14));
  background: linear-gradient(180deg, rgba(255, 244, 214, 0.45), var(--surface, #fff) 55%);
}

.badge-tile.frame-blossom {
  border-color: #e5a9bd;
  box-shadow: 0 0 0 2px rgba(229, 169, 189, 0.24), var(--clay-shadow, 0 6px 16px rgba(169, 120, 98, 0.14));
  background: linear-gradient(180deg, rgba(250, 222, 233, 0.42), var(--surface, #fff) 55%);
}

.badge-tile.is-locked {
  filter: saturate(0.55);
}

.is-locked .badge-title {
  color: var(--text-soft, #8a7468);
}

.is-locked .badge-desc {
  color: var(--text-faint, #a9998f);
}

.badge-icon {
  width: 44px;
  height: 44px;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(145deg, var(--butter, #ffe8a8), var(--peach, #ffd9c2));
  color: var(--tone-ink, #4c3a32);
  box-shadow: 3px 4px 10px rgba(169, 120, 98, 0.18);
  margin-bottom: 3px;
}

.is-locked .badge-icon {
  background: var(--surface-muted, #f5ede7);
  color: var(--text-faint, #a9998f);
}

.badge-title {
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--text, #4c3a32);
}

.badge-desc {
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-soft, #8a7468);
  flex: 1;
}

.badge-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 4px;
}

.badge-xp {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
}

.badge-date,
.badge-lock {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 0.64rem;
  font-weight: 700;
  color: var(--text-faint, #a9998f);
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
