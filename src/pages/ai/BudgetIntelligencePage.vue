<template>
  <q-page class="page">
    <PageHeader eyebrow="Dawn AI" title="Budget Intelligence" subtitle="Patterns, anomalies and forecasts from your recorded money data." />

    <div class="stack">
      <AiSectionNav />

      <!-- Month controls -->
      <AiPeriodNavigator v-model="month" :current-value="currentMonth" kind="month" />

      <div v-if="loading" class="ai-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Reading your budget data…</p>
      </div>

      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <template v-if="info">
        <!-- Actual record overview -->
        <section>
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">{{ isCurrentMonth ? 'Recorded this month' : `Recorded in ${monthLabel}` }}</h2>
            <AiSourceBadge source="record" label="Actual records" />
          </div>
          <div class="ai-stat-grid">
            <ClayCard tone="peach" padding="sm">
              <p class="eyebrow">Spent</p>
              <p class="ai-stat-value">{{ money(analysis.expenses || 0) }}</p>
              <p class="tiny">{{ analysis.transactionCount || 0 }} recorded {{ (analysis.transactionCount || 0) === 1 ? 'transaction' : 'transactions' }}</p>
            </ClayCard>
            <ClayCard tone="mint" padding="sm">
              <p class="eyebrow">Budget left</p>
              <p class="ai-stat-value">{{ money(overview.remainingBudget ?? 0) }}</p>
              <p class="tiny">of {{ money(overview.allocatedBudget || 0) }} allocated</p>
            </ClayCard>
            <ClayCard tone="sky" padding="sm">
              <p class="eyebrow">Income</p>
              <p class="ai-stat-value">{{ money(analysis.income || 0) }}</p>
              <p class="tiny">recorded in this period</p>
            </ClayCard>
            <ClayCard tone="butter" padding="sm">
              <p class="eyebrow">{{ forecast?.isEstimate ? 'Month-end forecast' : 'Month-end spending' }}</p>
              <template v-if="forecast?.isEstimate">
                <p class="ai-stat-value">{{ money(forecast.projectedSpending || 0) }}</p>
                <p class="tiny">Estimate · {{ forecast.confidence?.label || 'limited data' }}</p>
              </template>
              <template v-else>
                <p class="ai-stat-value">{{ money(forecast?.actualSpending ?? analysis.expenses ?? 0) }}</p>
                <p class="tiny">Completed month · actual spending</p>
              </template>
            </ClayCard>
          </div>
          <p v-if="forecast?.isEstimate" class="ai-forecast-note">
            <TriangleAlert :size="14" />
            <span>Forecast is a projection, not an actual record: {{ forecast.disclaimer }}</span>
          </p>
        </section>

        <!-- Categories -->
        <section v-if="categories.length">
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Budgets by category</h2>
            <span class="tiny">{{ monthLabel }}</span>
          </div>
          <ClayCard padding="md">
            <div v-for="item in categories" :key="item.category" class="ai-cat-row">
              <div class="row-between" style="gap: 8px">
                <span class="strong ai-cat-name">{{ item.category }}</span>
                <span class="tiny">{{ money(item.spent || 0) }}<template v-if="item.budget > 0"> / {{ money(item.budget) }}</template></span>
              </div>
              <ProgressBar
                :value="item.budget > 0 ? Math.min(100, Number(item.utilization) || 0) : 0"
                :color="item.status === 'over' ? 'var(--clay)' : item.status === 'near' ? 'var(--warm, #d9a441)' : 'var(--mint-strong)'"
                :height="8"
                :aria-label="`${item.category} budget used`"
              />
              <p class="tiny" style="margin-top: 3px">
                <template v-if="item.budget > 0">{{ item.utilization }}% used · {{ item.status === 'over' ? `${money(Math.abs(item.remaining || 0))} over budget` : `${money(item.remaining || 0)} remaining` }}</template>
                <template v-else>No budget allocated for this category.</template>
              </p>
            </div>
          </ClayCard>
        </section>

        <!-- Anomalies -->
        <section v-if="info.anomalies.length">
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Worth a look</h2>
            <span class="tiny">{{ info.anomalies.length }} flagged locally</span>
          </div>
          <div class="stack-sm">
            <ClayCard v-for="anomaly in info.anomalies" :key="anomaly.id" padding="sm" class="ai-anomaly">
              <div class="row-start" style="gap: 9px">
                <span class="icon-bubble icon-bubble--sm" :style="{ background: anomaly.severity === 'high' ? 'var(--peach)' : 'var(--butter)', color: 'var(--tone-ink)' }">
                  <TriangleAlert :size="16" />
                </span>
                <div class="grow">
                  <p class="ai-anomaly__title">{{ anomaly.title }}</p>
                  <p class="ai-anomaly__detail">{{ anomaly.detail }}</p>
                </div>
              </div>
            </ClayCard>
          </div>
          <p class="tiny" style="margin: 6px 2px 0; line-height: 1.45">Flags are deterministic checks on your records for review — they are not accusations.</p>
        </section>

        <!-- Ask -->
        <section>
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">{{ isCurrentMonth ? 'Ask about this month' : `Ask about ${monthLabel}` }}</h2>
          </div>
          <ClayCard padding="md">
            <div class="ai-ask-row">
              <input
                v-model="question"
                class="field-input"
                type="text"
                maxlength="400"
                placeholder="e.g. How much did I spend on Food? What is my forecast?"
                aria-label="Ask a budget question"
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
                <AiSourceBadge v-if="answer.isEstimate" source="forecast" />
                <span class="tiny">{{ answer.basis }}</span>
              </div>
              <p class="ai-ask-answer__text">{{ answer.answer }}</p>
              <ul v-if="answer.points?.length" class="ai-ask-points">
                <li v-for="(point, index) in answer.points" :key="index">{{ point }}</li>
              </ul>
            </div>
          </ClayCard>
        </section>

        <!-- AI insight -->
        <section>
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Budget insight</h2>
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
              <p v-if="insight.evidence?.usedFallback" class="tiny">
                {{ insight.evidence.fallbackReason ? `Built on this device (${fallbackReason(insight.evidence.fallbackReason)}).` : 'Built on this device from the same records.' }}
              </p>
              <p v-else-if="insight.evidence?.provider" class="tiny">
                Written by {{ insight.evidence.provider }}{{ insight.evidence.model ? ` / ${insight.evidence.model}` : '' }} from your shared budget facts. Check figures against the records above.
              </p>
            </div>
            <p v-else class="tiny" style="line-height: 1.5">
              No insight saved for {{ isCurrentMonth ? 'this month' : monthLabel }} yet. Generate one to get a short grounded summary. It works offline with local analysis and uses AI only when configured.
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
              Dawn AI does not move money, pay bills, edit budgets or record transactions. Suggestions are informational only.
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

    <ClaySheet v-model="historyOpen" title="Past budget insights" subtitle="Stored on this device. Delete any you no longer want.">
      <div v-if="!history.length" class="empty-inline">No saved budget insights yet.</div>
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
import { ref, computed, watch, onMounted } from 'vue'
import {
  CircleAlert, TriangleAlert, Send, LoaderCircle, Sparkles, RefreshCw,
  History, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import AiSectionNav from 'src/components/ai/AiSectionNav.vue'
import AiPeriodNavigator from 'src/components/ai/AiPeriodNavigator.vue'
import AiSourceBadge from 'src/components/ai/AiSourceBadge.vue'
import RecommendationList from 'src/components/ai/RecommendationList.vue'
import { useFormat } from 'src/composables/useFormat'
import { useUiStore } from 'src/stores/ui'
import { useAiStore } from 'src/stores/ai'
import { formatMonthLabel, monthKey, todayISO } from 'src/utils/dates'
import {
  deleteBudgetInsight, generateBudgetInsight, getBudgetIntelligence, listBudgetInsights
} from 'src/services/ai/budgetService'
import { answerQuestion } from 'src/services/ai/assistantService'
import { acceptRecommendation, dismissRecommendation } from 'src/services/ai/recommendationService'

const ui = useUiStore()
const ai = useAiStore()
const { money } = useFormat()

const currentMonth = monthKey(todayISO())
const month = ref(currentMonth)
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

const insight = computed(() => info.value?.latestInsight || null)
const analysis = computed(() => info.value?.data?.analysis || {})
const overview = computed(() => info.value?.data?.overview || {})
const forecast = computed(() => info.value?.data?.forecast || null)
const categories = computed(() => {
  const list = info.value?.data?.budgetSummary?.categories || []
  return [...list]
    .filter(item => (Number(item.spent) || 0) > 0 || (Number(item.budget) || 0) > 0)
    .sort((a, b) => (Number(b.spent) || 0) - (Number(a.spent) || 0))
    .slice(0, 8)
})
const isCurrentMonth = computed(() => month.value === currentMonth)
const monthLabel = computed(() => formatMonthLabel(month.value))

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
  return { ai_disabled: 'AI is off in settings', sharing_disabled: 'finance sharing is off', no_provider: 'no AI gateway configured', local: 'local only' }[reason] || reason
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    info.value = await getBudgetIntelligence({ month: month.value })
  } catch (err) {
    error.value = String(err?.message || 'Could not load budget intelligence.')
    info.value = null
  } finally {
    loading.value = false
  }
}

