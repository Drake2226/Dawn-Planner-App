<template>
  <q-page class="page">
    <PageHeader eyebrow="Dawn AI" title="Weekly Life Review" subtitle="Compare real records from a week with the week before." />

    <div class="stack">
      <AiSectionNav />

      <!-- Week controls -->
      <AiPeriodNavigator
        v-model="selectedWeek"
        :current-value="currentWeekStart"
        kind="week"
        :week-start="Number(settings.weekStart ?? 1)"
      />

      <div v-if="loading" class="ai-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading reviews…</p>
      </div>

      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <template v-if="!loading">
        <!-- Generate / actions -->
        <ClayCard padding="md" class="ai-week-actions">
          <div class="row-start" style="gap: 10px">
            <span class="icon-bubble" style="background: var(--lavender); color: var(--tone-ink); flex-shrink: 0">
              <CalendarRange :size="20" />
            </span>
            <div class="grow">
              <p class="strong" style="font-size: 0.9rem">{{ reviewActionTitle }}</p>
              <p class="tiny" style="margin-top: 2px; line-height: 1.45">
                {{ review ? 'Generate a fresh review to replace the one shown. Past reviews stay in history until deleted.' : 'Build a weekly review from your recorded tasks, habits, budget and more.' }}
              </p>
            </div>
          </div>
          <div class="ai-week-actions__buttons">
            <button type="button" class="btn btn-primary btn-sm" :disabled="generating" @click="generate">
              <LoaderCircle v-if="generating" :size="15" class="spin" />
              <Sparkles v-else :size="15" />
              {{ generating ? 'Reviewing your week…' : review ? 'Generate new review' : 'Generate review' }}
            </button>
            <button v-if="review" type="button" class="btn btn-ghost btn-sm" :disabled="deleting" @click="removeReview(review.id)">
              <Trash2 :size="14" /> Delete
            </button>
            <button type="button" class="btn btn-ghost btn-sm" @click="openHistory">
              <History :size="14" /> History ({{ reviews.length }})
            </button>
          </div>
          <p v-if="!ai.hasProvider || !ai.preferences?.ai_enabled" class="ai-local-hint">
            <Info :size="14" /> AI gateway is not active, so Dawn AI writes the review with deterministic local analysis. It is labeled as local below.
          </p>
          <p v-if="ai.preferences && !ai.preferences.journal_analysis_enabled" class="ai-local-hint">
            <ShieldCheck :size="14" /> Journal analysis is off, so journal entries are not part of this review.
          </p>
        </ClayCard>

        <template v-if="review">
          <!-- Report -->
          <ClayCard :tone="reportSource === 'ai' ? 'lavender' : 'surface'" padding="md">
            <div class="row-center" style="gap: 6px; flex-wrap: wrap">
              <AiSourceBadge :source="reportSource" :label="reportSource === 'ai' ? 'AI suggestion · review before relying on it' : 'Local deterministic review'" />
              <span v-if="review.status === 'saved'" class="badge badge--mint"><CheckCircle2 :size="12" /> Reflection saved</span>
              <span class="tiny grow">{{ formatWhen(review.created_at) }}</span>
            </div>
            <p class="ai-report-summary">{{ report.summary }}</p>
            <p v-if="report.meta?.usedFallback && report.meta?.fallbackReason" class="tiny" style="margin-top: 4px">
              {{ fallbackReason(report.meta.fallbackReason) }}
            </p>
            <p v-else-if="reportSource === 'ai' && review.provider_name" class="tiny" style="margin-top: 4px">
              Written by {{ review.provider_name }}{{ review.model ? ` / ${review.model}` : '' }} from your shared weekly snapshot.
            </p>
            <p v-if="(report.meta?.omittedModules || []).length" class="tiny" style="margin-top: 4px">
              Not shared with AI: {{ report.meta.omittedModules.join(', ') }}.
            </p>
          </ClayCard>

          <!-- Snapshot comparison -->
          <section v-if="snapshot">
            <div class="section-head" style="margin: 4px 2px 9px">
              <h2 class="section-title">Week at a glance</h2>
              <AiSourceBadge source="record" label="Actual records" />
            </div>
            <div class="ai-stat-grid">
              <ClayCard tone="sky" padding="sm">
                <p class="eyebrow">Tasks completed</p>
                <p class="ai-stat-value">{{ snapTasks.completed }}</p>
                <p class="tiny">{{ changeText(snapTasks.completed, snapTasks.previous?.completed, 'vs last week') }}</p>
              </ClayCard>
              <ClayCard tone="mint" padding="sm">
                <p class="eyebrow">Habit consistency</p>
                <p class="ai-stat-value">{{ snapHabits.completionRate === null || snapHabits.completionRate === undefined ? '—' : `${snapHabits.completionRate}%` }}</p>
                <p class="tiny">{{ prevHabitText }}</p>
              </ClayCard>
              <ClayCard tone="butter" padding="sm">
                <p class="eyebrow">Recorded spending</p>
                <p class="ai-stat-value">{{ snapBudget.hasData ? money(snapBudget.expenses) : '—' }}</p>
                <p class="tiny">{{ snapBudget.hasData ? spendingChangeText : noSpendingText }}</p>
              </ClayCard>
              <ClayCard tone="lavender" padding="sm">
                <p class="eyebrow">Journal</p>
                <p class="ai-stat-value">{{ snapJournal.included ? snapJournal.entryCount : 'Off' }}</p>
                <p class="tiny">{{ snapJournal.included ? `included entries across ${snapJournal.activeDays} ${snapJournal.activeDays === 1 ? 'day' : 'days'}` : 'Journal analysis is off or not included.' }}</p>
              </ClayCard>
            </div>

            <ClayCard padding="sm" style="margin-top: 10px">
              <div class="ai-snap-row">
                <div>
                  <p class="eyebrow">Calendar events</p>
                  <p class="strong" style="font-size: 0.82rem">{{ snapEvents.count }} {{ snapEvents.count === 1 ? 'event' : 'events' }} · {{ roundHours(snapEvents.totalMinutes) }}h</p>
                </div>
                <div>
                  <p class="eyebrow">Active goals</p>
                  <p class="strong" style="font-size: 0.82rem">{{ snapGoals.activeCount }} · avg {{ snapGoals.averageProgress === null || snapGoals.averageProgress === undefined ? '—' : `${snapGoals.averageProgress}%` }}</p>
                </div>
                <div>
                  <p class="eyebrow">Focus time</p>
                  <p class="strong" style="font-size: 0.82rem">{{ snapFocus.hasData ? `${snapFocus.minutes} min` : 'No sessions' }}</p>
                </div>
              </div>
              <p v-if="(snapGoals.atRisk || []).length" class="ai-at-risk">
                <TriangleAlert :size="14" />
                <span>{{ snapGoals.atRisk.length }} goal{{ snapGoals.atRisk.length === 1 ? '' : 's' }} approaching target date below 70% progress: {{ snapGoals.atRisk.map(goal => goal.title).join(', ') }}.</span>
              </p>
              <p class="tiny" style="margin-top: 8px; line-height: 1.45">{{ snapshot.actualsNote || 'All figures are computed from recorded app data for the date ranges shown.' }}</p>
            </ClayCard>
          </section>

          <!-- Highlights & challenges -->
          <div v-if="(report.highlights || []).length || (report.challenges || []).length" class="ai-two-col">
            <ClayCard v-if="(report.highlights || []).length" tone="mint" padding="sm">
              <p class="eyebrow">Highlights</p>
              <ul class="ai-report-list">
                <li v-for="(item, index) in report.highlights" :key="index">{{ item }}</li>
              </ul>
            </ClayCard>
            <ClayCard v-if="(report.challenges || []).length" tone="peach" padding="sm">
              <p class="eyebrow">Challenges</p>
              <ul class="ai-report-list">
                <li v-for="(item, index) in report.challenges" :key="index">{{ item }}</li>
              </ul>
            </ClayCard>
          </div>

          <!-- Suggestions -->
          <section v-if="(report.suggestions || []).length">
            <div class="section-head" style="margin: 4px 2px 9px">
              <h2 class="section-title">Suggestions for next week</h2>
            </div>
            <div class="stack-sm">
              <ClayCard v-for="(item, index) in report.suggestions" :key="index" padding="sm" class="ai-report-suggestion">
                <div class="row-center" style="gap: 6px; flex-wrap: wrap; margin-bottom: 4px">
                  <span class="badge" :class="item.priority === 'high' ? 'badge--peach' : item.priority === 'low' ? 'badge--sky' : 'badge--butter'">{{ titleCase(item.priority || 'medium') }} priority</span>
                  <span v-if="item.module" class="badge badge--pastel">{{ moduleLabel(item.module) }}</span>
                </div>
                <p class="strong" style="font-size: 0.84rem; line-height: 1.35">{{ item.title }}</p>
                <p v-if="item.explanation" class="tiny" style="margin-top: 4px; line-height: 1.5">{{ item.explanation }}</p>
              </ClayCard>
            </div>
          </section>

          <!-- Focus next week & questions -->
          <div v-if="(report.focusNextWeek || []).length || (report.reflectionQuestions || []).length" class="ai-two-col">
            <ClayCard v-if="(report.focusNextWeek || []).length" padding="sm">
              <p class="eyebrow">Focus for next week</p>
              <ul class="ai-report-list">
                <li v-for="(item, index) in report.focusNextWeek" :key="index">{{ item }}</li>
              </ul>
            </ClayCard>
            <ClayCard v-if="(report.reflectionQuestions || []).length" padding="sm">
              <p class="eyebrow">Reflection questions</p>
              <ul class="ai-report-list">
                <li v-for="(item, index) in report.reflectionQuestions" :key="index">{{ item }}</li>
              </ul>
            </ClayCard>
          </div>

          <!-- Reflection -->
          <ClayCard padding="md">
            <label class="field" style="margin-bottom: 8px">
              <span class="field-label">Your reflection (stays on this device)</span>
              <textarea
                v-model="reflectionDraft"
                class="field-textarea"
                rows="3"
                maxlength="4000"
                placeholder="What do you want to remember or change after reading this review?"
              ></textarea>
            </label>
            <div class="row-between" style="gap: 8px; flex-wrap: wrap">
              <span class="tiny">{{ reflectionDirty ? 'Unsaved changes' : (review.reflection ? 'Reflection saved' : 'No reflection written yet') }}</span>
              <div class="row-center" style="gap: 7px">
                <button v-if="review.reflection" type="button" class="btn btn-ghost btn-sm" :disabled="savingReflection" @click="clearReflection">Clear</button>
                <button type="button" class="btn btn-soft btn-sm" :disabled="savingReflection || !reflectionDirty" @click="saveReflection">
                  <LoaderCircle v-if="savingReflection" :size="14" class="spin" />
                  <Check v-else :size="14" />
                  Save reflection
                </button>
              </div>
            </div>
          </ClayCard>

          <p class="tiny ai-footnote">
            Weekly reviews use real records only. Budget figures are recorded transactions, not forecasts. AI wording is a suggestion; suggestions never change data. Dawn AI does not diagnose health or mental health conditions.
          </p>
        </template>

        <EmptyState
          v-else
          :icon="CalendarRange"
          title="No weekly review yet"
          :text="emptyReviewText"
          action-label="Generate review"
          :show-plus="false"
          @action="generate"
        />
      </template>
    </div>

    <ClaySheet v-model="historyOpen" title="Weekly review history" subtitle="Every review stays on this device until you delete it.">
      <div v-if="!reviews.length" class="empty-inline">No weekly reviews yet.</div>
      <div v-else class="stack-sm">
        <div v-for="row in reviews" :key="row.id" class="ai-history-row">
          <button type="button" class="ai-history-main" @click="openReviewWeek(row.week_start)">
            <span class="strong">{{ formatDate(row.week_start) }} – {{ formatDate(row.week_end) }}</span>
            <span class="tiny">{{ row.report?.source === 'ai' ? 'AI-assisted' : 'Local deterministic' }} · {{ row.status === 'saved' ? 'Reflection saved' : 'Generated' }} · {{ formatWhen(row.created_at) }}</span>
          </button>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete review" @click="removeReview(row.id)">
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
  CalendarRange, Sparkles, LoaderCircle, Info, ShieldCheck, CircleAlert,
  History, Trash2, CheckCircle2, TriangleAlert, Check
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AiSectionNav from 'src/components/ai/AiSectionNav.vue'
import AiPeriodNavigator from 'src/components/ai/AiPeriodNavigator.vue'
import AiSourceBadge from 'src/components/ai/AiSourceBadge.vue'
import { useFormat } from 'src/composables/useFormat'
import { useUiStore } from 'src/stores/ui'
import { useAiStore } from 'src/stores/ai'
import { startOfWeek, todayISO } from 'src/utils/dates'
import {
  deleteWeeklyReview, generateWeeklyReview, listWeeklyReviews, saveWeeklyReflection
} from 'src/services/ai/weeklyService'

