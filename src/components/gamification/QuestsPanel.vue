<template>
  <div class="stack">
    <div v-if="loading && !snapshot" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering this week's quests…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not load quests"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else-if="snapshot">
      <ClayCard tone="lavender" padding="lg" class="summary-card">
        <div class="row-start">
          <span class="icon-bubble" style="background: rgba(255, 255, 255, 0.65); color: var(--tone-ink)">
            <Flag :size="20" />
          </span>
          <div class="grow">
            <p class="eyebrow">Weekly quests · {{ date(snapshot.weekStart) }} – {{ date(snapshot.weekEnd) }}</p>
            <h2 class="summary-heading">{{ snapshot.summary.completed }} of {{ snapshot.summary.total }} complete</h2>
            <p class="tiny">
              {{ snapshot.daysLeft === 1 ? 'Last day of the week' : `${snapshot.daysLeft} days left` }} · Finish every requirement to earn the reward.
            </p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="refreshing" aria-label="Refresh quests" @click="load">
            <RefreshCw :size="15" :class="{ spin: refreshing }" />
          </button>
        </div>
        <ProgressBar
          :value="snapshot.summary.total ? (snapshot.summary.completed / snapshot.summary.total) * 100 : 0"
          :height="9"
          color="#A97862"
          aria-label="Weekly quest progress"
          style="margin-top: 13px"
        />
      </ClayCard>

      <template v-if="snapshot.items.length">
        <ClayCard
          v-for="quest in snapshot.items"
          :key="quest.id"
          padding="md"
          :tone="quest.isCompleted ? 'mint' : ''"
        >
          <div class="row-start">
            <span class="icon-bubble icon-bubble--sm" :class="`tone-${quest.tone || 'lavender'}`" style="color: var(--tone-ink)">
              <AppIcon :name="quest.icon || 'star'" :size="18" />
            </span>
            <div class="grow">
              <div class="quest-title-row">
                <p class="quest-title">{{ quest.title }}</p>
                <span v-if="quest.isCompleted" class="status-pill status-done"><Check :size="11" /> Done</span>
                <span v-else-if="quest.isExpired" class="status-pill status-expired">Expired</span>
              </div>
              <p class="quest-desc">{{ quest.description }}</p>
            </div>
          </div>

          <div class="requirement-list">
            <div v-for="req in quest.requirements" :key="req.key" class="requirement-row">
              <span class="req-check" :class="{ 'is-met': req.met }">
                <Check v-if="req.met" :size="12" />
              </span>
              <div class="grow">
                <div class="row-between">
                  <span class="req-label">{{ req.label }}</span>
                  <span class="req-count">{{ req.progress }}/{{ req.target }}{{ req.mode === 'distinct_days' ? ' days' : '' }}</span>
                </div>
                <ProgressBar :value="req.percent" :height="5" :color="req.met ? '#6f9c7b' : '#A97862'" :aria-label="req.label" />
              </div>
            </div>
          </div>

          <div class="quest-foot">
            <span class="reward-pill"><Sparkles :size="12" /> +{{ quest.xp_reward || 0 }} XP</span>
            <span class="reward-pill reward-pill--points"><Star :size="12" /> +{{ quest.points_reward || 0 }} pts</span>
            <span v-if="quest.companion_xp_reward" class="reward-pill reward-pill--soft"><Heart :size="12" /> +{{ quest.companion_xp_reward }}</span>
            <span v-if="quest.bonus_item_code" class="reward-pill reward-pill--bonus">
              <Gift :size="12" /> {{ bonusItemName(quest.bonus_item_code) }}
            </span>
          </div>
        </ClayCard>
      </template>

      <ClayCard v-else padding="lg">
        <EmptyState
          :icon="Flag"
          title="No quests this week"
          text="Weekly quests are drawn for your enabled modules. Check back soon."
          :show-plus="false"
        />
      </ClayCard>

      <!-- History -->
      <section v-if="snapshot.history.length" class="stack-sm">
        <div>
          <p class="section-title">Quest history</p>
          <p class="tiny">Previous weeks stay available here.</p>
        </div>
        <ClayCard v-for="week in snapshot.history" :key="week.weekStart" padding="md">
          <div class="row-between">
            <div>
              <p class="strong" style="font-size: 0.84rem">{{ date(week.weekStart) }} – {{ date(week.weekEnd) }}</p>
              <p class="tiny">{{ week.completed }} of {{ week.total }} quests completed</p>
            </div>
            <span class="status-pill" :class="week.allCompleted ? 'status-done' : 'status-soft'">
              {{ week.allCompleted ? 'All done' : 'Partial' }}
            </span>
          </div>
          <div class="history-quests">
            <div v-for="quest in week.items" :key="quest.id" class="history-quest-row">
              <span class="history-dot" :class="{ 'is-done': quest.isCompleted }">
                <Check v-if="quest.isCompleted" :size="10" />
              </span>
              <span class="grow history-quest-title">{{ quest.title }}</span>
              <span class="tiny">{{ quest.isCompleted ? 'Completed' : quest.isExpired ? 'Expired' : 'Open' }}</span>
            </div>
          </div>
        </ClayCard>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue'
