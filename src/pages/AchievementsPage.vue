<template>
  <q-page class="page">
    <PageHeader title="Progress" subtitle="XP, levels and the badges you collect." />

    <div class="stack">
      <!-- Level hero -->
      <ClayCard tone="lavender" padding="lg" class="level-hero">
        <span class="hero-blob" aria-hidden="true"></span>
        <div class="hero-top">
          <ProgressRing :value="level.progressPercent" :size="92" :stroke="9" color="#A97862" aria-label="Progress to next level">
            <span class="hero-ring-text">{{ level.level }}<small>lvl</small></span>
          </ProgressRing>
          <div class="grow">
            <p class="eyebrow">{{ settings.gamification ? 'Your journey' : 'Gamification paused' }}</p>
            <h2 class="hero-heading">Level {{ level.level }}</h2>
            <p class="hero-sub">{{ number(level.xp) }} XP · {{ number(level.xpRemaining) }} XP to level {{ level.level + 1 }}</p>
            <ProgressBar :value="level.progressPercent" :height="8" color="#A97862" aria-label="XP progress to next level" style="margin-top: 9px" />
          </div>
        </div>

        <div class="hero-stats">
          <div class="hero-stat">
            <strong>{{ number(progress.tasks_completed) }}</strong>
            <span>tasks done</span>
          </div>
          <div class="hero-stat">
            <strong>{{ number(progress.habits_completed) }}</strong>
            <span>habit check-ins</span>
          </div>
          <div class="hero-stat">
            <strong>{{ number(progress.journals_written) }}</strong>
            <span>journals written</span>
          </div>
        </div>
      </ClayCard>

      <div class="stat-grid">
        <StatTile label="Badges earned" :value="`${unlockedCount}/${achievements.length}`" :icon="Award" icon-bg="var(--butter)" />
        <StatTile label="Badge XP" :value="number(badgeXp)" :icon="Sparkles" icon-bg="var(--lavender)" />
        <StatTile label="Level" :value="level.level" :icon="Crown" icon-bg="var(--peach)" :hint="`${number(level.xp)} total XP`" />
        <StatTile label="Next level" :value="`${level.progressPercent}%`" :icon="TrendingUp" icon-bg="var(--mint)" :hint="`${number(level.xpRemaining)} XP to go`" />
      </div>

      <!-- Gamification toggle -->
      <ClayCard padding="md">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Gamification</span>
            <span class="tiny">Earn XP for tasks, habits, reading, goals and wellness. Your data is unaffected either way.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="Boolean(settings.gamification)"
            aria-label="Toggle gamification"
            @click="toggleGamification"
          ></button>
        </div>
      </ClayCard>

      <!-- Check for badges -->
      <ClayCard padding="md" class="check-card">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink)">
            <Sparkles :size="17" />
          </span>
          <div class="grow">
            <p class="strong" style="font-size: 0.9rem">Badge check</p>
            <p class="tiny" style="margin-top: 2px">Look for badges you may have earned since your last visit.</p>
          </div>
        </div>
        <button type="button" class="btn btn-soft btn-sm btn-block" style="margin-top: 10px" :disabled="checking || !settings.gamification" @click="checkBadges">
          <LoaderCircle v-if="checking" :size="16" class="spin" />
          <Award v-else :size="16" />
          {{ checking ? 'Checking…' : 'Check for new badges' }}
        </button>
      </ClayCard>

      <!-- Filters -->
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

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Counting your wins…</p>
      </div>

      <template v-else>
        <div v-if="visibleAchievements.length" class="badge-grid">
          <div
            v-for="badge in visibleAchievements"
            :key="badge.id"
            class="badge-tile"
            :class="{ 'is-locked': !badge.unlocked_at }"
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
            :title="filter === 'unlocked' ? 'No badges earned yet' : 'Every badge is unlocked'"
            :text="filter === 'unlocked' ? 'Complete a task, keep a habit, or finish a book to earn your first badge.' : 'Beautiful work. More badges will arrive as the app grows.'"
            :show-plus="false"
          />
        </ClayCard>
      </template>
    </div>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { Award, Sparkles, Crown, TrendingUp, LoaderCircle, Lock } from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { levelInfo } from 'src/utils/gamification'
import { getProgress, listAchievements } from 'src/database/repositories/gamificationRepository'
import { evaluateAchievements } from 'src/services/GamificationService'

const ui = useUiStore()
const settings = useSettingsStore()
const { number, date } = useFormat()

const filterOptions = [
  { value: 'all', label: 'All' },
  { value: 'unlocked', label: 'Earned' },
  { value: 'locked', label: 'Locked' }
]

const loading = ref(true)
const loaded = ref(false)
const checking = ref(false)
const filter = ref('all')
const progress = ref({ xp: 0, tasks_completed: 0, habits_completed: 0, journals_written: 0 })
const achievements = ref([])

const level = computed(() => levelInfo(progress.value.xp))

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

async function toggleGamification() {
  try {
    await settings.update({ gamification: !settings.gamification })
    ui.notify(settings.gamification ? 'Gamification is on' : 'Gamification paused', 'info')
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update gamification.', 'error')
  }
}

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
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not check for badges.', 'error')
  } finally {
    checking.value = false
  }
}

async function load() {
  loading.value = true
  try {
    const [progressRow, badges] = await Promise.all([getProgress(), listAchievements()])
    progress.value = progressRow
    achievements.value = badges
    loaded.value = true
  } catch (err) {
    ui.notify(err?.message || 'Could not load your progress.', 'error')
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(() => ui.tick, load)
</script>

<style scoped>
.level-hero {
  position: relative;
  overflow: hidden;
}

.hero-blob {
  position: absolute;
  width: 190px;
  height: 190px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.34);
  top: -75px;
  right: -55px;
  pointer-events: none;
}

.hero-top {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
}

.hero-ring-text {
  font-size: 1.35rem;
  font-weight: 800;
  color: var(--tone-ink);
  line-height: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.hero-ring-text small {
  font-size: 0.52em;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.hero-heading {
  font-size: 1.22rem;
  font-weight: 800;
  line-height: 1.2;
  margin-top: 2px;
}

.hero-sub {
  font-size: 0.79rem;
  font-weight: 650;
  color: var(--tone-ink-soft);
  margin-top: 3px;
}

.hero-stats {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 16px;
  padding-top: 13px;
  border-top: 1px solid rgba(169, 120, 98, 0.18);
}

.hero-stat {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.hero-stat strong {
  font-size: 1.08rem;
  font-weight: 800;
  color: var(--tone-ink);
}

.hero-stat span {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--tone-ink-soft);
}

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
  background: var(--surface);
  border-radius: 20px;
  padding: 14px;
  box-shadow: var(--clay-shadow);
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-height: 168px;
}

.badge-tile.is-locked {
  filter: saturate(0.55);
}

.is-locked .badge-title {
  color: var(--text-soft);
}

.is-locked .badge-desc {
  color: var(--text-faint);
}

.badge-icon {
  width: 44px;
  height: 44px;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(145deg, var(--butter), var(--peach));
  color: var(--tone-ink);
  box-shadow: 3px 4px 10px rgba(169, 120, 98, 0.18), -2px -2px 7px rgba(255, 255, 255, 0.6);
  margin-bottom: 3px;
}

.is-locked .badge-icon {
  background: var(--surface-muted);
  color: var(--text-faint);
}

.badge-title {
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--text);
}

.badge-desc {
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-soft);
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
  color: var(--clay-strong);
}

.badge-date,
.badge-lock {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 0.64rem;
  font-weight: 700;
  color: var(--text-faint);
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