const ui = useUiStore()
const ai = useAiStore()
const { money, settings, date: formatDate } = useFormat()

const today = todayISO()
const currentWeekStart = computed(() => startOfWeek(today, Number(settings.weekStart ?? 1)))
const selectedWeek = ref(currentWeekStart.value)
const reviews = ref([])
const loading = ref(false)
const generating = ref(false)
const deleting = ref(false)
const savingReflection = ref(false)
const error = ref('')
const reflectionDraft = ref('')
const historyOpen = ref(false)

const isCurrentWeek = computed(() => selectedWeek.value === currentWeekStart.value)
const review = computed(() => reviews.value.find(row => row.week_start === selectedWeek.value) || null)
const reviewActionTitle = computed(() => {
  if (review.value) return isCurrentWeek.value ? 'Review for this week' : 'Review for the selected week'
  return isCurrentWeek.value ? 'No review for this week yet' : 'No review for the selected week yet'
})
const emptyReviewText = computed(() => (
  isCurrentWeek.value
    ? "Generate a review to compare this week's tasks, habits, spending, goals and focus with last week."
    : "Generate a review to compare the selected week's tasks, habits, spending, goals and focus with the week before."
))
const noSpendingText = computed(() => (
  isCurrentWeek.value
    ? 'No transactions in this week or the week before.'
    : 'No transactions in the selected week or the week before.'
))
const snapshot = computed(() => review.value?.snapshot || null)
const report = computed(() => review.value?.report || {})
const reportSource = computed(() => report.value.source === 'ai' ? 'ai' : 'local')
const reflectionDirty = computed(() => String(reflectionDraft.value || '') !== String(review.value?.reflection || ''))

