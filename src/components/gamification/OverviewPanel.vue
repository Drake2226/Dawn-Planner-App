<template>
  <div class="stack">
    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Counting your wins…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not load your progress"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else>
      <!-- Level hero -->
      <ClayCard tone="lavender" padding="lg" class="level-hero">
        <span class="hero-blob" aria-hidden="true"></span>
        <div class="hero-top">
          <ProgressRing :value="level.progressPercent" :size="92" :stroke="9" color="#A97862" aria-label="Progress to next level">
            <span class="hero-ring-text">{{ level.level }}<small>lvl</small></span>
          </ProgressRing>
          <div class="grow">
            <p class="eyebrow">{{ settings.gamification ? 'Your journey' : 'Gamification paused' }}</p>
            <h2 class="hero-heading">
              Level {{ level.level }}
              <span v-if="store.title" class="hero-title">{{ store.title }}</span>
            </h2>
            <p class="hero-sub">{{ number(level.xp) }} XP · {{ number(level.xpRemaining) }} XP to level {{ level.level + 1 }}</p>
            <ProgressBar :value="level.progressPercent" :height="8" color="#A97862" aria-label="XP progress to next level" style="margin-top: 9px" />
          </div>
        </div>

        <div class="hero-stats">
          <div class="hero-stat">
            <strong>{{ number(points) }}</strong>
            <span>points to spend</span>
          </div>
          <div class="hero-stat">
            <strong>{{ number(store.shieldCount) }}</strong>
            <span>streak shields</span>
          </div>
          <div class="hero-stat">
            <strong>{{ number(unlockedCount) }}/{{ achievements.length }}</strong>
            <span>badges earned</span>
          </div>
        </div>
      </ClayCard>

      <div class="stat-grid">
        <StatTile label="Total XP" :value="number(progress.xp)" :icon="Sparkles" icon-bg="var(--butter)" :hint="`${number(lifetimePoints)} earned all time`" />
        <StatTile label="Points" :value="number(points)" :icon="Gift" icon-bg="var(--mint)" :hint="`${number(lifetimeSpent)} spent`" />
        <StatTile label="Level" :value="level.level" :icon="Crown" icon-bg="var(--peach)" :hint="`${number(level.xp)} total XP`" />
        <StatTile label="Next level" :value="`${level.progressPercent}%`" :icon="TrendingUp" icon-bg="var(--sky)" :hint="`${number(level.xpRemaining)} XP to go`" />
      </div>

      <!-- Gamification toggle -->
      <ClayCard padding="md">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Gamification</span>
            <span class="tiny">Earn XP and points for tasks, habits, reading, goals and wellness. Your data is unaffected either way.</span>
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

      <!-- Daily setup -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--butter); color: var(--tone-ink)">
            <Target :size="17" />
          </span>
          <div class="grow">
            <p class="strong" style="font-size: 0.9rem">Daily rhythm</p>
            <p class="tiny">Choose how many challenges and quests appear each period.</p>
          </div>
        </div>

        <div class="stepper-row">
          <div>
            <p class="field-label">Daily challenges</p>
            <p class="tiny">New set every day</p>
          </div>
          <div class="stepper">
            <button type="button" class="stepper-btn" aria-label="Fewer daily challenges" :disabled="settings.gamificationChallenges <= 1" @click="adjustCount('gamificationChallenges', -1)">−</button>
            <span class="stepper-value">{{ settings.gamificationChallenges }}</span>
            <button type="button" class="stepper-btn" aria-label="More daily challenges" :disabled="settings.gamificationChallenges >= 6" @click="adjustCount('gamificationChallenges', 1)">+</button>
          </div>
        </div>
        <div class="stepper-row">
          <div>
            <p class="field-label">Weekly quests</p>
            <p class="tiny">New set every week</p>
          </div>
          <div class="stepper">
            <button type="button" class="stepper-btn" aria-label="Fewer weekly quests" :disabled="settings.gamificationQuests <= 1" @click="adjustCount('gamificationQuests', -1)">−</button>
            <span class="stepper-value">{{ settings.gamificationQuests }}</span>
            <button type="button" class="stepper-btn" aria-label="More weekly quests" :disabled="settings.gamificationQuests >= 6" @click="adjustCount('gamificationQuests', 1)">+</button>
          </div>
        </div>
        <p class="tiny">Completed challenges, quests, badges and purchases are kept in history even when the counts change.</p>
      </ClayCard>

      <!-- Check for badges -->
      <ClayCard padding="md" class="check-card">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink)">
            <Award :size="17" />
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

      <!-- Recent XP -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-between">
          <div>
            <p class="section-title">Recent XP</p>
            <p class="tiny">Every entry comes from a real ledger record.</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" @click="$emit('navigate', 'history')">All history</button>
        </div>
        <div v-if="xpTransactions.length" class="ledger-list">
          <div v-for="tx in xpTransactions" :key="tx.id" class="ledger-row">
            <span class="ledger-dot" :class="`tone-${toneFor(tx.source_type)}`">
              <Sparkles :size="13" />
            </span>
            <div class="grow">
              <p class="ledger-title">{{ tx.description || labelForSource(tx.source_type) }}</p>
              <p class="ledger-sub">{{ dateTime(tx.created_at) }}</p>
            </div>
            <span class="ledger-amount">+{{ number(tx.amount) }} XP</span>
          </div>
        </div>
        <p v-else class="tiny">No XP yet. Complete a task or habit to begin your journey.</p>
      </ClayCard>

      <!-- Recent activity -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-between">
          <div>
            <p class="section-title">Recent activity</p>
            <p class="tiny">What fed your challenges and companion.</p>
          </div>
        </div>
        <div v-if="recentActivities.length" class="ledger-list">
          <div v-for="activity in recentActivities" :key="activity.id" class="ledger-row">
            <span class="ledger-dot tone-mint">
              <CheckCircle2 :size="13" />
            </span>
            <div class="grow">
              <p class="ledger-title">{{ activity.title || labelForActivity(activity.activity_type) }}</p>
              <p class="ledger-sub">{{ labelForActivity(activity.activity_type) }} · {{ dateTime(activity.occurred_at) }}</p>
            </div>
          </div>
        </div>
        <p v-else class="tiny">Activity appears here as you use Dawn Planner.</p>
      </ClayCard>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { Sparkles, Crown, TrendingUp, LoaderCircle, Award, Target, Gift, CheckCircle2, CircleAlert } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useGamificationStore } from 'src/stores/gamification'
