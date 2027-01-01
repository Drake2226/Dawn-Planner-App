<template>
  <div class="stack">
    <div class="chip-row" role="group" aria-label="History type">
      <button
        v-for="option in filters"
        :key="option.value"
        type="button"
        class="chip"
        :class="{ 'chip--active': filter === option.value }"
        :aria-pressed="filter === option.value"
        @click="filter = option.value"
      >
        {{ option.label }}
      </button>
    </div>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Looking back at your journey…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not load history"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else>
      <!-- Activity -->
      <template v-if="filter === 'activity'">
        <div v-if="activities.length" class="stack-sm">
          <ClayCard v-for="activity in activities" :key="activity.id" padding="sm">
            <div class="row-start">
              <span class="row-dot" :class="`tone-${toneFor(activity.activity_type)}`">
                <CheckCircle2 :size="14" />
              </span>
              <div class="grow">
                <p class="row-title">{{ activity.title || activityLabel(activity.activity_type) }}</p>
                <p class="row-sub">{{ activityLabel(activity.activity_type) }} · {{ dateTime(activity.occurred_at) }}</p>
              </div>
            </div>
          </ClayCard>
        </div>
        <ClayCard v-else padding="lg">
          <EmptyState :icon="Sparkles" title="No activity yet" text="Completed tasks, habits, journal entries and more will appear here." :show-plus="false" />
        </ClayCard>
      </template>

      <!-- XP -->
      <template v-else-if="filter === 'xp'">
        <div v-if="userXp.length" class="stack-sm">
          <ClayCard v-for="tx in userXp" :key="tx.id" padding="sm">
            <div class="row-start">
              <span class="row-dot tone-butter"><Sparkles :size="14" /></span>
              <div class="grow">
                <p class="row-title">{{ tx.description || 'XP reward' }}</p>
                <p class="row-sub">{{ sourceLabel(tx.source_type) }} · {{ dateTime(tx.created_at) }}</p>
              </div>
              <span class="row-amount">+{{ number(tx.amount) }} XP</span>
            </div>
          </ClayCard>
        </div>
        <ClayCard v-else padding="lg">
          <EmptyState :icon="Sparkles" title="No XP entries yet" text="XP is granted once for each real activity and reward." :show-plus="false" />
        </ClayCard>

        <template v-if="companionXp.length">
          <p class="section-title">Companion XP</p>
          <div class="stack-sm">
            <ClayCard v-for="tx in companionXp" :key="`c-${tx.id}`" padding="sm">
              <div class="row-start">
                <span class="row-dot tone-lavender"><Heart :size="14" /></span>
                <div class="grow">
                  <p class="row-title">{{ tx.description || 'Companion XP' }}</p>
                  <p class="row-sub">{{ sourceLabel(tx.source_type) }} · {{ dateTime(tx.created_at) }}</p>
                </div>
                <span class="row-amount row-amount--soft">+{{ number(tx.amount) }} XP</span>
              </div>
            </ClayCard>
          </div>
        </template>
      </template>

      <!-- Points -->
      <template v-else-if="filter === 'points'">
        <div v-if="pointRows.length" class="stack-sm">
          <ClayCard v-for="tx in pointRows" :key="tx.id" padding="sm">
            <div class="row-start">
              <span class="row-dot" :class="tx.kind === 'earn' ? 'tone-mint' : 'tone-rose'">
                <Gift :size="14" />
              </span>
              <div class="grow">
                <p class="row-title">{{ tx.description || (tx.kind === 'earn' ? 'Points earned' : 'Points spent') }}</p>
                <p class="row-sub">{{ tx.kind === 'earn' ? 'Earned' : 'Spent' }} · {{ dateTime(tx.created_at) }}</p>
              </div>
              <span class="row-amount" :class="{ 'row-amount--spend': tx.kind === 'spend' }">
                {{ tx.kind === 'spend' ? '−' : '+' }}{{ number(tx.amount) }} pts
              </span>
            </div>
          </ClayCard>
        </div>
        <ClayCard v-else padding="lg">
          <EmptyState :icon="Gift" title="No point entries yet" text="Points are earned with activities, challenges and quests, then spent in the Reward Shop." :show-plus="false" />
        </ClayCard>
      </template>

      <!-- Levels -->
      <template v-else>
        <div class="stack-sm">
          <p class="section-title">Your level journey</p>
          <div v-if="userLevels.length" class="stack-sm">
            <ClayCard v-for="row in userLevels" :key="row.id" padding="sm">
              <div class="row-start">
                <span class="row-dot tone-lavender"><Crown :size="14" /></span>
                <div class="grow">
                  <p class="row-title">Level {{ row.level }}</p>
                  <p class="row-sub">{{ number(row.xp) }} total XP · {{ dateTime(row.created_at) }}</p>
                </div>
              </div>
            </ClayCard>
          </div>
          <ClayCard v-else padding="md">
            <p class="tiny">Your level history will appear as you earn XP.</p>
          </ClayCard>

          <template v-if="companionLevels.length">
            <p class="section-title">Companion levels</p>
            <div class="stack-sm">
              <ClayCard v-for="row in companionLevels" :key="`c-${row.id}`" padding="sm">
                <div class="row-start">
                  <span class="row-dot tone-sky"><Heart :size="14" /></span>
                  <div class="grow">
                    <p class="row-title">Companion Level {{ row.level }}</p>
                    <p class="row-sub">{{ number(row.xp) }} companion XP · {{ dateTime(row.created_at) }}</p>
                  </div>
                </div>
              </ClayCard>
            </div>
          </template>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue'
