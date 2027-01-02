<template>
  <component :is="embedded ? 'div' : 'q-page'" :class="embedded ? '' : 'page page--with-fab'">
    <template v-if="!embedded">
      <PageHeader title="Mood Correlation" subtitle="Gentle patterns from your own records — never a diagnosis." />

      <JournalNav />
    </template>

    <div class="stack">
      <!-- Range filter -->
      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <div>
            <p class="eyebrow">Date range</p>
            <p class="strong" style="font-size: 0.9rem; margin-top: 2px">{{ rangeLabel }}</p>
          </div>
          <button type="button" class="btn btn-soft btn-sm" :disabled="loading" @click="load">
            <LoaderCircle v-if="loading" :size="15" class="spin" />
            <RefreshCw v-else :size="15" /> Refresh
          </button>
        </div>
        <div class="chip-row" role="group" aria-label="Filter by date range">
          <button
            v-for="preset in rangePresets"
            :key="preset.value"
            type="button"
            class="chip"
            :class="{ 'chip--active': rangePreset === preset.value }"
            :aria-pressed="rangePreset === preset.value"
            @click="applyPreset(preset.value)"
          >
            {{ preset.label }}
          </button>
        </div>
        <div v-if="rangePreset === 'custom'" class="field-row" style="margin-top: 10px">
          <label class="field">
            <span class="field-label">From</span>
            <input v-model="customStart" class="field-input" type="date" @change="load" />
          </label>
          <label class="field">
            <span class="field-label">To</span>
            <input v-model="customEnd" class="field-input" type="date" @change="load" />
          </label>
        </div>
        <div class="switch-row" style="margin-top: 10px">
          <div class="switch-copy">
            <span class="switch-title">Include financial activity</span>
            <span class="tiny">Off by default. When on, spending records are compared with your mood.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="includeFinance"
            aria-label="Include financial activity"
            @click="toggleFinance"
          ></button>
        </div>
      </ClayCard>

      <div v-if="loading && !analysis" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Looking at your recorded patterns…</p>
      </div>

      <ClayCard v-else-if="error" padding="lg">
        <EmptyState :icon="CircleAlert" title="Mood Correlation could not load" :text="error" action-label="Try again" :show-plus="false" @action="load" />
      </ClayCard>

      <template v-else-if="analysis">
        <div class="correlation-note">
          <ShieldCheck :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>
            These are observational patterns from {{ analysis.range.startDate }} to {{ analysis.range.endDate }} ({{ analysis.dayCount }} days, {{ analysis.moodDayCount }} with mood).
            Correlation does not prove cause. Missing records are left out, not counted as zero. Small samples are marked “not enough data”.
          </span>
        </div>

        <!-- Insights -->
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">What your records show</h2>
          <div v-if="analysis.moodDayCount" class="insight-list">
            <div class="insight-row">
              <span class="insight-icon" style="background: var(--butter)"><Smile :size="17" /></span>
              <p class="insight-text">{{ analysis.insights.averageMood }}</p>
            </div>
            <div class="insight-row">
              <span class="insight-icon" style="background: var(--mint)"><CalendarHeart :size="17" /></span>
              <p class="insight-text">{{ analysis.insights.mostPositiveWeekday }}</p>
            </div>
            <div class="insight-row">
              <span class="insight-icon" style="background: var(--lavender)"><Heart :size="17" /></span>
              <p class="insight-text">{{ analysis.insights.mostFrequentMood }}</p>
            </div>
            <div class="insight-row">
              <span class="insight-icon" style="background: var(--sky)"><Sparkles :size="17" /></span>
              <p class="insight-text">{{ analysis.insights.positiveAssociations }}</p>
            </div>
            <div class="insight-row">
              <span class="insight-icon" style="background: var(--rose)"><TrendingUp :size="17" /></span>
              <p class="insight-text">{{ analysis.insights.trend }}</p>
            </div>
          </div>
          <EmptyState
            v-else
            :icon="ChartNoAxesCombined"
            title="Not enough mood data yet"
            text="Record a mood on a few days and choose a date range. Insights will appear from your real records."
            :show-plus="false"
          />
        </ClayCard>

        <!-- Trend / intensity -->
        <div class="year-stats-grid">
          <StatTile label="Average mood score" :value="analysis.averageMood !== null ? analysis.averageMood : '—'" :icon="Gauge" icon-bg="var(--butter)" />
          <StatTile label="Mood days" :value="`${analysis.moodDayCount} / ${analysis.dayCount}`" :icon="CalendarCheck" icon-bg="var(--mint)" />
          <StatTile label="Most frequent mood" :value="analysis.mostFrequentMood ? `${analysis.mostFrequentMood.meta?.emoji || ''} ${analysis.mostFrequentMood.meta?.label || analysis.mostFrequentMood.mood}` : '—'" :icon="Heart" icon-bg="var(--lavender)" />
          <StatTile label="Average intensity" :value="analysis.averageIntensity !== null ? `${analysis.averageIntensity} / 5` : '—'" :icon="Activity" icon-bg="var(--sky)" />
        </div>

        <!-- Mood frequency + weekday + month -->
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Mood frequency</h2>
          <div v-if="analysis.moodFrequency.length" class="dist-list">
            <div v-for="item in analysis.moodFrequency" :key="item.mood" class="dist-row">
              <span class="dist-emoji" :style="{ background: item.meta?.color || '#E3DEE2' }">{{ item.meta?.emoji || '🙂' }}</span>
              <div class="grow">
                <div class="row-between">
                  <span class="dist-label">{{ item.meta?.label || item.mood }}</span>
                  <span class="tiny">{{ item.count }} · {{ item.percent }}%</span>
                </div>
                <div class="dist-bar"><i :style="{ width: `${Math.max(3, item.percent)}%`, background: item.meta?.color || '#DCD2FF' }"></i></div>
              </div>
            </div>
          </div>
          <p v-else class="tiny">No moods recorded in this range.</p>
        </ClayCard>

        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Mood by weekday</h2>
          <div class="weekday-list">
            <div v-for="item in analysis.weekdayStats" :key="item.weekday" class="weekday-row">
              <span class="weekday-name">{{ item.short }}</span>
              <div class="grow">
                <div class="dist-bar" style="margin-top: 0">
                  <i v-if="item.averageMood !== null" :style="{ width: `${moodPercent(item.averageMood)}%`, background: item.averageMood >= 0 ? '#B7E4C7' : '#F5C9D9' }"></i>
                </div>
              </div>
              <span class="weekday-value">{{ item.averageMood !== null ? item.averageMood : '—' }} <small>· {{ item.count }}d</small></span>
            </div>
          </div>
          <p class="tiny" style="margin-top: 8px">A weekday needs at least {{ MIN_WEEKDAY_SAMPLE }} mood days before it can be called your most positive weekday.</p>
        </ClayCard>

        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Mood by month</h2>
          <div v-if="analysis.monthStats.length" class="month-list">
            <div v-for="item in analysis.monthStats" :key="item.month" class="month-row">
              <span class="month-name">{{ item.label }}</span>
              <span class="dist-bar grow" style="margin-top: 0"><i v-if="item.averageMood !== null" :style="{ width: `${moodPercent(item.averageMood)}%`, background: item.averageMood >= 0 ? '#B7E4C7' : '#F5C9D9' }"></i></span>
              <span class="weekday-value">{{ item.averageMood !== null ? item.averageMood : '—' }} <small>· {{ item.count }}d</small></span>
            </div>
          </div>
          <p v-else class="tiny">No monthly mood summaries yet.</p>
        </ClayCard>

        <!-- Correlations -->
        <div class="section-head">
          <h2 class="section-title">Mood &amp; activity patterns</h2>
          <span class="tiny">{{ readyCorrelationCount }} ready · {{ insufficientCorrelationCount }} not enough data</span>
        </div>

        <div class="stack-sm">
          <ClayCard v-for="item in analysis.correlations" :key="item.id" padding="md" class="corr-card">
            <div class="row-start" style="gap: 9px">
              <span class="insight-icon" :style="{ background: item.status === 'ready' ? 'var(--mint)' : 'var(--surface-muted)' }">
                <component :is="statusIcon(item)" :size="17" />
              </span>
              <div class="grow">
                <p class="list-title">{{ item.variable }}</p>
                <p class="list-sub">{{ item.description }}</p>
              </div>
            </div>

            <template v-if="item.status === 'ready'">
              <div class="corr-result">
                <span class="corr-value" :class="item.direction">{{ item.correlation > 0 ? '+' : '' }}{{ item.correlation }}</span>
                <span class="badge" :class="corrBadgeClass(item)" style="margin-left: 7px">{{ item.strengthLabel }}</span>
                <span class="badge badge--pastel" style="margin-left: 4px">{{ item.method }}</span>
              </div>
              <p class="corr-explain">{{ item.explanation }}</p>
              <p class="tiny corr-meta">Compared with: recorded daily mood score · {{ item.n }} paired days · {{ item.range.startDate }} to {{ item.range.endDate }}</p>
            </template>
            <template v-else>
              <div class="corr-result">
                <span class="badge badge--pastel">{{ item.strengthLabel }}</span>
                <span class="tiny" style="margin-left: 6px">{{ item.n }} / {{ item.required }} paired days</span>
              </div>
              <p class="corr-explain">{{ item.explanation }}</p>
              <p class="tiny corr-meta">{{ item.method }} · {{ item.range.startDate }} to {{ item.range.endDate }}</p>
            </template>
          </ClayCard>
        </div>

        <!-- Grouped comparisons -->
        <div class="section-head">
          <h2 class="section-title">Grouped comparisons</h2>
          <span class="tiny">Needs {{ MIN_GROUP_SAMPLE }}+ mood days per group</span>
        </div>
        <div class="stack-sm">
          <ClayCard v-for="group in analysis.groups" :key="group.id" padding="md" class="corr-card">
            <div class="row-start" style="gap: 9px">
              <span class="insight-icon" :style="{ background: group.status === 'ready' ? 'var(--sky)' : 'var(--surface-muted)' }">
                <component :is="statusIcon(group)" :size="17" />
              </span>
              <div class="grow">
                <p class="list-title">{{ group.variable }}</p>
                <p class="list-sub">{{ group.description }}</p>
              </div>
            </div>
            <div class="group-compare">
              <div class="group-box">
                <p class="group-label">{{ group.groupA.label }}</p>
                <p class="group-value">{{ group.groupA.averageMood !== null ? group.groupA.averageMood : '—' }}</p>
                <p class="tiny">{{ group.groupA.count }} mood {{ group.groupA.count === 1 ? 'day' : 'days' }}</p>
              </div>
              <div class="group-vs">vs</div>
              <div class="group-box">
                <p class="group-label">{{ group.groupB.label }}</p>
                <p class="group-value">{{ group.groupB.averageMood !== null ? group.groupB.averageMood : '—' }}</p>
                <p class="tiny">{{ group.groupB.count }} mood {{ group.groupB.count === 1 ? 'day' : 'days' }}</p>
              </div>
            </div>
            <p class="corr-explain">{{ group.explanation }}</p>
            <p class="tiny corr-meta">
              {{ group.method }}<template v-if="group.status === 'ready'"> · difference {{ group.difference > 0 ? '+' : '' }}{{ group.difference }}</template>
              · {{ group.range.startDate }} to {{ group.range.endDate }}
            </p>
          </ClayCard>
        </div>

        <!-- Trend & intensity detail -->
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Trends over time</h2>
          <p class="corr-explain" style="margin-top: 0">{{ analysis.trend.explanation }}</p>
          <p class="tiny corr-meta">
            Mood trend · {{ analysis.trend.method }}<template v-if="analysis.trend.correlation !== null"> · {{ analysis.trend.correlation > 0 ? '+' : '' }}{{ analysis.trend.correlation }} ({{ analysis.trend.strengthLabel }})</template>
            · {{ analysis.trend.n }} mood days
          </p>
          <div class="divider" style="margin: 10px 0"></div>
          <p class="corr-explain" style="margin-top: 0">{{ analysis.intensityTrend.description }}</p>
          <p class="tiny corr-meta">
            Mood intensity<template v-if="analysis.intensityTrend.averageIntensity !== null"> · average {{ analysis.intensityTrend.averageIntensity }} / 5</template>
            <template v-if="analysis.intensityTrend.correlation !== null && analysis.intensityTrend.correlation !== undefined"> · {{ analysis.intensityTrend.correlation > 0 ? '+' : '' }}{{ analysis.intensityTrend.correlation }}</template>
            · {{ analysis.intensityTrend.n }} days with intensity
          </p>
        </ClayCard>

        <!-- Sources -->
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 9px">Data sources</h2>
          <div class="source-list">
            <span v-for="source in analysis.sources" :key="source.id" class="source-item" :class="`source-item--${source.status}`">
              <component :is="sourceIcon(source.status)" :size="14" />
              <span>{{ source.label }}</span>
            </span>
          </div>
          <div class="stack-sm" style="margin-top: 8px">
            <p v-for="source in analysis.sources.filter(item => item.note)" :key="`note-${source.id}`" class="tiny">
              {{ source.label }}: {{ source.note }}
            </p>
          </div>
          <p class="tiny" style="margin-top: 8px">
            Available means records exist in the selected range. Empty means the module has no records there yet. Off means you have not enabled it.
            Values are compared with your daily mood score from Mood colors (default -1.5 to 2). No claim of statistical significance is made.
          </p>
        </ClayCard>
      </template>
    </div>
  </component>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import {
  ShieldCheck, Smile, CalendarHeart, Heart, Sparkles, TrendingUp, ChartNoAxesCombined, Gauge, CalendarCheck,
  Activity, RefreshCw, LoaderCircle, CircleAlert, CheckCircle2, CircleDashed, MinusCircle, CircleSlash
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import ClayCard from 'src/components/ClayCard.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { getCorrelationAnalysis, MIN_GROUP_SAMPLE, MIN_WEEKDAY_SAMPLE } from 'src/services/MoodAnalyticsService'
import { addDays, todayISO } from 'src/utils/dates'

defineProps({
  embedded: { type: Boolean, default: false }
})

const ui = useUiStore()
const today = todayISO()

const rangePresets = [
  { value: 7, label: '7 days', days: 7 },
  { value: 30, label: '30 days', days: 30 },
  { value: 90, label: '90 days', days: 90 },
  { value: 180, label: '6 months', days: 180 },
  { value: 365, label: '1 year', days: 365 },
  { value: 'custom', label: 'Custom', days: 30 }
]

const rangePreset = ref(30)
const customStart = ref(addDays(today, -29))
const customEnd = ref(today)
const includeFinance = ref(false)
const loading = ref(false)
const error = ref('')
const analysis = ref(null)

const activeStart = computed(() => {
  if (rangePreset.value === 'custom') return customStart.value
  const preset = rangePresets.find(item => item.value === rangePreset.value)
  const days = preset?.days || 30
  return addDays(customEnd.value, -(days - 1))
})

const rangeLabel = computed(() => {
  const end = rangePreset.value === 'custom' ? customEnd.value : customEnd.value
  return `${activeStart.value} → ${end}`
})

const readyCorrelationCount = computed(() => analysis.value?.correlations.filter(item => item.status === 'ready').length || 0)
const insufficientCorrelationCount = computed(() => analysis.value?.correlations.filter(item => item.status !== 'ready').length || 0)

function applyPreset(value) {
  rangePreset.value = value
  if (value === 'custom') {
    customStart.value = activeStart.value < today ? activeStart.value : addDays(today, -29)
    customEnd.value = today
    return
  }
  customEnd.value = today
  load()
}

function toggleFinance() {
  includeFinance.value = !includeFinance.value
  load()
}

function moodPercent(score) {
  const clamped = Math.max(-3, Math.min(3, Number(score) || 0))
  return ((clamped + 3) / 6) * 100
}

function statusIcon(item) {
  if (item.status === 'ready') return CheckCircle2
  return CircleDashed
}

function corrBadgeClass(item) {
  if (item.strength === 'strong') return item.direction === 'positive' ? 'badge--mint' : 'badge--rose'
  if (item.strength === 'moderate') return item.direction === 'positive' ? 'badge--mint' : 'badge--rose'
  if (item.strength === 'weak') return 'badge--pastel'
  return 'badge--pastel'
}

function sourceIcon(status) {
  if (status === 'available') return CheckCircle2
  if (status === 'empty') return MinusCircle
  if (status === 'off') return CircleSlash
  return CircleDashed
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const start = rangePreset.value === 'custom' ? customStart.value : activeStart.value
    const end = customEnd.value || today
    analysis.value = await getCorrelationAnalysis({
      startDate: start,
      endDate: end,
      includeFinance: includeFinance.value,
      today
    })
  } catch (err) {
    error.value = err?.message || 'Your mood patterns could not be loaded.'
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(() => ui.tick, () => {
  if (!loading.value) load()
})
</script>

<style scoped>
.correlation-note {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 16px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.5;
}

.insight-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.insight-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.insight-icon {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--tone-ink);
  flex-shrink: 0;
}

.insight-text {
  font-size: 0.82rem;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text);
  padding-top: 4px;
}

