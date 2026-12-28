<template>
  <q-page class="page">
    <PageHeader title="Wellness" subtitle="Water, rest and a little calm." />

    <div class="stack">
      <!-- Date navigation -->
      <div class="date-nav">
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous day" @click="shiftDay(-1)">
          <ChevronLeft :size="18" />
        </button>
        <button type="button" class="grow date-nav__label" :aria-label="`Jump to today, currently ${formatLongDate(selectedDate)}`" @click="goToday">
          <span class="strong">{{ isToday ? 'Today' : formatLongDate(selectedDate) }}</span>
          <span class="tiny">{{ isToday ? formatLongDate(selectedDate) : 'Tap to return to today' }}</span>
        </button>
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Next day" @click="shiftDay(1)">
          <ChevronRight :size="18" />
        </button>
      </div>

      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Wellness view" />

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Checking in with your day…</p>
      </div>

      <template v-else>
        <!-- Today -->
        <template v-if="tab === 'today'">
          <ClayCard tone="rose" padding="lg" class="wellness-hero">
            <span class="hero-blob" aria-hidden="true"></span>
            <div class="hero-top">
              <ProgressRing :value="score" :size="88" :stroke="9" color="#A97862" aria-label="Daily wellness score">
                <span class="hero-ring-text">{{ score }}<small>%</small></span>
              </ProgressRing>
              <div class="grow">
                <p class="eyebrow">Today's balance</p>
                <h2 class="hero-heading">{{ scoreMessage }}</h2>
                <p class="hero-sub">{{ completedHabits }} of 4 daily wellness goals met</p>
              </div>
            </div>
            <div class="hero-stats">
              <div class="hero-stat">
                <strong>{{ day.cups }}</strong>
                <span>cups of water</span>
              </div>
              <div class="hero-stat">
                <strong>{{ sleepHoursLabel }}</strong>
                <span>sleep</span>
              </div>
              <div class="hero-stat">
                <strong>{{ day.log?.meditation_minutes || 0 }}</strong>
                <span>min mindful</span>
              </div>
            </div>
          </ClayCard>

          <!-- Water -->
          <ClayCard padding="md" class="water-card">
            <div class="wellness-head">
              <span class="wellness-icon" style="background: var(--sky); color: var(--tone-ink)">
                <Droplets :size="21" />
              </span>
              <div class="grow">
                <p class="wellness-title">Water</p>
                <p class="wellness-sub">{{ number(day.waterMl) }} ml · goal {{ day.waterGoal }} cups</p>
              </div>
              <ProgressRing :value="waterPercent" :size="56" :stroke="6" color="#8FC7EC" :aria-label="`Water goal ${waterPercent}% complete`">
                <span class="mini-ring-text">{{ day.cups }}/{{ day.waterGoal }}</span>
              </ProgressRing>
            </div>

            <div class="cup-row" aria-hidden="true">
              <span
                v-for="index in Math.max(day.waterGoal, day.cups)"
                :key="index"
                class="cup"
                :class="{ 'cup--filled': index <= day.cups }"
              >
                <GlassWater :size="17" />
              </span>
            </div>

            <div class="water-actions">
              <button type="button" class="btn btn-soft btn-sm" :disabled="!day.cups" @click="removeWater">
                <Minus :size="15" /> Remove
              </button>
              <button type="button" class="btn btn-primary btn-sm grow" @click="addWater">
                <Plus :size="15" /> Add a cup ({{ WATER_CUP_ML }} ml)
              </button>
            </div>
          </ClayCard>

          <!-- Sleep -->
          <ClayCard padding="md">
            <div class="wellness-head">
              <span class="wellness-icon" style="background: var(--lavender); color: var(--tone-ink)">
                <Bed :size="21" />
              </span>
              <div class="grow">
                <p class="wellness-title">Sleep</p>
                <p class="wellness-sub">
                  {{ day.sleep ? `${day.sleep.bedtime} → ${day.sleep.wake_time}` : 'No sleep logged yet' }}
                </p>
              </div>
              <button type="button" class="btn btn-soft btn-sm" @click="openSleepSheet">
                {{ day.sleep ? 'Edit' : 'Log' }}
              </button>
            </div>

            <div v-if="day.sleep" class="sleep-summary">
              <div>
                <p class="sleep-number">{{ formatDuration(day.sleep.duration_minutes) }}</p>
                <p class="tiny">of a {{ day.sleepGoal }}h goal</p>
              </div>
              <div class="quality-stars" :aria-label="`Sleep quality ${day.sleep.quality} of 5`">
                <Star
                  v-for="index in 5"
                  :key="index"
                  :size="17"
                  :fill="index <= Number(day.sleep.quality) ? 'currentColor' : 'none'"
                />
              </div>
            </div>
            <p v-else class="tiny" style="margin-top: 10px">
              A regular bedtime and wake time helps your body find its rhythm.
            </p>
          </ClayCard>

          <!-- Meditation + breathing -->
          <div class="wellness-grid">
            <ClayCard padding="md">
              <span class="wellness-icon" style="background: var(--butter); color: var(--tone-ink)">
                <Brain :size="20" />
              </span>
              <p class="wellness-title" style="margin-top: 9px">Meditation</p>
              <p class="wellness-sub">{{ day.log?.meditation_minutes || 0 }} of {{ day.meditationGoal }} min</p>
              <ProgressBar :value="meditationPercent" :height="7" color="#E9CE7A" aria-label="Meditation goal progress" style="margin-top: 8px" />
              <div class="mini-actions">
                <button type="button" class="chip" @click="addMeditation(5)">+5</button>
                <button type="button" class="chip" @click="addMeditation(10)">+10</button>
                <button type="button" class="chip" @click="openMeditationSheet">Custom</button>
              </div>
            </ClayCard>

            <ClayCard padding="md">
              <span class="wellness-icon" style="background: var(--mint); color: var(--tone-ink)">
                <Wind :size="20" />
              </span>
              <p class="wellness-title" style="margin-top: 9px">Breathing</p>
              <p class="wellness-sub">{{ day.log?.breathing_sessions || 0 }} of {{ day.breathingGoal }} sessions</p>
              <ProgressBar :value="breathingPercent" :height="7" color="#9BD3B4" aria-label="Breathing goal progress" style="margin-top: 8px" />
              <div class="mini-actions">
                <button type="button" class="btn btn-soft btn-sm" style="flex: 1" @click="logBreathing">
                  <Wind :size="14" /> Log session
                </button>
              </div>
            </ClayCard>
          </div>
        </template>

        <!-- Trends -->
        <template v-else-if="tab === 'trends'">
          <ClayCard padding="md">
            <div class="section-head" style="margin: 0 0 6px">
              <h2 class="section-title">Water · last 14 days</h2>
              <span class="tiny">{{ trend?.totals.waterMetDays || 0 }} goal days</span>
            </div>
            <ClayChart
              v-if="waterChartData"
              type="bar"
              :data="waterChartData"
              :height="190"
              aria-label="Water cups over the last fourteen days"
            />
          </ClayCard>

          <div class="stat-grid">
            <StatTile label="Avg sleep" :value="avgSleepLabel" :icon="Bed" icon-bg="var(--lavender)" />
            <StatTile label="Water goal days" :value="trend?.totals.waterMetDays || 0" :icon="Droplets" icon-bg="var(--sky)" :hint="`of ${trend?.days.length || 14} days`" />
            <StatTile label="Mindful minutes" :value="trend?.totals.meditationMinutes || 0" :icon="Brain" icon-bg="var(--butter)" />
            <StatTile label="Breathing sessions" :value="trend?.totals.breathingSessions || 0" :icon="Wind" icon-bg="var(--mint)" />
          </div>

          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 10px">Recent days</h2>
            <div class="trend-list">
              <div v-for="row in recentDays" :key="row.date" class="trend-row">
                <span class="trend-date">
                  <strong>{{ shortWeekday(row.date) }}</strong>
                  <small>{{ formatShortDate(row.date) }}</small>
                </span>
                <span class="trend-metric" :class="{ 'is-met': row.waterMet }">
                  <Droplets :size="13" /> {{ row.cups }}/{{ row.waterGoal }}
                </span>
                <span class="trend-metric" :class="{ 'is-met': row.sleepMet }">
                  <Bed :size="13" /> {{ row.sleepMinutes ? formatDuration(row.sleepMinutes) : '—' }}
                </span>
                <span class="trend-metric" :class="{ 'is-met': row.meditationMinutes >= day.meditationGoal }">
                  <Brain :size="13" /> {{ row.meditationMinutes }}m
                </span>
              </div>
            </div>
          </ClayCard>
        </template>

        <!-- Goals -->
        <template v-else>
          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 4px">Daily wellness goals</h2>
            <p class="tiny" style="margin-bottom: 12px">These targets apply to every new day.</p>

            <form id="wellness-goals-form" novalidate @submit.prevent="saveGoals">
              <div class="field-row">
                <label class="field">
                  <span class="field-label">Water (cups)</span>
                  <input v-model.number="goalsForm.water_goal" class="field-input" type="number" min="1" max="30" inputmode="numeric" />
                </label>
                <label class="field">
                  <span class="field-label">Sleep (hours)</span>
                  <input v-model.number="goalsForm.sleep_goal" class="field-input" type="number" min="3" max="16" step="0.5" inputmode="decimal" />
                </label>
              </div>
              <div class="field-row">
                <label class="field">
                  <span class="field-label">Meditation (min)</span>
                  <input v-model.number="goalsForm.meditation_goal" class="field-input" type="number" min="1" max="240" inputmode="numeric" />
                </label>
                <label class="field">
                  <span class="field-label">Breathing sessions</span>
                  <input v-model.number="goalsForm.breathing_goal" class="field-input" type="number" min="1" max="20" inputmode="numeric" />
                </label>
              </div>
            </form>

            <p class="form-note">
              <Target :size="16" style="flex-shrink: 0; margin-top: 1px" />
              <span>Gentle targets are easier to keep. You can adjust them whenever your season changes.</span>
            </p>

            <button type="submit" class="btn btn-primary btn-block" form="wellness-goals-form" :disabled="saving">
              <LoaderCircle v-if="saving" :size="17" class="spin" />
              Save daily goals
            </button>
          </ClayCard>
        </template>
      </template>
    </div>

    <!-- Sleep sheet -->
    <ClaySheet v-model="sleepOpen" title="Log sleep" :subtitle="formatLongDate(selectedDate)">
      <form id="sleep-form" novalidate @submit.prevent="saveSleep">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Bedtime</span>
            <input v-model="sleepForm.bedtime" class="field-input" type="time" />
          </label>
          <label class="field">
            <span class="field-label">Wake time</span>
            <input v-model="sleepForm.wake_time" class="field-input" type="time" />
          </label>
        </div>

        <div class="field">
          <span class="field-label">Sleep quality</span>
          <div class="quality-picker" role="group" aria-label="Sleep quality">
            <button
              v-for="index in 5"
              :key="index"
              type="button"
              class="quality-btn"
              :class="{ 'is-active': index <= sleepForm.quality }"
              :aria-label="`${index} out of 5`"
              :aria-pressed="index <= sleepForm.quality"
              @click="sleepForm.quality = index"
            >
              <Star :size="24" :fill="index <= sleepForm.quality ? 'currentColor' : 'none'" />
            </button>
          </div>
        </div>

        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="sleepForm.note" class="field-input" type="text" maxlength="140" placeholder="How did you rest?" />
        </label>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="sleepOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="sleep-form" :disabled="saving">Save sleep</button>
      </template>
    </ClaySheet>

    <!-- Meditation sheet -->
    <ClaySheet v-model="meditationOpen" title="Log meditation" subtitle="Even a few quiet minutes count.">
      <form id="meditation-form" novalidate @submit.prevent="saveMeditation">
        <label class="field">
          <span class="field-label">Minutes</span>
          <input v-model.number="meditationForm.minutes" class="field-input" type="number" min="1" max="240" inputmode="numeric" />
        </label>
        <div class="wrap" style="gap: 8px">
          <button v-for="value in [5, 10, 15, 20, 30]" :key="value" type="button" class="chip" @click="meditationForm.minutes = value">
            {{ value }} min
          </button>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="meditationOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="meditation-form" :disabled="saving">Save session</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import {
  ChevronLeft, ChevronRight, Droplets, Bed, Brain, Wind, Plus, Minus, GlassWater, Star,
  Target, LoaderCircle
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import StatTile from 'src/components/StatTile.vue'
import ClayChart from 'src/components/ClayChart.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import { WATER_CUP_ML } from 'src/utils/constants'
import { addDays, todayISO } from 'src/utils/dates'
import {
  getWellnessDay, addWaterCup, removeLastWaterCup, saveSleepLog, logMeditation,
  logBreathingSession, getWellnessTrend, getWellnessGoals, saveWellnessGoals
} from 'src/services/WellnessService'

