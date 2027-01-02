<template>
  <q-page class="page">
    <PageHeader eyebrow="Dawn AI" title="Habit Intelligence" subtitle="Consistency patterns from real logs — never guesses or streak edits." />

    <div class="stack">
      <AiSectionNav />

      <div v-if="loading" class="ai-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Reading your habit logs…</p>
      </div>

      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <template v-if="info">
        <p v-if="!ai.hasProvider || !ai.preferences?.ai_enabled" class="ai-local-hint">
          <Info :size="14" /> Local deterministic analysis is shown. Configure an AI gateway in settings to let AI rephrase these facts.
        </p>

        <!-- Not enough data -->
        <ClayCard v-if="!analysis.hasEnoughOverallData" tone="butter" padding="md">
          <div class="row-start" style="gap: 10px">
            <span class="icon-bubble icon-bubble--sm" style="background: rgba(255,255,255,0.4); color: var(--tone-ink)"><Sprout :size="18" /></span>
            <div class="grow">
              <p class="strong" style="font-size: 0.9rem; color: var(--tone-ink)">Not enough scheduled history yet</p>
              <p class="tiny" style="margin-top: 3px; line-height: 1.5; color: var(--tone-ink-soft)">
                Habit patterns appear after a habit has at least 7 scheduled days in the last 28 days. You currently track {{ analysis.habits.length }} {{ analysis.habits.length === 1 ? 'habit' : 'habits' }}. Keep logging — rates and streaks are always computed from your real logs.
              </p>
            </div>
          </div>
        </ClayCard>

        <template v-else>
          <!-- Snapshot cards -->
          <div class="ai-stat-grid">
            <ClayCard tone="mint" padding="sm">
              <p class="eyebrow">Most consistent</p>
              <template v-if="analysis.mostConsistent">
                <p class="ai-stat-value">{{ analysis.mostConsistent.name }}</p>
                <p class="tiny">{{ analysis.mostConsistent.last28.rate }}% · {{ analysis.mostConsistent.last28.completed }}/{{ analysis.mostConsistent.last28.scheduled }} scheduled days</p>
              </template>
              <p v-else class="tiny" style="margin-top: 6px">No habit has enough data yet.</p>
            </ClayCard>
            <ClayCard tone="peach" padding="sm">
              <p class="eyebrow">Needs attention</p>
              <template v-if="analysis.leastConsistent">
                <p class="ai-stat-value">{{ analysis.leastConsistent.name }}</p>
                <p class="tiny">{{ analysis.leastConsistent.last28.rate }}% · {{ analysis.leastConsistent.last28.completed }}/{{ analysis.leastConsistent.last28.scheduled }} scheduled days</p>
              </template>
              <p v-else class="tiny" style="margin-top: 6px">No habit is lagging behind right now.</p>
            </ClayCard>
            <ClayCard tone="sky" padding="sm">
              <p class="eyebrow">Due today</p>
              <p class="ai-stat-value">{{ dueToday.length }}</p>
              <p class="tiny">{{ dueToday.length ? 'still to log today' : 'nothing left for today' }}</p>
            </ClayCard>
            <ClayCard tone="lavender" padding="sm">
              <p class="eyebrow">Tracked habits</p>
              <p class="ai-stat-value">{{ analysis.habits.length }}</p>
              <p class="tiny">{{ activeCount }} active · {{ analysis.withData.length }} with enough history</p>
            </ClayCard>
          </div>

          <!-- Streak risks -->
          <section v-if="analysis.streakRisks.length">
            <div class="section-head" style="margin: 4px 2px 9px">
              <h2 class="section-title">Streaks at risk today</h2>
            </div>
            <ClayCard padding="sm" style="border-radius: 20px">
              <div v-for="risk in analysis.streakRisks" :key="risk.id" class="ai-risk-row">
                <span class="ai-risk-icon" :style="{ background: risk.color || 'var(--rose)', color: 'var(--tone-ink)' }">
                  <Flame :size="15" />
                </span>
                <div class="grow">
                  <p class="strong" style="font-size: 0.82rem">{{ risk.name }}</p>
                  <p class="tiny">Scheduled today, not logged yet · current streak {{ risk.currentStreak }}</p>
                </div>
                <router-link to="/habits" class="btn btn-soft btn-sm">Open</router-link>
              </div>
            </ClayCard>
          </section>

          <!-- Best weekdays -->
          <section v-if="bestWeekdays.length">
            <div class="section-head" style="margin: 4px 2px 9px">
              <h2 class="section-title">Strongest weekdays</h2>
              <span class="tiny">Last 28 days · min 3 scheduled</span>
            </div>
            <ClayCard padding="md">
              <div class="ai-weekday-list">
                <div v-for="day in bestWeekdays" :key="day.day" class="ai-weekday">
                  <span class="ai-weekday__name">{{ weekdayName(day.day) }}</span>
                  <ProgressBar :value="day.rate" color="var(--mint-strong)" :height="8" :aria-label="`${weekdayName(day.day)} habit completion`" />
                  <span class="ai-weekday__rate">{{ day.rate }}%</span>
                  <span class="tiny ai-weekday__count">{{ day.completed }}/{{ day.scheduled }}</span>
                </div>
              </div>
              <p class="tiny" style="margin-top: 9px; line-height: 1.45">Weekdays are ranked only when at least 3 scheduled habit days were recorded.</p>
            </ClayCard>
          </section>

          <!-- Habit breakdown -->
          <section>
            <div class="section-head" style="margin: 4px 2px 9px">
              <h2 class="section-title">Habit breakdown</h2>
              <span class="tiny">Last 28 days</span>
            </div>
            <div class="stack-sm">
              <ClayCard v-for="habit in analysis.habits" :key="habit.id" padding="sm" class="ai-habit-card" :class="{ 'ai-habit-card--muted': !habit.active }">
                <div class="row-between" style="align-items: flex-start; gap: 8px">
                  <div class="row-start grow" style="gap: 8px">
                    <span class="ai-risk-icon" :style="{ background: habit.color || 'var(--mint)', color: 'var(--tone-ink)' }">
                      <CircleDot :size="15" />
                    </span>
                    <div class="grow">
                      <p class="strong ai-habit-name">{{ habit.name }}</p>
                      <p class="tiny">
                        {{ frequencyText(habit) }}
                        <template v-if="!habit.active"> · paused or archived</template>
                      </p>
                    </div>
                  </div>
                  <span v-if="habit.last28.rate !== null" class="ai-time-pill">{{ habit.last28.rate }}%</span>
                  <span v-else class="ai-time-pill">Not enough data</span>
                </div>
                <div style="margin-top: 9px">
                  <ProgressBar :value="habit.last28.rate || 0" :color="rateColor(habit.last28.rate)" :height="7" :aria-label="`${habit.name} consistency`" />
                  <div class="row-between" style="margin-top: 5px; gap: 8px; flex-wrap: wrap">
                    <span class="tiny">
                      {{ habit.last28.rate === null ? 'Needs 7 scheduled days to measure' : `${habit.last28.completed} of ${habit.last28.scheduled} scheduled days completed` }}
                    </span>
                    <span class="tiny">Streak {{ habit.currentStreak }} · best {{ habit.longestStreak }}</span>
                  </div>
                </div>
                <p v-if="habit.linkedGoal" class="ai-linked-goal">
                  <Target :size="13" /> Linked goal: {{ habit.linkedGoal.title }} ({{ habit.linkedGoal.progress }}%)
                </p>
              </ClayCard>
            </div>
          </section>

          <!-- Goal links -->
          <section v-if="goalLinks.length">
            <div class="section-head" style="margin: 4px 2px 9px">
              <h2 class="section-title">Habits &amp; goals</h2>
            </div>
            <ClayCard padding="md">
              <div v-for="link in goalLinks" :key="`${link.habitId}-${link.goalId}`" class="ai-link-row">
                <p class="strong" style="font-size: 0.8rem">{{ link.habitName }} → {{ link.goalTitle }}</p>
                <p class="tiny" style="margin-top: 2px; line-height: 1.45">{{ link.note }}</p>
              </div>
              <p v-if="!analysis.withData.length" class="tiny">Link habits to goals from the habit editor to see how routines relate to goal progress.</p>
            </ClayCard>
          </section>
        </template>

        <!-- Ask -->
        <section>
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Ask about your habits</h2>
          </div>
          <ClayCard padding="md">
            <div class="ai-ask-row">
              <input
                v-model="question"
                class="field-input"
                type="text"
                maxlength="400"
                placeholder="e.g. Which habit is most consistent? What should I improve?"
                aria-label="Ask a habit question"
                @keydown.enter.prevent="ask"
              />
              <button type="button" class="btn btn-primary btn-sm" :disabled="!question.trim() || asking" @click="ask">
                <LoaderCircle v-if="asking" :size="15" class="spin" />
                <Send v-else :size="15" />
                Ask
              </button>
            </div>
            <div v-if="answer" class="ai-ask-answer" role="status">
              <div class="row-center" style="gap: 6px; flex-wrap: wrap">
                <AiSourceBadge :source="answer.source" />
                <span class="tiny">{{ answer.basis }}</span>
              </div>
              <p class="ai-ask-answer__text">{{ answer.answer }}</p>
              <ul v-if="answer.points?.length" class="ai-ask-points">
                <li v-for="(point, index) in answer.points" :key="index">{{ point }}</li>
              </ul>
            </div>
          </ClayCard>
        </section>

        <!-- Insight -->
        <section>
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Habit insight</h2>
            <button type="button" class="text-link" @click="openHistory"><History :size="14" /> Past insights</button>
          </div>
          <ClayCard :tone="insight && insight.evidence?.source === 'ai' ? 'lavender' : 'surface'" padding="md">
            <div v-if="insight" class="stack-sm">
              <div class="row-center" style="gap: 6px; flex-wrap: wrap">
                <AiSourceBadge :source="insight.evidence?.source || 'local'" :label="insight.evidence?.source === 'ai' ? 'AI suggestion' : 'Local deterministic summary'" />
                <span class="tiny grow">{{ formatWhen(insight.created_at) }}</span>
                <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete this insight" :disabled="deletingId === insight.id" @click="removeInsight(insight.id)">
                  <Trash2 :size="15" />
                </button>
              </div>
              <p class="ai-insight-summary">{{ insight.summary }}</p>
              <ul v-if="(insight.evidence?.points || []).length" class="ai-insight-points">
                <li v-for="(point, index) in insight.evidence.points" :key="index">{{ point }}</li>
              </ul>
              <p v-if="insight.evidence?.usedFallback && insight.evidence?.fallbackReason" class="tiny">Built on this device ({{ fallbackReason(insight.evidence.fallbackReason) }}).</p>
              <p v-else-if="insight.evidence?.provider" class="tiny">
                Written by {{ insight.evidence.provider }}{{ insight.evidence.model ? ` / ${insight.evidence.model}` : '' }} from your shared habit facts. Rates and streaks are computed locally.
              </p>
            </div>
            <p v-else class="tiny" style="line-height: 1.5">
              No habit insight saved yet. Generate one for a short grounded summary; offline it uses local deterministic analysis.
            </p>
            <div class="ai-insight-actions">
              <button type="button" class="btn btn-primary btn-sm" :disabled="generating" @click="generate">
                <LoaderCircle v-if="generating" :size="15" class="spin" />
                <Sparkles v-else :size="15" />
                {{ generating ? 'Analyzing…' : insight ? 'Generate new insight' : 'Generate insight' }}
              </button>
              <button v-if="insight" type="button" class="btn btn-ghost btn-sm" :disabled="generating" @click="generate">
                <RefreshCw :size="14" /> Refresh
              </button>
            </div>
            <p class="tiny" style="margin-top: 8px; line-height: 1.45">
              Dawn AI never edits habit logs, schedules or XP. Accepting a suggestion only acknowledges it — adjustments happen in the Habits module.
            </p>
          </ClayCard>
        </section>

        <!-- Recommendations -->
        <section>
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Suggestions</h2>
          </div>
          <RecommendationList :recommendations="info.recommendations" :busy-id="recBusyId" @accept="acceptRec" @dismiss="dismissRec" />
        </section>
      </template>
    </div>

    <ClaySheet v-model="historyOpen" title="Past habit insights" subtitle="Stored on this device. Delete any you no longer want.">
      <div v-if="!history.length" class="empty-inline">No saved habit insights yet.</div>
      <div v-else class="stack-sm">
        <div v-for="row in history" :key="row.id" class="ai-history-row">
          <div class="grow">
            <div class="row-center" style="gap: 6px; flex-wrap: wrap">
              <AiSourceBadge :source="row.evidence?.source || 'local'" :label="row.evidence?.source === 'ai' ? 'AI' : 'Local'" />
              <span class="tiny">{{ formatWhen(row.created_at) }}</span>
            </div>
            <p class="ai-history-text">{{ row.summary }}</p>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete insight" @click="removeInsight(row.id)">
            <Trash2 :size="16" />
          </button>
        </div>
      </div>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import {
  Sprout, CircleAlert, Info, Flame, CircleDot, Target, LoaderCircle, Send, Sparkles, RefreshCw, History, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import AiSectionNav from 'src/components/ai/AiSectionNav.vue'
import AiSourceBadge from 'src/components/ai/AiSourceBadge.vue'
import RecommendationList from 'src/components/ai/RecommendationList.vue'
import { useUiStore } from 'src/stores/ui'
import { useAiStore } from 'src/stores/ai'
import { todayISO } from 'src/utils/dates'
import {
  deleteHabitInsight, generateHabitInsight, getHabitIntelligence, listHabitInsights
} from 'src/services/ai/habitService'
import { answerQuestion } from 'src/services/ai/assistantService'
import { acceptRecommendation, dismissRecommendation } from 'src/services/ai/recommendationService'

const ui = useUiStore()
const ai = useAiStore()

const info = ref(null)
const loading = ref(false)
const error = ref('')
const generating = ref(false)
const question = ref('')
const asking = ref(false)
const answer = ref(null)
const historyOpen = ref(false)
const history = ref([])
const deletingId = ref(null)
const recBusyId = ref(null)

const analysis = computed(() => info.value?.analysis || { habits: [], withData: [], streakRisks: [], bestWeekdays: [], goalLinks: [] })
const insight = computed(() => info.value?.latestInsight || null)
const bestWeekdays = computed(() => (analysis.value.bestWeekdays || []).slice(0, 4))
const goalLinks = computed(() => analysis.value.goalLinks || [])
const activeCount = computed(() => (analysis.value.habits || []).filter(habit => habit.active).length)
const dueToday = computed(() => (analysis.value.habits || []).filter(habit => habit.dueToday && !habit.completedToday))

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
function weekdayName(day) {
  const index = Number(day)
  return WEEKDAYS[index >= 0 && index <= 6 ? index : 0]
}
function frequencyText(habit) {
  if (habit.frequencyType === 'weekly') return `${habit.targetFrequency}× per week`
  if (habit.frequencyType === 'custom') return `${(habit.scheduleDays || []).length} selected days per week`
  return 'Daily'
}
function rateColor(rate) {
  if (rate === null || rate === undefined) return 'var(--surface-muted)'
  if (rate < 50) return 'var(--clay)'
  if (rate < 80) return 'var(--butter)'
  return 'var(--mint-strong)'
}
function formatWhen(value) {
  if (!value) return ''
  try {
    const date = new Date(value)
    return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  } catch {
    return ''
  }
}
function fallbackReason(reason) {
  return { ai_disabled: 'AI is off in settings', sharing_disabled: 'habit sharing is off', no_provider: 'no AI gateway configured', local: 'local only' }[reason] || reason
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    info.value = await getHabitIntelligence({ today: todayISO() })
  } catch (err) {
    error.value = String(err?.message || 'Could not load habit intelligence.')
    info.value = null
  } finally {
    loading.value = false
  }
}

