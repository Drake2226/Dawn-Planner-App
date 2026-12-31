<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Cash Flow Forecast" subtitle="Project your balance from real bills, subscriptions, debts and income." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Forecast settings" @click="openAssumptionsSheet()">
          <SlidersHorizontal :size="20" />
        </button>
      </template>
    </PageHeader>

    <div class="chip-row wrap" style="margin-bottom: 12px">
      <button
        v-for="option in HORIZON_OPTIONS"
        :key="option.value"
        type="button"
        class="chip"
        :class="{ 'chip--active': horizon === option.value }"
        @click="setHorizon(option.value)"
      >
        {{ option.label }}
      </button>
    </div>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Building your forecast…</p>
    </div>

    <div v-else-if="forecast" class="stack">
      <div class="stat-grid">
        <StatTile label="Starting balance" :value="money(forecast.openingBalanceMinor, currency)" :icon="Wallet" tone="sky" hint="Active accounts + unassigned cash" />
        <StatTile label="Projected end" :value="money(forecast.projectedEndMinor, currency)" :icon="TrendingUp" :tone="forecast.projectedEndMinor >= 0 ? 'mint' : 'rose'" :hint="`in ${forecast.horizonDays} days`" />
        <StatTile label="Lowest balance" :value="money(forecast.lowestBalanceMinor, currency)" :icon="AlertTriangle" :tone="forecast.belowBuffer || forecast.isNegative ? 'butter' : 'lavender'" :hint="date(forecast.lowestDate)" />
        <StatTile label="Net change" :value="money(forecast.netChangeMinor, currency)" :icon="ArrowLeftRight" :tone="forecast.netChangeMinor >= 0 ? 'mint' : 'rose'" :hint="`In ${money(forecast.totalInflowsMinor, currency)} · Out ${money(forecast.totalOutflowsMinor, currency)}`" />
      </div>

      <!-- Warnings -->
      <ClayCard v-if="forecast.warnings.length" padding="md" :tone="hasHighWarning ? 'rose' : 'butter'">
        <h2 class="section-title" style="margin-bottom: 8px">Things to watch</h2>
        <div class="stack-sm">
          <div v-for="(warning, index) in forecast.warnings" :key="`${warning.code}-${index}`" class="row-start" style="gap: 8px">
            <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 2px" />
            <p class="tiny" style="margin: 0">{{ warning.message }}</p>
          </div>
        </div>
      </ClayCard>

      <!-- Balance chart -->
      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <h2 class="section-title">Projected balance</h2>
          <span class="tiny">{{ date(forecast.today) }} → {{ date(forecast.endDate) }}</span>
        </div>
        <ClayChart type="line" :data="balanceChartData" :options="balanceChartOptions" :height="220" aria-label="Projected daily balance chart" />
        <div class="legend-row">
          <span class="tiny"><i class="dot dot--solid" /> Projected balance</span>
          <span v-if="forecast.bufferMinor > 0" class="tiny"><i class="dot dot--buffer" /> Buffer {{ money(forecast.bufferMinor, currency) }}</span>
        </div>
      </ClayCard>

      <!-- Assumptions summary -->
      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <h2 class="section-title">Assumptions</h2>
          <button type="button" class="text-link" @click="openAssumptionsSheet()">Edit</button>
        </div>
        <div class="chip-row wrap">
          <span class="pill" :class="assumptions.include_confirmed ? 'pill--on' : ''">Confirmed upcoming</span>
          <span class="pill" :class="assumptions.include_recurring ? 'pill--on' : ''">Recurring income &amp; bills</span>
          <span class="pill" :class="assumptions.include_bills ? 'pill--on' : ''">Bill schedules</span>
          <span class="pill" :class="assumptions.include_subscriptions ? 'pill--on' : ''">Subscriptions</span>
          <span class="pill" :class="assumptions.include_debt_minimums ? 'pill--on' : ''">Debt minimums</span>
          <span class="pill" :class="assumptions.include_budget_warnings ? 'pill--on' : ''">Budget warnings</span>
        </div>
        <div class="assumption-grid" style="margin-top: 10px">
          <div>
            <p class="tiny">Monthly income estimate</p>
            <p class="strong">{{ money(monthlyIncomeEstimateMinor, currency) }}</p>
          </div>
          <div>
            <p class="tiny">Discretionary spending</p>
            <p class="strong">{{ money(forecast.assumptions.discretionary_monthly_minor, currency) }} / mo</p>
          </div>
          <div>
            <p class="tiny">Cash buffer</p>
            <p class="strong">{{ money(forecast.assumptions.buffer_minor, currency) }}</p>
          </div>
        </div>
        <p class="tiny" style="margin-top: 8px">
          Income estimate: <template v-if="incomeOverrideActive">your monthly override.</template><template v-else>average of the last 3 complete months ({{ money(forecast.historicalMonthlyIncomeMinor, currency) }}).</template>
          Forecasts are estimates based on your records, not guarantees.
        </p>
        <button type="button" class="btn btn-soft btn-sm" style="margin-top: 10px" @click="openSimulator('what_if')">
          <Calculator :size="15" /> Open what-if simulator
        </button>
      </ClayCard>

      <!-- Event mix -->
      <ClayCard padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">What's included in this window</h2>
        <div class="mix-grid">
          <div v-for="row in labelRows" :key="row.key" class="mix-card">
            <p class="eyebrow">{{ row.label }}</p>
            <p class="strong" :class="row.amount > 0 ? 'positive' : row.amount < 0 ? 'negative' : ''">{{ money(row.amount, currency) }}</p>
            <p class="tiny">{{ row.count }} {{ row.count === 1 ? 'event' : 'events' }}</p>
          </div>
        </div>
      </ClayCard>

      <!-- Monthly summary -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">By month</h2>
      </div>
      <ClayCard v-if="forecast.monthly.length" padding="sm">
        <div v-for="row in forecast.monthly" :key="row.month" class="month-row">
          <div class="grow">
            <p class="list-title">{{ monthLabel(row.month) }}</p>
            <p class="tiny positive">In {{ money(row.inflowMinor, currency) }} · <span class="negative">Out {{ money(row.outflowMinor, currency) }}</span></p>
          </div>
          <div class="right-align">
            <p class="strong" :class="row.closingBalanceMinor >= 0 ? '' : 'negative'">{{ money(row.closingBalanceMinor, currency) }}</p>
            <p class="tiny">closing</p>
          </div>
        </div>
      </ClayCard>

      <!-- Upcoming events -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Scheduled events</h2>
        <span class="tiny">{{ forecast.events.length }} in window</span>
      </div>
      <ClayCard v-if="forecast.events.length" padding="sm">
        <div v-for="event in visibleEvents" :key="event.id" class="month-row">
          <div class="grow">
            <p class="list-title">{{ event.name }}</p>
            <p class="tiny">{{ date(event.date) }} · {{ titleCase(event.category || event.kind) }} · {{ labelName(event.label) }}</p>
          </div>
          <span class="strong" :class="event.amountMinor >= 0 ? 'positive' : 'negative'">
            {{ event.amountMinor >= 0 ? '+' : '−' }}{{ money(Math.abs(event.amountMinor), currency) }}
          </span>
        </div>
        <button v-if="forecast.events.length > EVENT_LIMIT" type="button" class="btn btn-ghost btn-sm btn-block" style="margin-top: 8px" @click="showAllEvents = !showAllEvents">
          {{ showAllEvents ? 'Show fewer events' : `Show all ${forecast.events.length} events` }}
        </button>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">No scheduled events in this window. Add bills, subscriptions, debts or future-dated transactions to make the forecast richer.</p>
      </ClayCard>
    </div>

    <!-- Assumptions sheet -->
    <ClaySheet v-model="assumptionsSheetOpen" title="Forecast assumptions" subtitle="Control what gets included and how estimates are made.">
      <form class="stack-sm" novalidate @submit.prevent="submitAssumptions">
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Confirmed upcoming transactions</span>
            <span class="tiny">Future-dated transactions you've already recorded.</span>
          </div>
          <input v-model="assumptionsForm.include_confirmed" type="checkbox" />
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Recurring transactions &amp; income</span>
            <span class="tiny">Existing recurring income and expense entries.</span>
          </div>
          <input v-model="assumptionsForm.include_recurring" type="checkbox" />
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Recurring bills</span>
            <span class="tiny">Scheduled bill occurrences and unpaid bills.</span>
          </div>
          <input v-model="assumptionsForm.include_bills" type="checkbox" />
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Subscriptions</span>
            <span class="tiny">Active and trial subscription charges.</span>
          </div>
          <input v-model="assumptionsForm.include_subscriptions" type="checkbox" />
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Debt minimum payments</span>
            <span class="tiny">Projected monthly minimums until balances are paid.</span>
          </div>
          <input v-model="assumptionsForm.include_debt_minimums" type="checkbox" />
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Budget overage warnings</span>
            <span class="tiny">Flag categories already over budget this month.</span>
          </div>
          <input v-model="assumptionsForm.include_budget_warnings" type="checkbox" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Monthly income override ({{ currency }})</span>
            <input v-model="assumptionsForm.income_override" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Leave blank to estimate" />
          </label>
          <label class="field">
            <span class="field-label">Discretionary monthly ({{ currency }})</span>
            <input v-model="assumptionsForm.discretionary_monthly" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Cash buffer ({{ currency }})</span>
          <input v-model="assumptionsForm.buffer" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          <span class="field-hint">Warn when the projected balance dips below this amount.</span>
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="assumptionsSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitAssumptions">{{ saving ? 'Saving…' : 'Save assumptions' }}</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  SlidersHorizontal, Wallet, TrendingUp, AlertTriangle, ArrowLeftRight, CircleAlert, Calculator
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ClayChart from 'src/components/ClayChart.vue'
import StatTile from 'src/components/StatTile.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat } from 'src/composables/useFinanceFormat'
import { todayISO } from 'src/utils/dates'
import { toMajor } from 'src/utils/money'
import { reportingCurrency } from 'src/services/AccountService'
import {
  HORIZON_OPTIONS, getCashFlowForecast, getForecastAssumptions, saveForecastAssumptions
} from 'src/services/CashFlowService'