import { useFormat } from 'src/composables/useFormat'
import { levelInfo } from 'src/utils/gamification'
import { ACTIVITY_RULES } from 'src/utils/gamification/activityRules'
import {
  getProgress,
  listAchievements,
  listXpTransactions,
  listRecentActivities
} from 'src/database/repositories/gamificationRepository'
import { evaluateAchievements } from 'src/services/GamificationService'

const props = defineProps({
  active: { type: Boolean, default: false }
})
defineEmits(['navigate'])

const ui = useUiStore()
const settings = useSettingsStore()
const store = useGamificationStore()
const { number, dateTime } = useFormat()

const loading = ref(true)
const loaded = ref(false)
const error = ref('')
const checking = ref(false)
const achievements = ref([])
const xpTransactions = ref([])
const recentActivities = ref([])
const progress = ref({
  xp: 0,
  tasks_completed: 0,
  habits_completed: 0,
  journals_written: 0,
  points_balance: 0,
  lifetime_points_earned: 0,
  lifetime_points_spent: 0
})

const level = computed(() => levelInfo(progress.value.xp))
const points = computed(() => Math.max(0, Number(progress.value.points_balance) || 0))
const lifetimePoints = computed(() => Number(progress.value.lifetime_points_earned) || 0)
const lifetimeSpent = computed(() => Number(progress.value.lifetime_points_spent) || 0)
const unlockedCount = computed(() => achievements.value.filter(badge => Boolean(badge.unlocked_at)).length)

const SOURCE_TONES = {
  task: 'mint',
  habit: 'sky',
  journal: 'lavender',
  gratitude: 'rose',
  mood: 'rose',
  wellness: 'sky',
  workout: 'peach',
  selfcare: 'rose',
  food_diary: 'mint',
  goal: 'butter',
  goal_review: 'lavender',
  milestone: 'butter',
  life_area: 'mint',
  vision_item: 'rose',
  reading: 'butter',
  focus: 'sky',
  transaction: 'mint',
  challenge: 'butter',
  quest: 'lavender',
  daily_bonus: 'peach',
  achievement: 'butter',
  purchase: 'rose',
  companion: 'lavender'
}