const ui = useUiStore()
const { number, formatShortDate, formatShortWeekday, formatLongDate, formatDuration } = useFormat()

const tabOptions = [
  { value: 'today', label: 'Today' },
  { value: 'trends', label: 'Trends' },
  { value: 'goals', label: 'Goals' }
]

const tab = ref('today')
const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const selectedDate = ref(todayISO())
const day = ref({
  cups: 0,
  waterMl: 0,
  waterGoal: 8,
  sleepGoal: 8,
  meditationGoal: 10,
  breathingGoal: 1,
  log: null,
  sleep: null
})
const trend = ref(null)
const wellnessGoals = ref({ water_goal: 8, sleep_goal: 8, meditation_goal: 10, breathing_goal: 1 })

const sleepOpen = ref(false)
const sleepForm = reactive({ bedtime: '22:30', wake_time: '06:30', quality: 3, note: '' })

const meditationOpen = ref(false)
const meditationForm = reactive({ minutes: 10 })

const goalsForm = reactive({ water_goal: 8, sleep_goal: 8, meditation_goal: 10, breathing_goal: 1 })

const isToday = computed(() => selectedDate.value === todayISO())

const waterPercent = computed(() => {
  const goal = Number(day.value.waterGoal) || 8
  return Math.min(100, Math.round((Number(day.value.cups) || 0) / goal * 100))
})