const EVENT_LIMIT = 40
const router = useRouter()
const ui = useUiStore()
const { money, date } = useFinanceFormat()
const currency = reportingCurrency()

const horizon = ref(30)
const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const formError = ref('')
const forecast = ref(null)
const assumptions = ref({
  include_confirmed: true, include_recurring: true, include_bills: true, include_subscriptions: true,
  include_debt_minimums: true, include_budget_warnings: true,
  discretionary_monthly_minor: 0, income_override_minor: null, buffer_minor: 0
})
const showAllEvents = ref(false)

const assumptionsSheetOpen = ref(false)
const assumptionsForm = reactive({
  include_confirmed: true, include_recurring: true, include_bills: true, include_subscriptions: true,
  include_debt_minimums: true, include_budget_warnings: true,
  income_override: '', discretionary_monthly: '', buffer: ''
})

const hasHighWarning = computed(() => (forecast.value?.warnings || []).some(item => item.severity === 'high'))
const incomeOverrideActive = computed(() => forecast.value?.assumptions?.income_override_minor !== null && forecast.value?.assumptions?.income_override_minor !== undefined)
const monthlyIncomeEstimateMinor = computed(() => {
  if (!forecast.value) return 0
  return incomeOverrideActive.value
    ? Number(forecast.value.assumptions.income_override_minor)
    : Number(forecast.value.historicalMonthlyIncomeMinor || 0)
})
const visibleEvents = computed(() => {
  const rows = forecast.value?.events || []
  return showAllEvents.value ? rows : rows.slice(0, EVENT_LIMIT)
})
const labelRows = computed(() => {
  const summary = forecast.value?.labelSummary || {}
  return [
    { key: 'actual', label: 'Recorded', ...(summary.actual || { count: 0, amountMinor: 0 }) },
    { key: 'confirmed', label: 'Scheduled', ...(summary.confirmed || { count: 0, amountMinor: 0 }) },
    { key: 'estimated', label: 'Estimated', ...(summary.estimated || { count: 0, amountMinor: 0 }) }
  ].map(row => ({ ...row, amount: row.amountMinor }))
})