.year-stats-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.dist-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.dist-row {
  display: flex;
  align-items: center;
  gap: 9px;
}

.dist-emoji {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.1rem;
  flex-shrink: 0;
}

.dist-label {
  font-size: 0.8rem;
  font-weight: 800;
  color: var(--text);
}

.dist-bar {
  height: 8px;
  border-radius: 5px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  margin-top: 4px;
  overflow: hidden;
  display: block;
}

.dist-bar i {
  display: block;
  height: 100%;
  border-radius: 5px;
}

.weekday-list,
.month-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.weekday-row,
.month-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.month-row .dist-bar {
  height: 7px;
}

.weekday-name {
  width: 36px;
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--text-soft);
  flex-shrink: 0;
}

.month-name {
  width: 72px;
  font-size: 0.72rem;
  font-weight: 800;
  color: var(--text-soft);
  flex-shrink: 0;
}

.weekday-value {
  width: 66px;
  text-align: right;
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--text);
  flex-shrink: 0;
}

.weekday-value small {
  font-weight: 600;
  color: var(--text-faint);
}

.corr-card {
  border-radius: 20px;
}

.corr-result {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 10px;
}

.corr-value {
  font-size: 1.25rem;
  font-weight: 800;
  line-height: 1;
}

.corr-value.positive {
  color: #3E8E63;
}

.corr-value.negative {
  color: #B45E73;
}

.corr-explain {
  font-size: 0.8rem;
  font-weight: 600;
  line-height: 1.5;
  color: var(--text);
  margin-top: 8px;
}

.corr-meta {
  margin-top: 5px;
  line-height: 1.45;
}

.group-compare {
  display: flex;
  align-items: stretch;
  gap: 7px;
  margin-top: 10px;
}

.group-box {
  flex: 1;
  padding: 9px 8px;
  border-radius: 14px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  text-align: center;
  min-width: 0;
}

.group-label {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--text-soft);
  line-height: 1.3;
}

.group-value {
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--text);
  margin: 2px 0;
}

.group-vs {
  align-self: center;
  font-size: 0.66rem;
  font-weight: 800;
  color: var(--text-faint);
}

.source-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.source-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 11px;
  font-size: 0.68rem;
  font-weight: 800;
  box-shadow: var(--clay-inset);
  background: var(--surface-muted);
  color: var(--text-soft);
}

.source-item--available {
  background: var(--mint);
  color: var(--tone-ink);
}

.source-item--off {
  opacity: 0.7;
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
