<template>
  <q-page class="page">
    <PageHeader eyebrow="Dawn AI" title="Journal Intelligence" subtitle="Consent-first reflection on your own words. Never a diagnosis." />

    <div class="stack">
      <AiSectionNav />

      <!-- Opt-in gate -->
      <template v-if="loaded && info && !info.enabled">
        <ClayCard tone="lavender" padding="md">
          <div class="row-start" style="gap: 11px">
            <span class="icon-bubble" style="background: rgba(255,255,255,0.45); color: var(--tone-ink); flex-shrink: 0">
              <ShieldCheck :size="21" />
            </span>
            <div class="grow">
              <p class="eyebrow">Explicit opt-in required</p>
              <h2 class="ai-gate-title">Journal analysis is off</h2>
              <p class="ai-gate-text">
                Dawn AI will not read, count, summarize or send your journal entries until you explicitly turn journal analysis on in Dawn AI settings. Emotion and theme analysis has its own separate consent.
              </p>
            </div>
          </div>
          <ul class="ai-gate-list">
            <li>Excluded entries are removed before any counting, local analysis or AI context building.</li>
            <li>Journal text is never written to logs, analytics or weekly snapshots, and is never used for training.</li>
            <li>Generated insights can be deleted at any time. Turning consent off deletes them automatically.</li>
            <li>Reflections are non-clinical and never diagnose a condition.</li>
          </ul>
          <div class="ai-gate-actions">
            <button type="button" class="btn btn-primary btn-sm" @click="router.push('/ai/settings')">
              <Settings2 :size="15" /> Open privacy settings
            </button>
            <button type="button" class="btn btn-soft btn-sm" @click="router.push('/journal/entries')">
              <NotebookPen :size="15" /> Go to journal entries
            </button>
          </div>
        </ClayCard>
      </template>

      <div v-if="loading" class="ai-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading your journal analysis…</p>
      </div>

      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <template v-if="loaded && info && info.enabled">
        <!-- Range + consent -->
        <ClayCard padding="sm">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap">
            <SegmentedControl v-model="rangeDays" :options="rangeOptions" aria-label="Analysis period" />
            <button type="button" class="btn btn-ghost btn-sm" @click="router.push('/ai/settings')">
              <Settings2 :size="14" /> Consent settings
            </button>
          </div>
          <div class="row-center" style="gap: 6px; flex-wrap: wrap; margin-top: 9px">
            <AiSourceBadge source="local" label="Local deterministic analysis" />
            <span class="tiny">{{ info.window.startDate }} → {{ info.window.endDate }}</span>
          </div>
          <p v-if="!info.consent.emotionEnabled" class="ai-consent-note">
            <Info :size="14" />
            <span>
              Emotion and theme analysis is off. Keyword themes and mood summaries stay hidden until you enable that separate consent in settings.
              <button type="button" class="text-link" style="margin-left: 4px" @click="router.push('/ai/settings')">Open settings</button>
            </span>
          </p>
        </ClayCard>

        <!-- Stats -->
        <div class="ai-stat-grid">
          <ClayCard tone="rose" padding="sm">
            <p class="eyebrow">Included entries</p>
            <p class="ai-stat-value">{{ analysis.entryCount }}</p>
            <p class="tiny">{{ info.excludedInRange || 0 }} excluded in this period</p>
          </ClayCard>
          <ClayCard tone="sky" padding="sm">
            <p class="eyebrow">Days written</p>
            <p class="ai-stat-value">{{ analysis.activeDays }}</p>
            <p class="tiny">within the selected period</p>
          </ClayCard>
          <ClayCard tone="mint" padding="sm">
            <p class="eyebrow">Words</p>
            <p class="ai-stat-value">{{ analysis.totalWords.toLocaleString() }}</p>
            <p class="tiny">about {{ analysis.averageWords }} per entry</p>
          </ClayCard>
          <ClayCard tone="butter" padding="sm">
            <p class="eyebrow">Total excluded</p>
            <p class="ai-stat-value">{{ info.excludedCount }}</p>
            <p class="tiny">never analyzed or shared</p>
          </ClayCard>
        </div>

        <!-- Local summary -->
        <ClayCard padding="md">
          <div class="row-between" style="gap: 8px; margin-bottom: 6px">
            <h2 class="section-title">Local summary</h2>
            <AiSourceBadge source="cache" label="Computed on device" />
          </div>
          <p class="ai-summary-text">{{ info.localSummary }}</p>
          <div v-if="analysis.tags.length || analysis.categories.length" class="chip-row" style="margin-top: 9px">
            <span v-for="tag in analysis.tags" :key="`tag-${tag.tag}`" class="chip chip--plain">#{{ tag.tag }} · {{ tag.count }}</span>
            <span v-for="cat in analysis.categories" :key="`cat-${cat.category}`" class="chip chip--plain">{{ cat.category }} · {{ cat.count }}</span>
          </div>
        </ClayCard>

        <!-- Emotion & themes -->
        <ClayCard v-if="info.consent.emotionEnabled" padding="md">
          <div class="row-between" style="gap: 8px; margin-bottom: 6px">
            <h2 class="section-title">Keyword themes &amp; mood</h2>
            <AiSourceBadge source="local" label="Keyword matches only" />
          </div>
          <div v-if="analysis.themes.length" class="stack-sm">
            <div v-for="theme in analysis.themes" :key="theme.id" class="ai-theme-row">
              <div class="row-between" style="gap: 8px">
                <span class="strong" style="font-size: 0.82rem">{{ theme.label }}</span>
                <span class="tiny">{{ theme.entryCount }} of {{ analysis.entryCount }} {{ analysis.entryCount === 1 ? 'entry' : 'entries' }} · {{ theme.share }}%</span>
              </div>
              <ProgressBar :value="theme.share" color="var(--rose)" :height="7" :aria-label="`${theme.label} share of included entries`" />
              <p v-if="theme.matchedWords?.length" class="tiny" style="margin-top: 3px">Matched words: {{ theme.matchedWords.join(', ') }}</p>
            </div>
          </div>
          <p v-else class="tiny" style="line-height: 1.5">No keyword theme appeared in two or more included entries in this period.</p>
          <p class="ai-disclaimer">
            <TriangleAlert :size="14" /> These are simple keyword matches, not an emotional assessment, diagnosis or clinical screening. Dawn AI does not diagnose health or mental health conditions.
          </p>

          <div class="ai-mood-box">
            <p class="eyebrow">Mood check-ins</p>
            <template v-if="analysis.moodSummary.recordedDays === 0">
              <p class="tiny" style="margin-top: 3px; line-height: 1.45">No mood check-ins were recorded in this period.</p>
            </template>
            <template v-else-if="analysis.moodSummary.hasEnoughData">
              <p class="strong" style="font-size: 0.86rem; margin: 3px 0">Average score {{ analysis.moodSummary.averageScore }} across {{ analysis.moodSummary.scoredDays }} scored days</p>
              <p class="tiny">
                {{ analysis.moodSummary.recordedDays }} check-ins recorded.
                <template v-if="analysis.moodSummary.mostFrequent"> Most frequent: {{ moodLabel(analysis.moodSummary.mostFrequent.mood) }} ({{ analysis.moodSummary.mostFrequent.days }} days).</template>
              </p>
            </template>
            <template v-else>
              <p class="tiny" style="margin-top: 3px; line-height: 1.45">
                Only {{ analysis.moodSummary.recordedDays }} mood check-in{{ analysis.moodSummary.recordedDays === 1 ? '' : 's' }} recorded in this period. At least {{ analysis.moodSummary.minSample }} scored days are needed before showing an average mood.
                <template v-if="analysis.moodSummary.mostFrequent"> Most frequent entry: {{ moodLabel(analysis.moodSummary.mostFrequent.mood) }} ({{ analysis.moodSummary.mostFrequent.days }} {{ analysis.moodSummary.mostFrequent.days === 1 ? 'day' : 'days' }}).</template>
              </p>
            </template>
          </div>
        </ClayCard>

        <!-- Reflection generator + latest insight -->
        <section>
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Generated reflection</h2>
            <button type="button" class="text-link" @click="openHistory"><History :size="14" /> Past insights</button>
          </div>
          <ClayCard :tone="insight && insight.evidence?.source === 'ai' ? 'lavender' : 'surface'" padding="md">
            <template v-if="insight">
              <div class="row-center" style="gap: 6px; flex-wrap: wrap">
                <AiSourceBadge :source="insight.evidence?.source || 'local'" :label="insight.evidence?.source === 'ai' ? 'AI suggestion' : 'Local reflection'" />
                <span v-if="insight.evidence && !insight.evidence.emotionThemesConsent" class="badge badge--pastel">Themes off</span>
                <span class="tiny grow">{{ formatWhen(insight.created_at) }}</span>
                <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete this reflection" :disabled="deletingId === insight.id" @click="removeInsight(insight.id)">
                  <Trash2 :size="15" />
                </button>
              </div>
              <p class="ai-insight-summary">{{ insight.summary }}</p>

              <div v-if="(insight.evidence?.observations || []).length" class="ai-insight-block">
                <p class="eyebrow">Observations</p>
                <ul class="ai-insight-points">
                  <li v-for="(point, index) in insight.evidence.observations" :key="index">{{ point }}</li>
                </ul>
              </div>

              <div v-if="(insight.evidence?.themes || []).length" class="ai-insight-block">
                <p class="eyebrow">Themes from included entries</p>
                <div class="stack-sm">
                  <div v-for="theme in insight.evidence.themes" :key="theme.label" class="ai-insight-theme">
                    <p class="strong" style="font-size: 0.8rem">
                      {{ theme.label }}
                      <span v-if="theme.evidenceCount !== null && theme.evidenceCount !== undefined" class="tiny"> · {{ theme.evidenceCount }} {{ theme.evidenceCount === 1 ? 'entry' : 'entries' }}</span>
                    </p>
                    <p v-if="theme.description" class="tiny" style="margin-top: 2px; line-height: 1.45">{{ theme.description }}</p>
                  </div>
                </div>
              </div>

              <div v-if="insightQuestions.length" class="ai-insight-block">
                <p class="eyebrow">Reflection questions</p>
                <ul class="ai-insight-points">
                  <li v-for="(question, index) in insightQuestions" :key="index">{{ question }}</li>
                </ul>
              </div>

              <p v-if="insight.evidence?.supportSuggestion" class="ai-insight-block tiny" style="line-height: 1.5">
                <strong>Support:</strong> {{ insight.evidence.supportSuggestion }}
              </p>
              <p v-if="insight.evidence?.usedFallback" class="tiny" style="margin-top: 9px; line-height: 1.45">
                Built on this device{{ insight.evidence.fallbackReason ? ` (${fallbackReason(insight.evidence.fallbackReason)})` : '' }} from included entries only.
              </p>
              <p v-else-if="insight.evidence?.provider" class="tiny" style="margin-top: 9px; line-height: 1.45">
                Written by {{ insight.evidence.provider }}{{ insight.evidence.model ? ` / ${insight.evidence.model}` : '' }} from {{ insight.evidence.entryCount }} included {{ insight.evidence.entryCount === 1 ? 'entry' : 'entries' }} (excluded entries were removed first). AI reflections are suggestions, not facts or diagnoses.
              </p>
            </template>
            <p v-else class="tiny" style="line-height: 1.5">
              No reflection generated for this period yet. Dawn AI reads only your included entries and never produces clinical diagnoses. Offline, it produces a local non-clinical summary.
            </p>

            <div class="ai-insight-actions">
              <button type="button" class="btn btn-primary btn-sm" :disabled="generating || analysis.entryCount === 0" @click="generate">
                <LoaderCircle v-if="generating" :size="15" class="spin" />
                <Sparkles v-else :size="15" />
                {{ generating ? 'Reading included entries…' : insight ? 'Generate new reflection' : 'Generate reflection' }}
              </button>
              <button v-if="insight" type="button" class="btn btn-ghost btn-sm" :disabled="generating || analysis.entryCount === 0" @click="generate">
                <RefreshCw :size="14" /> Refresh
              </button>
            </div>
            <p v-if="analysis.entryCount === 0" class="tiny" style="margin-top: 8px">There are no included entries in this period, so there is nothing to reflect on yet. Adjust exclusions or write an entry.</p>
            <p class="tiny" style="margin-top: 8px; line-height: 1.45">
              Only up to 14 included entries and 7,000 characters are ever sent when AI is enabled. Journal content is never logged, used for analytics or used for training. This is not medical advice.
            </p>
          </ClayCard>
        </section>
      </template>

      <!-- Exclusions (always available) -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">Per-entry exclusions</h2>
          <button v-if="excludedCount > 0" type="button" class="text-link" :disabled="exclusionBusy" @click="clearAllExclusions">Clear all</button>
        </div>
        <ClayCard padding="sm">
          <p class="tiny ai-exclusion-note">
            <ShieldCheck :size="14" />
            <span>Excluded entries are removed before any counting, analysis or AI context build. Changing an exclusion deletes previously generated journal insights so nothing outdated remains.</span>
          </p>
          <div v-if="loadingChoices" class="ai-mini-loading"><div class="boot-spinner"></div></div>
          <p v-else-if="!choices.length" class="tiny" style="padding: 10px 2px">No journal entries yet. Write an entry first to manage exclusions.</p>
          <div v-else class="ai-exclusion-list">
            <div v-for="entry in choices" :key="entry.id" class="ai-exclusion-row" :class="{ 'ai-exclusion-row--excluded': entry.excluded }">
              <div class="grow">
                <p class="ai-exclusion-title">{{ entry.title }}</p>
                <p class="tiny">{{ entry.entry_date }} · {{ entry.category }} · {{ entry.words }} words</p>
              </div>
              <span class="badge" :class="entry.excluded ? 'badge--peach' : 'badge--mint'">{{ entry.excluded ? 'Excluded' : 'Included' }}</span>
              <button
                type="button"
                class="btn btn-sm"
                :class="entry.excluded ? 'btn-soft' : 'btn-ghost'"
                :disabled="exclusionBusy"
                :aria-label="entry.excluded ? `Include ${entry.title} in analysis` : `Exclude ${entry.title} from analysis`"
                @click="toggleExclusion(entry)"
              >
                {{ entry.excluded ? 'Include' : 'Exclude' }}
              </button>
            </div>
          </div>
        </ClayCard>
      </section>

      <p class="tiny ai-footnote">
        Privacy model: opt-in consent → remove excluded entries → local deterministic stats → bounded AI context (only if enabled and consented) → validated non-clinical output. Delete any generated insight above at any time.
      </p>
    </div>

    <ClaySheet v-model="historyOpen" title="Past journal insights" subtitle="Saved on this device. Delete any or all at any time.">
      <div class="row-end" style="margin-bottom: 8px">
        <button v-if="history.length" type="button" class="btn btn-ghost btn-sm" :disabled="historyBusy" @click="deleteAllInsights">
          <Trash2 :size="14" /> Delete all generated insights
        </button>
      </div>
      <div v-if="!history.length" class="empty-inline">No saved journal insights yet.</div>
      <div v-else class="stack-sm">
        <div v-for="row in history" :key="row.id" class="ai-history-row">
          <div class="grow">
            <div class="row-center" style="gap: 6px; flex-wrap: wrap">
              <AiSourceBadge :source="row.evidence?.source || 'local'" :label="row.evidence?.source === 'ai' ? 'AI' : 'Local'" />
              <span class="tiny">{{ row.period_start || '' }} → {{ row.period_end || '' }}</span>
              <span class="tiny">· {{ formatWhen(row.created_at) }}</span>
            </div>
            <p class="ai-history-text">{{ row.summary }}</p>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete insight" :disabled="deletingId === row.id" @click="removeInsight(row.id)">
            <Trash2 :size="16" />
          </button>
        </div>
      </div>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  ShieldCheck, Settings2, NotebookPen, CircleAlert, Info, TriangleAlert, History, Trash2, Sparkles,
  LoaderCircle, RefreshCw
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import AiSectionNav from 'src/components/ai/AiSectionNav.vue'
import AiSourceBadge from 'src/components/ai/AiSourceBadge.vue'
import { useUiStore } from 'src/stores/ui'
import { useAiStore } from 'src/stores/ai'
import { addDays, todayISO } from 'src/utils/dates'
import { listMoodOptions } from 'src/services/MoodSettingsService'
import {
  clearJournalExclusions, deleteAllJournalInsights, deleteJournalInsight, generateJournalInsight,
  getJournalExclusions, getJournalIntelligence,
  listJournalInsights, setJournalEntryExcluded
} from 'src/services/ai/journalService'