import { Flag, RefreshCw, Sparkles, Star, Heart, Check, CircleAlert, Gift } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useUiStore } from 'src/stores/ui'
import { useGamificationStore } from 'src/stores/gamification'
import { useFormat } from 'src/composables/useFormat'
import { getQuestsSnapshot } from 'src/services/QuestService'

const props = defineProps({
  active: { type: Boolean, default: false }
})

const ui = useUiStore()
const store = useGamificationStore()
const { date } = useFormat()

const loading = ref(true)
const refreshing = ref(false)
const error = ref('')
const snapshot = ref(null)

function bonusItemName(code) {
  const item = (store.rewardItems || []).find(row => row.code === code)
  return item?.name || 'Bonus item'
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  refreshing.value = true
  error.value = ''
  try {
    snapshot.value = await getQuestsSnapshot({ refresh: true })
  } catch (err) {
    error.value = err?.message || 'Could not load quests.'
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

onMounted(() => { if (props.active) load() })
watch(() => props.active, active => { if (active) load({ silent: Boolean(snapshot.value) }) })
watch(() => ui.tick, () => { if (props.active) load({ silent: Boolean(snapshot.value) }) })
</script>

<style scoped>
.summary-card {
  position: relative;
  overflow: hidden;
}

.summary-heading {
  font-size: 1.1rem;
  font-weight: 800;
  line-height: 1.2;
  margin-top: 2px;
  color: var(--tone-ink);
}

.quest-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.quest-title {
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--text, #4c3a32);
  line-height: 1.25;
}

.quest-desc {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-soft, #8a7468);
  line-height: 1.4;
  margin-top: 2px;
}

.requirement-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 13px;
}

.requirement-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.req-check {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid rgba(169, 120, 98, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 1px;
  flex-shrink: 0;
  color: #ffffff;
}

.req-check.is-met {
  background: #6f9c7b;
  border-color: #6f9c7b;
}

.req-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text, #4c3a32);
}

.req-count {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
  white-space: nowrap;
}

.req-count + .progress-track,
.requirement-row .progress-track {
  margin-top: 4px;
}

.quest-foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}

.reward-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(255, 232, 168, 0.55);
  color: #7a5a2a;
  font-size: 0.68rem;
  font-weight: 800;
}

.reward-pill--points {
  background: rgba(201, 235, 217, 0.7);
  color: #3f6b52;
}

.reward-pill--soft {
  background: rgba(245, 201, 217, 0.55);
  color: #8a4a63;
}

.reward-pill--bonus {
  background: rgba(207, 226, 247, 0.75);
  color: #3f5f85;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 0.63rem;
  font-weight: 800;
  white-space: nowrap;
}

.status-done {
  background: rgba(111, 156, 123, 0.22);
  color: #3f6b52;
}

.status-expired {
  background: rgba(169, 153, 143, 0.2);
  color: #7c6c63;
}

.status-soft {
  background: rgba(169, 120, 98, 0.14);
  color: var(--clay-strong, #8f614e);
}

.history-quests {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.history-quest-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.history-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid rgba(169, 120, 98, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  flex-shrink: 0;
}

.history-dot.is-done {
  background: #6f9c7b;
  border-color: #6f9c7b;
}

.history-quest-title {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text, #4c3a32);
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