const meditationPercent = computed(() => {
  const goal = Number(day.value.meditationGoal) || 10
  return Math.min(100, Math.round((Number(day.value.log?.meditation_minutes) || 0) / goal * 100))
})

const breathingPercent = computed(() => {
  const goal = Number(day.value.breathingGoal) || 1
  return Math.min(100, Math.round((Number(day.value.log?.breathing_sessions) || 0) / goal * 100))
})

const sleepPercent = computed(() => {
  if (!day.value.sleep) return 0
  const goalMinutes = (Number(day.value.sleepGoal) || 8) * 60
  return Math.min(100, Math.round((Number(day.value.sleep.duration_minutes) || 0) / goalMinutes * 100))
})

const score = computed(() => {
  return Math.round((waterPercent.value + sleepPercent.value + meditationPercent.value + breathingPercent.value) / 4)
})

const completedHabits = computed(() => {
  return [waterPercent.value, sleepPercent.value, meditationPercent.value, breathingPercent.value]
    .filter(value => value >= 100).length
})

const scoreMessage = computed(() => {
  if (score.value >= 100) return 'Beautifully balanced'
  if (score.value >= 60) return 'A caring day'
  if (score.value > 0) return 'Small kindnesses add up'
  return 'Start with one glass of water'
})

const sleepHoursLabel = computed(() => {
  if (!day.value.sleep) return '—'
  return formatDuration(day.value.sleep.duration_minutes)
})