const snapTasks = computed(() => snapshot.value?.tasks || { completed: 0, previous: {}, change: {} })
const snapEvents = computed(() => snapshot.value?.events || { count: 0, totalMinutes: 0 })
const snapHabits = computed(() => snapshot.value?.habits || { completionRate: null })
const snapBudget = computed(() => snapshot.value?.budget || { hasData: false })
const snapGoals = computed(() => snapshot.value?.goals || { activeCount: 0, atRisk: [] })
const snapFocus = computed(() => snapshot.value?.focus || { hasData: false, minutes: 0 })
const snapJournal = computed(() => snapshot.value?.journal || { included: false })
const prevHabitText = computed(() => {
  const current = snapHabits.value.completionRate
  const prev = snapHabits.value.previousCompletionRate
  if (current === null || current === undefined) return 'No measurable habit days yet.'
  if (prev === null || prev === undefined) return 'No previous-week comparison available.'
  const delta = current - prev
  if (delta === 0) return `Same as last week (${prev}%).`
  return `${delta > 0 ? '+' : ''}${delta} points vs last week (${prev}%).`
})
const spendingChangeText = computed(() => {
  const change = snapBudget.value.change || {}
  const prev = snapBudget.value.previous?.expenses
  if (change.expensesPercent !== null && change.expensesPercent !== undefined) {
    return `${change.expensesPercent > 0 ? '+' : ''}${change.expensesPercent}% vs last week (${money(prev || 0)})`
  }
  return `Last week: ${money(prev || 0)}`
})