import { Sparkles, Gift, Heart, Crown, CheckCircle2, CircleAlert } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import { ACTIVITY_RULES } from 'src/utils/gamification/activityRules'
import {
  listRecentActivities,
  listXpTransactions,
  listPointTransactions,
  listLevelHistory
} from 'src/database/repositories/gamificationRepository'

const props = defineProps({
  active: { type: Boolean, default: false }
})

const ui = useUiStore()
const { number, dateTime } = useFormat()

const filters = [
  { value: 'activity', label: 'Activity' },
  { value: 'xp', label: 'XP' },
  { value: 'points', label: 'Points' },
  { value: 'levels', label: 'Levels' }
]

const loading = ref(true)
const loaded = ref(false)
const error = ref('')
const filter = ref('activity')
const activities = ref([])
const userXp = ref([])
const companionXp = ref([])
const pointRows = ref([])
const userLevels = ref([])
const companionLevels = ref([])

const TONES = {
  task_completed: 'mint',
  priority_task_completed: 'mint',
  overdue_task_completed: 'mint',
  habit_completed: 'sky',
  journal_entry_saved: 'lavender',
  mood_logged: 'rose',
  gratitude_entry_saved: 'rose',
  meal_logged: 'mint',
  water_goal_reached: 'sky',
  steps_goal_reached: 'sky',
  meditation_logged: 'lavender',
  breathing_logged: 'mint',
  workout_completed: 'peach',
  selfcare_completed: 'rose',
  goal_completed: 'butter',
  goal_milestone_completed: 'butter',
  goal_review_completed: 'lavender',
  life_area_assessed: 'mint',
  vision_board_item_added: 'rose',
  reading_logged: 'butter',
  book_completed: 'butter',
  focus_session_completed: 'sky',
  finance_transaction_created: 'mint'
}

const SOURCE_LABELS = {
  task: 'Task',
  habit: 'Habit',
  journal: 'Journal',
  gratitude: 'Gratitude',
  mood: 'Mood',
  wellness: 'Wellness',
  workout: 'Workout',
  selfcare: 'Self-care',
  food_diary: 'Food diary',
  goal: 'Goal',
  goal_review: 'Goal review',
  milestone: 'Milestone',
  life_area_assessment: 'Life area',
  vision_item: 'Vision board',
  reading_log: 'Reading log',
  book: 'Book',
  focus_session: 'Focus session',
  transaction: 'Finance',
  challenge: 'Daily challenge',
  quest: 'Weekly quest',
  daily_bonus: 'Daily bonus',
  achievement: 'Badge',
  purchase: 'Reward Shop',
  streak_protection: 'Streak shield',
  companion: 'Companion'
}

function toneFor(activityType) {
  return TONES[activityType] || 'mint'
}

function activityLabel(activityType) {
  return ACTIVITY_RULES[activityType]?.label || String(activityType || 'Activity').replace(/_/g, ' ')
}

function sourceLabel(sourceType) {
  return SOURCE_LABELS[sourceType] || String(sourceType || 'Reward').replace(/_/g, ' ')
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [activityRows, xpRows, companionRows, points, userLevelRows, companionLevelRows] = await Promise.all([
      listRecentActivities(60),
      listXpTransactions('user', 50),
      listXpTransactions('companion', 30),
      listPointTransactions(50),
      listLevelHistory('user', 30),
      listLevelHistory('companion', 20)
    ])
    activities.value = activityRows || []
    userXp.value = xpRows || []
    companionXp.value = companionRows || []
    pointRows.value = points || []
    userLevels.value = userLevelRows || []
    companionLevels.value = companionLevelRows || []
    loaded.value = true
  } catch (err) {
    error.value = err?.message || 'Could not load history.'
  } finally {
    loading.value = false
  }
}

onMounted(() => { if (props.active) load() })
watch(() => props.active, active => { if (active) load() })
watch(() => ui.tick, () => { if (props.active) load() })
</script>

<style scoped>
.row-dot {
  width: 32px;
  height: 32px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--tone-ink, #4c3a32);
}

.row-title {
  font-size: 0.8rem;
  font-weight: 750;
  color: var(--text, #4c3a32);
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.row-sub {
  font-size: 0.65rem;
  font-weight: 600;
  color: var(--text-faint, #a9998f);
  margin-top: 1px;
}

.row-amount {
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
  white-space: nowrap;
}

.row-amount--soft {
  color: #7b6a9f;
}

.row-amount--spend {
  color: #99536b;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}
</style>
