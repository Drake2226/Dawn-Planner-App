<template>
  <div class="stack">
    <div v-if="loading && !snapshot" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering today's challenges…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not load challenges"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else-if="snapshot">
      <ClayCard tone="butter" padding="lg" class="summary-card">
        <div class="row-start">
          <span class="icon-bubble" style="background: rgba(255, 255, 255, 0.65); color: var(--tone-ink)">
            <Target :size="20" />
          </span>
          <div class="grow">
            <p class="eyebrow">Daily challenges · {{ date(snapshot.date) }}</p>
            <h2 class="summary-heading">{{ snapshot.summary.completed }} of {{ snapshot.summary.total }} complete</h2>
            <p class="tiny">Fresh challenges arrive each day. Unfinished ones expire gently — no penalties.</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="refreshing" @click="load">
            <RefreshCw :size="15" :class="{ spin: refreshing }" />
          </button>
        </div>
        <ProgressBar
          :value="snapshot.summary.total ? (snapshot.summary.completed / snapshot.summary.total) * 100 : 0"
          :height="9"
          color="#A97862"
          aria-label="Daily challenge progress"
          style="margin-top: 13px"
        />
      </ClayCard>

      <template v-if="snapshot.items.length">
        <ClayCard
          v-for="challenge in snapshot.items"
          :key="challenge.id"
          padding="md"
          :tone="challenge.isCompleted ? 'mint' : ''"
          class="challenge-card"
          :class="{ 'is-expired': challenge.isExpired }"
        >
          <div class="row-start">
            <span class="icon-bubble icon-bubble--sm" :class="`tone-${challenge.tone || 'mint'}`" style="color: var(--tone-ink)">
              <AppIcon :name="challenge.icon || 'sparkles'" :size="18" />
            </span>
            <div class="grow">
              <div class="challenge-title-row">
                <p class="challenge-title">{{ challenge.title }}</p>
                <span v-if="challenge.isCompleted" class="status-pill status-done">
                  <Check :size="11" /> Done
                </span>
                <span v-else-if="challenge.isExpired" class="status-pill status-expired">Expired</span>
              </div>
              <p class="challenge-desc">{{ challenge.description }}</p>
            </div>
          </div>

          <div class="challenge-progress-row">
            <ProgressBar
              :value="challenge.percent"
              :height="7"
              :color="challenge.isCompleted ? '#6f9c7b' : '#A97862'"
              :aria-label="`${challenge.title} progress`"
            />
            <span class="progress-count">{{ challenge.progress }}/{{ challenge.target }}</span>
          </div>

          <div class="challenge-foot">
            <span class="reward-pill">
              <Sparkles :size="12" /> +{{ challenge.xp_reward || 0 }} XP
            </span>
            <span class="reward-pill reward-pill--points">
              <Star :size="12" /> +{{ challenge.points_reward || 0 }} pts
            </span>
            <span v-if="challenge.companion_xp_reward" class="reward-pill reward-pill--soft">
              <Heart :size="12" /> +{{ challenge.companion_xp_reward }}
            </span>
            <span class="difficulty-label">{{ challenge.difficulty }}</span>
          </div>
        </ClayCard>
      </template>

      <ClayCard v-else padding="lg">
        <EmptyState
          :icon="Target"
          title="No challenges for today"
          text="Check back soon or refresh to draw today's set."
          :show-plus="false"
        />
      </ClayCard>

      <!-- History -->
      <section v-if="snapshot.history.length" class="stack-sm">
        <div class="row-between">
          <div>
            <p class="section-title">Challenge history</p>
            <p class="tiny">Past days are kept here with their results.</p>
          </div>
        </div>
        <ClayCard v-for="day in snapshot.history" :key="day.date" padding="sm" class="history-row">
          <div class="row-between">
            <div>
              <p class="strong" style="font-size: 0.84rem">{{ date(day.date) }}</p>
              <p class="tiny">{{ day.completed }} of {{ day.total }} completed<template v-if="day.expired"> · {{ day.expired }} expired</template></p>
            </div>
            <span class="status-pill" :class="day.allCompleted ? 'status-done' : 'status-soft'">
              {{ day.allCompleted ? 'All done' : 'Partial' }}
            </span>
          </div>
        </ClayCard>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue'
import { Target, RefreshCw, Sparkles, Star, Heart, Check, CircleAlert } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import { getChallengesSnapshot } from 'src/services/ChallengeService'

const props = defineProps({
  active: { type: Boolean, default: false }
})

const ui = useUiStore()
const { date } = useFormat()

const loading = ref(true)
const refreshing = ref(false)
const error = ref('')
const snapshot = ref(null)

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  refreshing.value = true
  error.value = ''
  try {
    snapshot.value = await getChallengesSnapshot({ refresh: true })
  } catch (err) {
    error.value = err?.message || 'Could not load challenges.'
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

.challenge-card {
  transition: transform 0.2s ease;
}

.challenge-card.is-expired {
  opacity: 0.72;
}

.challenge-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.challenge-title {
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--text, #4c3a32);
  line-height: 1.25;
}

.challenge-desc {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-soft, #8a7468);
  line-height: 1.4;
  margin-top: 2px;
}

.challenge-progress-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}

.challenge-progress-row > :first-child {
  flex: 1;
}

.progress-count {
  font-size: 0.72rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
  white-space: nowrap;
}

.challenge-foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 11px;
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

.difficulty-label {
  margin-left: auto;
  font-size: 0.64rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-faint, #a9998f);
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

.history-row + .history-row {
  margin-top: 0;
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