async function generate() {
  generating.value = true
  error.value = ''
  try {
    await generateHabitInsight({ today: todayISO() })
    await load()
    ai.refresh(true).catch(() => {})
    ui.notify('Habit insight saved', 'success')
  } catch (err) {
    error.value = String(err?.message || 'Could not generate a habit insight.')
  } finally {
    generating.value = false
  }
}

async function removeInsight(id) {
  deletingId.value = id
  try {
    await deleteHabitInsight(id)
    await load()
    if (historyOpen.value) history.value = await listHabitInsights(12)
    ui.notify('Insight deleted', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Could not delete the insight.', 'error')
  } finally {
    deletingId.value = null
  }
}

async function openHistory() {
  historyOpen.value = true
  try {
    history.value = await listHabitInsights(12)
  } catch {
    history.value = []
  }
}

async function ask() {
  const text = question.value.trim()
  if (!text || asking.value) return
  asking.value = true
  answer.value = null
  try {
    answer.value = await answerQuestion(text, { module: 'habits', prefs: ai.preferences || undefined, today: todayISO() })
    ai.refresh(true).catch(() => {})
  } catch (err) {
    ui.notify(err?.message || 'Could not answer that question.', 'error')
  } finally {
    asking.value = false
  }
}

async function acceptRec(item) {
  recBusyId.value = item.id
  try {
    await acceptRecommendation(item.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update suggestion.', 'error')
  } finally {
    recBusyId.value = null
  }
}
async function dismissRec(item) {
  recBusyId.value = item.id
  try {
    await dismissRecommendation(item.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not dismiss suggestion.', 'error')
  } finally {
    recBusyId.value = null
  }
}

onMounted(() => {
  ai.refresh(true)
  load()
})
</script>

<style scoped>
.ai-loading {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 28px 0;
}
.ai-local-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.ai-stat-grid > .clay-card {
  border-radius: 20px;
  min-height: 96px;
}
.ai-stat-value {
  font-size: 0.98rem;
  font-weight: 800;
  line-height: 1.25;
  margin: 3px 0;
  color: var(--tone-ink, var(--text));
  overflow-wrap: anywhere;
}
.ai-risk-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 0;
  border-bottom: 1px solid var(--surface-muted);
}
.ai-risk-row:last-child {
  border-bottom: 0;
}
.ai-risk-row .btn {
  text-decoration: none;
  flex-shrink: 0;
}
.ai-risk-icon {
  width: 30px;
  height: 30px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.ai-weekday-list {
  display: grid;
  gap: 9px;
}
.ai-weekday {
  display: grid;
  grid-template-columns: 62px 1fr 38px;
  align-items: center;
  gap: 8px;
}
.ai-weekday__name {
  font-size: 0.75rem;
  font-weight: 700;
}
.ai-weekday__rate {
  font-size: 0.75rem;
  font-weight: 800;
  text-align: right;
  text-align: end;
}
.ai-weekday__count {
  grid-column: 2 / -1;
  margin-top: -5px;
}
.ai-habit-card {
  border-radius: 20px;
}
.ai-habit-card--muted {
  opacity: 0.72;
}
.ai-habit-name {
  font-size: 0.84rem;
  line-height: 1.3;
}
.ai-time-pill {
  display: inline-block;
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--surface-muted);
  font-size: 0.68rem;
  font-weight: 800;
  white-space: nowrap;
  color: var(--text);
  flex-shrink: 0;
}
.ai-linked-goal {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 8px;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
}
.ai-link-row {
  padding: 8px 0;
  border-bottom: 1px solid var(--surface-muted);
}
.ai-link-row:last-child {
  border-bottom: 0;
}
.ai-ask-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.ai-ask-row .field-input {
  flex: 1;
  min-width: 0;
}
.ai-ask-answer {
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--surface-muted);
}
.ai-ask-answer__text {
  font-size: 0.83rem;
  line-height: 1.55;
  margin-top: 6px;
  overflow-wrap: anywhere;
}
.ai-ask-points,
.ai-insight-points {
  margin: 7px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
  font-size: 0.76rem;
  line-height: 1.45;
  color: var(--text-soft);
}
.ai-insight-summary {
  font-size: 0.86rem;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.ai-insight-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.ai-history-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 2px;
  border-bottom: 1px solid var(--surface-muted);
}
.ai-history-row:last-child {
  border-bottom: 0;
}
.ai-history-text {
  font-size: 0.76rem;
  line-height: 1.45;
  color: var(--text-soft);
  margin-top: 4px;
  overflow-wrap: anywhere;
}
.empty-inline {
  padding: 18px 6px;
  text-align: center;
  color: var(--text-soft);
  font-size: 0.8rem;
}
</style>