async function generate() {
  if (!info.value) return
  generating.value = true
  error.value = ''
  try {
    await generateBudgetInsight({ month: month.value })
    await load()
    ai.refresh(true).catch(() => {})
    ui.notify('Budget insight saved', 'success')
  } catch (err) {
    error.value = String(err?.message || 'Could not generate a budget insight.')
  } finally {
    generating.value = false
  }
}

async function removeInsight(id) {
  deletingId.value = id
  try {
    await deleteBudgetInsight(id)
    await load()
    if (historyOpen.value) history.value = await listBudgetInsights(12)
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
    history.value = await listBudgetInsights(12)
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
    const prefs = ai.preferences || undefined
    const result = await answerQuestion(text, { module: 'budget', prefs, today: todayISO(), month: month.value })
    answer.value = result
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

watch(month, () => {
  answer.value = null
  question.value = ''
  load()
})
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
.ai-stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.ai-stat-grid > .clay-card {
  border-radius: 20px;
  min-height: 102px;
}
.ai-stat-value {
  font-size: 1.08rem;
  font-weight: 800;
  line-height: 1.2;
  margin: 3px 0;
  color: var(--tone-ink, var(--text));
  overflow-wrap: anywhere;
}
.ai-forecast-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 8px;
  font-size: 0.71rem;
  line-height: 1.45;
  color: var(--text-soft);
  padding: 0 2px;
}
.ai-cat-row {
  padding-bottom: 11px;
  margin-bottom: 11px;
  border-bottom: 1px solid var(--surface-muted);
}
.ai-cat-row:last-child {
  border-bottom: 0;
  margin-bottom: 0;
  padding-bottom: 0;
}
.ai-cat-name {
  font-size: 0.82rem;
}
.ai-anomaly {
  border-radius: 20px;
}
.ai-anomaly__title {
  font-size: 0.83rem;
  font-weight: 800;
  line-height: 1.3;
}
.ai-anomaly__detail {
  font-size: 0.75rem;
  line-height: 1.5;
  color: var(--text-soft);
  margin-top: 3px;
  overflow-wrap: anywhere;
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
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