function toneFor(sourceType) {
  return SOURCE_TONES[String(sourceType || '')] || 'mint'
}

function labelForSource(sourceType) {
  const labels = {
    task: 'Task reward',
    habit: 'Habit reward',
    journal: 'Journal reward',
    gratitude: 'Gratitude reward',
    mood: 'Mood check-in',
    wellness: 'Wellness reward',
    workout: 'Workout reward',
    selfcare: 'Self-care reward',
    food_diary: 'Meal log',
    goal: 'Goal reward',
    goal_review: 'Goal review',
    milestone: 'Milestone reward',
    life_area_assessment: 'Life area check-in',
    vision_item: 'Vision board item',
    reading_log: 'Reading log',
    book: 'Book finished',
    focus_session: 'Focus session',
    transaction: 'Finance entry',
    challenge: 'Daily challenge',
    quest: 'Weekly quest',
    daily_bonus: 'Daily bonus',
    achievement: 'Badge reward'
  }
  return labels[String(sourceType || '')] || 'Reward'
}

function labelForActivity(activityType) {
  return ACTIVITY_RULES[activityType]?.label || String(activityType || 'Activity').replace(/_/g, ' ')
}

async function toggleGamification() {
  try {
    await settings.update({ gamification: !settings.gamification })
    ui.notify(settings.gamification ? 'Gamification is on' : 'Gamification paused', 'info')
    ui.bump()
  } catch (err) {
    ui.notify(err?.message || 'Could not update gamification.', 'error')
  }
}

async function adjustCount(key, delta) {
  const next = Math.min(6, Math.max(1, Number(settings[key]) + delta))
  if (next === Number(settings[key])) return
  try {
    await settings.update({ [key]: next })
    ui.notify(`${key === 'gamificationChallenges' ? 'Daily challenges' : 'Weekly quests'} set to ${next}`, 'info', 2000)
    ui.bump()
  } catch (err) {
    ui.notify(err?.message || 'Could not update your setup.', 'error')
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
    const [progressRow, badges, xpRows, activities] = await Promise.all([
      getProgress(),
      listAchievements(),
      listXpTransactions('user', 6),
      listRecentActivities(6)
    ])
    progress.value = { ...progress.value, ...(progressRow || {}) }
    achievements.value = badges || []
    xpTransactions.value = xpRows || []
    recentActivities.value = activities || []
    loaded.value = true
    if (!store.loaded) await store.refresh()
  } catch (err) {
    error.value = err?.message || 'Could not load your progress.'
  } finally {
    loading.value = false
  }
}

function maybeLoad() {
  if (props.active) load()
}

onMounted(() => {
  if (props.active) load()
})
watch(() => props.active, active => { if (active) load() })
watch(() => ui.tick, maybeLoad)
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
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.hero-title {
  font-size: 0.66rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.6);
  color: var(--tone-ink);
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

.stepper-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
}

.stepper {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 4px;
  border-radius: 999px;
  background: var(--surface-muted, #f5ede7);
}

.stepper-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 0;
  background: var(--surface, #fff);
  color: var(--text, #4c3a32);
  font-size: 1.1rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 2px 5px rgba(169, 120, 98, 0.18);
}

.stepper-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.stepper-value {
  min-width: 18px;
  text-align: center;
  font-weight: 800;
  font-size: 0.95rem;
  color: var(--text, #4c3a32);
}

.ledger-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ledger-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  border-top: 1px solid rgba(169, 120, 98, 0.1);
}

.ledger-row:first-child {
  border-top: 0;
}

.ledger-dot {
  width: 30px;
  height: 30px;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--tone-ink, #4c3a32);
}

.ledger-title {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--text, #4c3a32);
  line-height: 1.3;
}

.ledger-sub {
  font-size: 0.66rem;
  font-weight: 600;
  color: var(--text-faint, #a9998f);
  margin-top: 1px;
}

.ledger-amount {
  font-size: 0.76rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
  white-space: nowrap;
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