const avgSleepLabel = computed(() => {
  const minutes = Number(trend.value?.totals.avgSleepMinutes) || 0
  return minutes ? formatDuration(minutes) : '—'
})

const waterChartData = computed(() => {
  if (!trend.value?.days?.length) return null
  return {
    labels: trend.value.days.map(row => shortWeekday(row.date)),
    datasets: [
      {
        label: 'Cups',
        data: trend.value.days.map(row => row.cups),
        backgroundColor: '#C9E1FA',
        borderRadius: 8,
        maxBarThickness: 18
      }
    ]
  }
})

const recentDays = computed(() => [...(trend.value?.days || [])].reverse().slice(0, 7))

function shortWeekday(iso) {
  return formatShortWeekday(iso)
}

function shiftDay(amount) {
  selectedDate.value = addDays(selectedDate.value, amount)
}

function goToday() {
  selectedDate.value = todayISO()
}

function openSleepSheet() {
  const sleep = day.value.sleep
  Object.assign(sleepForm, {
    bedtime: sleep?.bedtime || '22:30',
    wake_time: sleep?.wake_time || '06:30',
    quality: Number(sleep?.quality) || 3,
    note: sleep?.note || ''
  })
  sleepOpen.value = true
}

async function addWater() {
  try {
    await addWaterCup(selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not add water.', 'error')
  }
}

async function removeWater() {
  try {
    await removeLastWaterCup(selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not remove water.', 'error')
  }
}

async function saveSleep() {
  if (saving.value) return
  saving.value = true
  try {
    await saveSleepLog(selectedDate.value, sleepForm)
    sleepOpen.value = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not save sleep.', 'error')
  } finally {
    saving.value = false
  }
}

async function addMeditation(minutes) {
  try {
    await logMeditation(minutes, selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not log meditation.', 'error')
  }
}

function openMeditationSheet() {
  meditationForm.minutes = 10
  meditationOpen.value = true
}

async function saveMeditation() {
  if (saving.value) return
  saving.value = true
  try {
    await logMeditation(meditationForm.minutes, selectedDate.value)
    meditationOpen.value = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not log meditation.', 'error')
  } finally {
    saving.value = false
  }
}

async function logBreathing() {
  try {
    await logBreathingSession(selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not log breathing.', 'error')
  }
}

async function saveGoals() {
  if (saving.value) return
  saving.value = true
  try {
    wellnessGoals.value = await saveWellnessGoals(goalsForm)
    Object.assign(goalsForm, wellnessGoals.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not save wellness goals.', 'error')
  } finally {
    saving.value = false
  }
}

async function load() {
  loading.value = true
  try {
    const [dayData, trendData, goals] = await Promise.all([
      getWellnessDay(selectedDate.value),
      getWellnessTrend(14, selectedDate.value),
      getWellnessGoals()
    ])
    day.value = dayData
    trend.value = trendData
    wellnessGoals.value = goals
    Object.assign(goalsForm, goals)
    loaded.value = true
  } catch (err) {
    ui.notify(err?.message || 'Could not load wellness data.', 'error')
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(selectedDate, load)
watch(() => ui.tick, load)
</script>

<style scoped>
.date-nav {
  display: flex;
  align-items: center;
  gap: 10px;
}

.date-nav__label {
  border: 0;
  background: transparent;
  color: var(--text);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  cursor: pointer;
  font: inherit;
}

.wellness-hero {
  position: relative;
  overflow: hidden;
}

.hero-blob {
  position: absolute;
  width: 180px;
  height: 180px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.34);
  top: -70px;
  right: -50px;
  pointer-events: none;
}

.hero-top {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
}

.hero-ring-text {
  font-size: 1.2rem;
  font-weight: 800;
  color: var(--tone-ink);
  line-height: 1;
}

.hero-ring-text small {
  font-size: 0.68em;
  font-weight: 700;
}

.hero-heading {
  font-size: 1.12rem;
  font-weight: 800;
  line-height: 1.25;
  margin-top: 2px;
}

.hero-sub {
  font-size: 0.8rem;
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

.wellness-head {
  display: flex;
  align-items: center;
  gap: 11px;
}

.wellness-icon {
  width: 40px;
  height: 40px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 3px 4px 10px rgba(169, 120, 98, 0.18), -2px -2px 7px rgba(255, 255, 255, 0.6);
}

.wellness-title {
  font-size: 0.95rem;
  font-weight: 800;
  color: var(--text);
}

.wellness-sub {
  font-size: 0.76rem;
  font-weight: 650;
  color: var(--text-soft);
  margin-top: 1px;
}

.mini-ring-text {
  font-size: 0.62rem;
  font-weight: 800;
}

.cup-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 14px 0 12px;
}

.cup {
  width: 26px;
  height: 30px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--surface-muted);
  color: var(--text-faint);
  box-shadow: var(--clay-inset);
}

.cup--filled {
  background: var(--sky);
  color: var(--tone-ink);
  box-shadow: 2px 3px 7px rgba(169, 120, 98, 0.16);
}

.water-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sleep-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid var(--border-soft);
}

.sleep-number {
  font-size: 1.32rem;
  font-weight: 800;
  line-height: 1.15;
}

.quality-stars {
  display: flex;
  gap: 3px;
  color: #E9CE7A;
}

.wellness-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.mini-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 11px;
  flex-wrap: wrap;
}

.mini-actions .chip {
  font-size: 0.72rem;
  padding: 5px 10px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.trend-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.trend-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border-soft);
}

.trend-row:last-child {
  border-bottom: 0;
}

.trend-date {
  width: 54px;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}

.trend-date strong {
  font-size: 0.76rem;
  font-weight: 800;
}

.trend-date small {
  font-size: 0.66rem;
  color: var(--text-faint);
  font-weight: 650;
}

.trend-metric {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-faint);
  background: var(--surface-muted);
  padding: 4px 7px;
  border-radius: 10px;
}

.trend-metric.is-met {
  color: var(--tone-ink);
  background: var(--mint);
}

.quality-picker {
  display: flex;
  gap: 6px;
  padding: 4px 0;
}

.quality-btn {
  border: 0;
  background: var(--surface-muted);
  color: var(--text-faint);
  width: 44px;
  height: 44px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: var(--clay-inset);
}

.quality-btn.is-active {
  background: var(--butter);
  color: var(--tone-ink);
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