const balanceChartData = computed(() => {
  const daily = forecast.value?.daily || []
  return {
    labels: daily.map(row => String(row.date).slice(5)),
    datasets: [
      {
        label: 'Projected balance',
        data: daily.map(row => toMajor(row.balanceMinor, currency)),
        borderColor: '#A97862',
        backgroundColor: 'rgba(169, 120, 98, 0.12)',
        fill: true,
        tension: 0.25,
        pointRadius: 0,
        borderWidth: 2
      },
      ...(forecast.value?.bufferMinor > 0
        ? [{
            label: 'Buffer',
            data: daily.map(() => toMajor(forecast.value.bufferMinor, currency)),
            borderColor: '#B7A6D9',
            borderDash: [5, 5],
            pointRadius: 0,
            borderWidth: 1.5,
            fill: false
          }]
        : [])
    ]
  }
})
const balanceChartOptions = {
  plugins: { legend: { display: false } },
  scales: {
    x: { ticks: { maxTicksLimit: 7, maxRotation: 0 } },
    y: { ticks: { maxTicksLimit: 5 } }
  }
}

function goBack() { router.push('/finance') }
function openSimulator(type) { router.push({ path: '/finance/simulator', query: { type } }) }
function titleCase(value) { return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase()) }
function labelName(label) {
  if (label === 'actual') return 'Recorded'
  if (label === 'confirmed') return 'Scheduled'
  return 'Estimated'
}
function monthLabel(monthKey) {
  const [year, month] = String(monthKey || '').split('-').map(Number)
  if (!year || !month) return monthKey
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const [forecastRow, assumptionRow] = await Promise.all([
      getCashFlowForecast({ horizonDays: horizon.value, today: todayISO() }),
      getForecastAssumptions()
    ])
    forecast.value = forecastRow
    assumptions.value = assumptionRow
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Forecast load failed:', error)
    if (!silent) ui.notify(error?.message || 'The forecast could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

function setHorizon(value) {
  if (horizon.value === value) return
  horizon.value = value
  showAllEvents.value = false
  load({ silent: true })
}

function openAssumptionsSheet() {
  formError.value = ''
  const row = assumptions.value
  Object.assign(assumptionsForm, {
    include_confirmed: Boolean(row.include_confirmed),
    include_recurring: Boolean(row.include_recurring),
    include_bills: Boolean(row.include_bills),
    include_subscriptions: Boolean(row.include_subscriptions),
    include_debt_minimums: Boolean(row.include_debt_minimums),
    include_budget_warnings: Boolean(row.include_budget_warnings),
    income_override: row.income_override_minor === null || row.income_override_minor === undefined
      ? ''
      : String(toMajor(row.income_override_minor, currency)),
    discretionary_monthly: String(toMajor(row.discretionary_monthly_minor || 0, currency)),
    buffer: String(toMajor(row.buffer_minor || 0, currency))
  })
  assumptionsSheetOpen.value = true
}

async function submitAssumptions() {
  formError.value = ''
  saving.value = true
  try {
    await saveForecastAssumptions({ ...assumptionsForm })
    assumptionsSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the forecast assumptions.'
  } finally {
    saving.value = false
  }
}

watch(() => ui.tick, () => load({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 36px 16px; }
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.legend-row { display: flex; gap: 14px; align-items: center; margin-top: 6px; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; }
.dot--solid { background: #A97862; }
.dot--buffer { background: #B7A6D9; }
.pill { display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 999px; font-size: 0.72rem; font-weight: 700; background: var(--surface-muted); color: var(--text-soft); }
.pill--on { background: var(--mint); color: var(--tone-ink); }
.assumption-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.mix-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.mix-card { padding: 10px; border-radius: 16px; background: var(--surface-muted); box-shadow: var(--clay-inset); }
.month-row { display: flex; align-items: center; gap: 10px; padding: 9px 4px; }
.month-row + .month-row { border-top: 1px solid var(--border-soft); }
.right-align { text-align: right; }
</style>