function changeText(current, previous, suffix) {
  if (previous === null || previous === undefined) return `No comparison available`
  const diff = Number(current || 0) - Number(previous || 0)
  if (diff === 0) return `Same as last week (${previous})`
  return `${diff > 0 ? '+' : ''}${diff} ${suffix} (${previous})`
}
function roundHours(minutes) {
  return Math.round(((Number(minutes) || 0) / 60) * 10) / 10
}
function titleCase(value) {
  const text = String(value || '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
function moduleLabel(module) {
  return { tasks: 'Tasks', habits: 'Habits', goals: 'Goals', budget: 'Budget', journal: 'Journal', focus: 'Focus', events: 'Calendar', wellness: 'Wellness' }[module] || titleCase(module)
}
function fallbackReason(reason) {
  return { ai_disabled: 'Built locally because AI is off in settings.', sharing_disabled: 'Built locally because module sharing is off.', no_provider: 'Built locally because no AI gateway is configured.', local: 'Built locally from the same snapshot.' }[reason] || ''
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

async function loadReviews() {
  loading.value = true
  error.value = ''
  try {
    reviews.value = await listWeeklyReviews(30)
  } catch (err) {
    error.value = String(err?.message || 'Could not load weekly reviews.')
    reviews.value = []
  } finally {
    loading.value = false
  }
  syncReflection()
}

function syncReflection() {
  reflectionDraft.value = review.value?.reflection || ''
}

async function generate() {
  if (generating.value) return
  generating.value = true
  error.value = ''
  try {
    await generateWeeklyReview({ weekStart: selectedWeek.value, today })
    await loadReviews()
    ai.refresh(true).catch(() => {})
    ui.notify('Weekly review ready', 'success')
  } catch (err) {
    error.value = String(err?.message || 'Could not generate the weekly review.')
  } finally {
    generating.value = false
  }
}

async function removeReview(id) {
  if (deleting.value) return
  deleting.value = true
  try {
    await deleteWeeklyReview(id)
    await loadReviews()
    ui.notify('Weekly review deleted', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Could not delete the review.', 'error')
  } finally {
    deleting.value = false
  }
}

async function saveReflection() {
  if (!review.value || savingReflection.value) return
  savingReflection.value = true
  try {
    await saveWeeklyReflection(review.value.id, reflectionDraft.value)
    await loadReviews()
    ui.notify('Reflection saved', 'success')
  } catch (err) {
    ui.notify(err?.message || 'Could not save reflection.', 'error')
  } finally {
    savingReflection.value = false
  }
}

async function clearReflection() {
  if (!review.value || savingReflection.value) return
  reflectionDraft.value = ''
  await saveReflection()
}

function openHistory() {
  historyOpen.value = true
}
function openReviewWeek(weekStart) {
  selectedWeek.value = startOfWeek(weekStart, Number(settings.weekStart ?? 1))
  historyOpen.value = false
}

watch(selectedWeek, () => {
  syncReflection()
})
watch(review, () => {
  syncReflection()
})

onMounted(() => {
  ai.refresh(true)
  loadReviews()
})
</script>

<style scoped>
.ai-loading {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 28px 0;
}
.ai-week-actions__buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.ai-local-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-report-summary {
  font-size: 0.88rem;
  line-height: 1.55;
  margin-top: 9px;
  overflow-wrap: anywhere;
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
  font-size: 1.05rem;
  font-weight: 800;
  line-height: 1.2;
  margin: 3px 0;
  color: var(--tone-ink, var(--text));
  overflow-wrap: anywhere;
}
.ai-snap-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.ai-at-risk {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.73rem;
  font-weight: 600;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.ai-two-col > .clay-card {
  border-radius: 20px;
  min-height: 100px;
}
.ai-report-list {
  margin: 6px 0 0;
  padding-left: 17px;
  display: grid;
  gap: 5px;
  font-size: 0.77rem;
  line-height: 1.48;
  color: var(--tone-ink, var(--text));
}
.ai-report-suggestion {
  border-radius: 20px;
}
.ai-history-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 2px;
  border-bottom: 1px solid var(--surface-muted);
}
.ai-history-row:last-child {
  border-bottom: 0;
}
.ai-history-main {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  text-align: left;
  font: inherit;
  color: var(--text);
  cursor: pointer;
  padding: 5px;
  border-radius: 10px;
}
.ai-history-main:hover {
  background: var(--surface-muted);
}
.ai-history-main .strong {
  font-size: 0.82rem;
}
.ai-history-main .tiny {
  line-height: 1.35;
  white-space: normal;
}
.ai-footnote {
  line-height: 1.5;
  padding: 0 2px 8px;
}
.empty-inline {
  padding: 18px 6px;
  text-align: center;
  color: var(--text-soft);
  font-size: 0.8rem;
}
@media (max-width: 420px) {
  .ai-two-col {
    grid-template-columns: 1fr;
  }
  .ai-snap-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