const router = useRouter()
const ui = useUiStore()
const ai = useAiStore()

const rangeOptions = [{ value: 30, label: '30 days' }, { value: 90, label: '90 days' }]
const rangeDays = ref(30)
const today = todayISO()
const info = ref(null)
const choices = ref([])
const loading = ref(false)
const loadingChoices = ref(false)
const loaded = ref(false)
const error = ref('')
const generating = ref(false)
const deletingId = ref(null)
const exclusionBusy = ref(false)
const historyOpen = ref(false)
const history = ref([])
const historyBusy = ref(false)
const moodLabels = ref({})

const startDate = computed(() => addDays(today, -(Number(rangeDays.value) - 1)))
const endDate = computed(() => today)
const analysis = computed(() => info.value?.analysis || {
  entryCount: 0, activeDays: 0, totalWords: 0, averageWords: 0, tags: [], categories: [], themes: [],
  moodSummary: { recordedDays: 0, scoredDays: 0, hasEnoughData: false, averageScore: null, minSample: 5, mostFrequent: null, counts: {} }
})
const insight = computed(() => info.value?.latestInsight || null)
const insightQuestions = computed(() => insight.value?.evidence?.questions || [])
const excludedCount = computed(() => choices.value.filter(entry => entry.excluded).length)

function moodLabel(key) {
  return moodLabels.value[key] || String(key || 'Unknown')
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
  return { ai_disabled: 'AI is off in settings', no_provider: 'no AI gateway configured', local: 'local only' }[reason] || reason
}

async function loadMoodLabels() {
  try {
    const options = await listMoodOptions()
    moodLabels.value = Object.fromEntries((options || []).map(option => [String(option.value), option.label || String(option.value)]))
  } catch {
    moodLabels.value = {}
  }
}

async function loadInfo() {
  loading.value = true
  error.value = ''
  try {
    info.value = await getJournalIntelligence({ startDate: startDate.value, endDate: endDate.value, today })
  } catch (err) {
    error.value = String(err?.message || 'Could not load journal intelligence.')
    info.value = null
  } finally {
    loading.value = false
    loaded.value = true
  }
}

async function loadChoices() {
  loadingChoices.value = true
  try {
    choices.value = await getJournalExclusions()
  } catch {
    choices.value = []
  } finally {
    loadingChoices.value = false
  }
}

async function generate() {
  if (generating.value) return
  generating.value = true
  error.value = ''
  try {
    await generateJournalInsight({ startDate: startDate.value, endDate: endDate.value, today })
    await loadInfo()
    ai.refresh(true).catch(() => {})
    ui.notify('Journal reflection saved', 'success')
  } catch (err) {
    error.value = String(err?.message || 'Could not generate a journal reflection.')
  } finally {
    generating.value = false
  }
}

async function removeInsight(id) {
  deletingId.value = id
  try {
    await deleteJournalInsight(id)
    await loadInfo()
    if (historyOpen.value) history.value = await listJournalInsights(12)
    ui.notify('Journal insight deleted', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Could not delete the insight.', 'error')
  } finally {
    deletingId.value = null
  }
}

async function openHistory() {
  historyOpen.value = true
  try {
    history.value = await listJournalInsights(12)
  } catch {
    history.value = []
  }
}

async function deleteAllInsights() {
  historyBusy.value = true
  try {
    await deleteAllJournalInsights()
    history.value = []
    await loadInfo()
    ui.notify('All generated journal insights deleted', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Could not delete insights.', 'error')
  } finally {
    historyBusy.value = false
  }
}

async function toggleExclusion(entry) {
  if (exclusionBusy.value) return
  exclusionBusy.value = true
  try {
    await setJournalEntryExcluded(entry.id, !entry.excluded)
    await Promise.all([loadChoices(), loadInfo()])
    ui.notify(entry.excluded ? 'Entry included again — previous insights were cleared' : 'Entry excluded — previous insights were cleared', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Could not update exclusion.', 'error')
  } finally {
    exclusionBusy.value = false
  }
}

async function clearAllExclusions() {
  if (exclusionBusy.value || !excludedCount.value) return
  exclusionBusy.value = true
  try {
    await clearJournalExclusions()
    await Promise.all([loadChoices(), loadInfo()])
    ui.notify('All exclusions cleared — previous insights were cleared', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Could not clear exclusions.', 'error')
  } finally {
    exclusionBusy.value = false
  }
}

watch(rangeDays, () => {
  loadInfo()
})

onMounted(async () => {
  ai.refresh(true)
  loadMoodLabels()
  loadChoices()
  loadInfo()
})
</script>

<style scoped>
.ai-gate-title {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--tone-ink);
  margin-top: 2px;
}
.ai-gate-text {
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--tone-ink-soft);
  margin-top: 4px;
}
.ai-gate-list {
  margin: 11px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 5px;
  font-size: 0.73rem;
  line-height: 1.45;
  color: var(--tone-ink-soft);
}
.ai-gate-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.ai-loading,
.ai-mini-loading {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 28px 0;
}
.ai-mini-loading {
  padding: 14px 0;
}
.ai-consent-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 9px;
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
  font-size: 1.05rem;
  font-weight: 800;
  line-height: 1.2;
  margin: 3px 0;
  color: var(--tone-ink, var(--text));
  overflow-wrap: anywhere;
}
.ai-summary-text {
  font-size: 0.84rem;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.ai-theme-row {
  padding-bottom: 4px;
}
.ai-disclaimer {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 11px;
  font-size: 0.71rem;
  font-weight: 600;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-mood-box {
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--surface-muted);
}
.ai-insight-summary {
  font-size: 0.86rem;
  line-height: 1.55;
  margin-top: 8px;
  overflow-wrap: anywhere;
}
.ai-insight-block {
  margin-top: 11px;
}
.ai-insight-points {
  margin: 6px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
  font-size: 0.78rem;
  line-height: 1.45;
  color: var(--text-soft);
}
.ai-insight-theme {
  padding: 8px 10px;
  border-radius: 13px;
  background: var(--surface-muted);
}
.ai-insight-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.ai-exclusion-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  line-height: 1.45;
  padding: 2px 2px 8px;
}
.ai-exclusion-list {
  max-height: 330px;
  overflow-y: auto;
}
.ai-exclusion-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 2px;
  border-top: 1px solid var(--surface-muted);
}
.ai-exclusion-row--excluded {
  opacity: 0.78;
}
.ai-exclusion-title {
  font-size: 0.8rem;
  font-weight: 800;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.ai-exclusion-row .grow {
  min-width: 0;
}
.ai-exclusion-row .btn {
  flex-shrink: 0;
}
.ai-exclusion-row .badge {
  flex-shrink: 0;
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
.ai-footnote {
  line-height: 1.5;
  padding: 0 2px 8px;
}
.row-end {
  display: flex;
  justify-content: flex-end;
}
.empty-inline {
  padding: 18px 6px;
  text-align: center;
  color: var(--text-soft);
  font-size: 0.8rem;
}
</style>
