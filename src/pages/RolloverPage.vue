<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Budget Rollover" subtitle="Carry unused budget forward, cap overspending and close each month cleanly." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add rollover rule" @click="openRuleSheet()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div class="month-nav" style="margin-bottom: 14px">
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous month" @click="shift(-1)">
        <ChevronLeft :size="18" />
      </button>
      <div class="grow center">
        <p class="cal-period-label">{{ summary?.label || month }}</p>
        <p class="tiny">
          <span v-if="summary?.isClosed" class="badge badge--mint" style="margin-top: 2px"><Lock :size="11" /> Closed</span>
          <template v-else>Open month</template>
        </p>
      </div>
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Next month" @click="shift(1)">
        <ChevronRight :size="18" />
      </button>
    </div>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading rollover data…</p>
    </div>

    <div v-else-if="summary" class="stack">
      <div class="stat-grid">
        <StatTile label="Available to budget" :value="money(summary.totals.availableMinor, currency)" :icon="Wallet" tone="mint" hint="Base + rollover + adjustments" />
        <StatTile label="Base budgets" :value="money(summary.totals.baseMinor, currency)" :icon="SlidersHorizontal" tone="sky" />
        <StatTile label="Rolled in" :value="money(summary.totals.lotsMinor, currency)" :icon="RotateCcw" tone="lavender" :hint="summary.totals.carryMinor < 0 ? `Less ${money(Math.abs(summary.totals.carryMinor), currency)} overspend carry` : 'From earlier months'" />
        <StatTile label="Adjustments" :value="money(summary.totals.adjustmentsMinor, currency)" :icon="Coins" tone="butter" hint="Manual adds or removals this month" />
      </div>

      <!-- Close month card -->
      <ClayCard padding="md" :tone="summary.isClosed ? 'mint' : 'peach'">
        <div class="row-start">
          <span class="icon-bubble">
            <component :is="summary.isClosed ? CheckCircle2 : CalendarRange" :size="20" />
          </span>
          <div class="grow">
            <p class="list-title">{{ summary.isClosed ? `${summary.label} is closed` : `Close ${summary.label}` }}</p>
            <p class="tiny">
              <template v-if="summary.isClosed">
                Closed {{ summary.closedAt ? formatTimestamp(summary.closedAt) : '' }}. Leftovers were carried into {{ summary.destinationLabel }}.
              </template>
              <template v-else>
                Closing calculates each category's unused budget or overspending using your rules, then carries the result into {{ summary.destinationLabel }}.
              </template>
            </p>
            <button v-if="!summary.isClosed" type="button" class="btn btn-primary btn-sm" style="margin-top: 10px" :disabled="closing || !summary.effectiveBudgets.length" @click="closeMonth">
              {{ closing ? 'Closing…' : `Close ${summary.label}` }}
            </button>
            <p v-if="!summary.isClosed && !summary.effectiveBudgets.length" class="tiny" style="margin-top: 6px">
              Add budgets for this month in Finance → Budgets before closing. Closing again later won't double-count already processed categories.
            </p>
          </div>
        </div>
      </ClayCard>

      <!-- Effective budgets -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Effective budgets</h2>
        <span class="tiny">{{ summary.effectiveBudgets.length }} categories</span>
      </div>
      <div v-if="summary.effectiveBudgets.length" class="stack-sm">
        <ClayCard v-for="budget in summary.effectiveBudgets" :key="budget.category" padding="md">
          <div class="row-between" style="gap: 8px">
            <p class="list-title">{{ budget.category }}</p>
            <span class="strong">{{ money(budget.available_amount_minor, budget.currency || currency) }}</span>
          </div>
          <p class="tiny" style="margin-top: 4px">
            Base {{ money(budget.base_amount_minor, budget.currency || currency) }}
            <template v-if="Number(budget.rollover_lots_minor)"> + {{ money(budget.rollover_lots_minor, budget.currency || currency) }} rolled in</template>
            <template v-if="Number(budget.rollover_carry_minor)"> · {{ money(Math.abs(budget.rollover_carry_minor), budget.currency || currency) }} overspend carried</template>
            <template v-if="Number(budget.rollover_adjustments_minor)"> · {{ budget.rollover_adjustments_minor > 0 ? '+' : '−' }}{{ money(Math.abs(budget.rollover_adjustments_minor), budget.currency || currency) }} adjusted</template>
          </p>
          <div class="chip-row" style="margin-top: 8px">
            <button type="button" class="chip" @click="openAdjustmentSheet({ category: budget.category })"><SlidersHorizontal :size="13" /> Adjust</button>
            <button type="button" class="chip" @click="openRuleSheet(rulesByCategory[budget.category] || null, budget.category)"><RotateCcw :size="13" /> {{ rulesByCategory[budget.category] ? 'Edit rule' : 'Add rule' }}</button>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="md">
        <p class="tiny">No budgets set for {{ summary.label }}. Add category budgets in Finance first — rollover works on top of those budgets.</p>
      </ClayCard>

      <!-- Results from closing this month -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Closed month results</h2>
        <span class="tiny">→ {{ summary.destinationLabel }}</span>
      </div>
      <ClayCard v-if="summary.rollovers.length" padding="sm">
        <div v-for="row in summary.rollovers" :key="row.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ row.category }} · {{ signedMoney(row.rollover_amount_minor) }}</p>
            <p class="tiny">
              Budget {{ money(row.original_budget_minor, currency) }} · Spent {{ money(row.actual_spending_minor, currency) }}
              <template v-if="row.capped"> · Capped</template>
              · {{ modeLabel(row.rule_mode) }}
            </p>
          </div>
          <span class="badge" :class="row.rollover_amount_minor > 0 ? 'badge--mint' : row.rollover_amount_minor < 0 ? 'badge--rose' : ''">
            {{ row.rollover_amount_minor > 0 ? 'Carried' : row.rollover_amount_minor < 0 ? 'Overspend' : 'None' }}
          </span>
        </div>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">{{ summary.isClosed ? 'No rollover rows were produced for this month.' : 'Close the month to calculate what rolls into the next one.' }}</p>
      </ClayCard>

      <!-- Carry lots -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Carry-forward balances</h2>
        <span class="tiny">{{ activeLots.length }} active</span>
      </div>
      <ClayCard v-if="activeLots.length" padding="sm">
        <div v-for="lot in activeLots" :key="lot.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ lot.category }} · {{ money(lot.remaining_minor, currency) }} left</p>
            <p class="tiny">
              From {{ periodText(lot.origin_period) }} · usable from {{ periodText(lot.available_period) }}
              <template v-if="lot.expires_period"> · expires after {{ periodText(lot.expires_period) }}</template>
              · of {{ money(lot.amount_minor, currency) }}
            </p>
          </div>
        </div>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">No carry-forward balances available for {{ summary.label }}. Once a month closes with unused budget under a rollover rule, it appears here.</p>
      </ClayCard>

      <!-- Manual adjustments -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Manual adjustments</h2>
        <button type="button" class="text-link" @click="openAdjustmentSheet()"><Plus :size="14" /> Add</button>
      </div>
      <ClayCard v-if="summary.adjustments.length" padding="sm">
        <div v-for="row in summary.adjustments" :key="row.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ row.category }} · {{ signedMoney(row.amount_minor) }}</p>
            <p v-if="row.reason" class="tiny">{{ row.reason }}</p>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete adjustment" @click="removeAdjustment(row)"><Trash2 :size="15" /></button>
        </div>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">No manual adjustments for this month. Adjustments change how much is available without editing the base budget.</p>
      </ClayCard>

      <!-- Rules -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Rollover rules</h2>
        <button type="button" class="text-link" @click="openRuleSheet()"><Plus :size="14" /> Add rule</button>
      </div>
      <ClayCard v-if="summary.rules.length" padding="sm">
        <div v-for="rule in summary.rules" :key="rule.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ rule.category }} · {{ modeLabel(rule.mode) }}</p>
            <p class="tiny">
              <template v-if="rule.max_carry_minor !== null">Max carry {{ money(rule.max_carry_minor, currency) }}</template>
              <template v-if="rule.max_overspend_minor !== null"> · Max overspend {{ money(rule.max_overspend_minor, currency) }}</template>
              <template v-if="rule.expiry_periods !== null"> · Expires after {{ rule.expiry_periods }} {{ rule.expiry_periods === 1 ? 'period' : 'periods' }}</template>
              <template v-if="rule.max_carry_minor === null && rule.max_overspend_minor === null && rule.expiry_periods === null">No caps</template>
              · {{ rule.active ? 'Active' : 'Paused' }}
            </p>
          </div>
          <div class="row" style="gap: 4px">
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Edit rule" @click="openRuleSheet(rule)"><Pencil :size="15" /></button>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete rule" @click="removeRule(rule)"><Trash2 :size="15" /></button>
          </div>
        </div>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">No rules yet. Without a rule, leftover budget is not carried forward when you close a month.</p>
      </ClayCard>
    </div>

    <!-- Rule sheet -->
    <ClaySheet v-model="ruleSheetOpen" :title="editingRule ? 'Edit rollover rule' : 'Add rollover rule'" subtitle="Rules apply when a month is closed and control how leftovers or overspending carry forward.">
      <form class="stack-sm" novalidate @submit.prevent="submitRule">
        <label class="field">
          <span class="field-label">Budget category</span>
          <select v-model="ruleForm.category" class="field-select" :disabled="Boolean(editingRule)">
            <option v-for="category in categoryOptions" :key="category" :value="category">{{ category }}</option>
          </select>
          <span class="field-hint">One rule per category. Saving an existing category updates its rule.</span>
        </label>
        <label class="field">
          <span class="field-label">What carries forward</span>
          <select v-model="ruleForm.mode" class="field-select">
            <option v-for="item in ROLLOVER_MODES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Max carry ({{ currency }})</span>
            <input v-model="ruleForm.max_carry" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="No limit" />
          </label>
          <label class="field">
            <span class="field-label">Max overspend carry ({{ currency }})</span>
            <input v-model="ruleForm.max_overspend" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="No limit" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Expire carried amounts after (periods)</span>
          <input v-model="ruleForm.expiry_periods" class="field-input" type="number" inputmode="numeric" min="1" step="1" placeholder="Never expires" />
          <span class="field-hint">Leave blank for carry that never expires.</span>
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Rule active</span>
            <span class="tiny">Pause a rule to keep it saved without applying it on close.</span>
          </div>
          <input v-model="ruleForm.active" type="checkbox" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="ruleSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitRule">{{ saving ? 'Saving…' : 'Save rule' }}</button>
      </template>
    </ClaySheet>

    <!-- Adjustment sheet -->
    <ClaySheet v-model="adjustmentSheetOpen" title="Budget adjustment" :subtitle="`Applies to ${summary?.label || month}. Positive adds, negative removes.`">
      <form class="stack-sm" novalidate @submit.prevent="submitAdjustment">
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="adjustmentForm.category" class="field-select">
            <option v-for="category in categoryOptions" :key="category" :value="category">{{ category }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Amount ({{ currency }})</span>
          <input v-model="adjustmentForm.amount" class="field-input" type="number" inputmode="decimal" step="0.01" placeholder="e.g. 500 or -250" />
        </label>
        <label class="field">
          <span class="field-label">Reason (optional)</span>
          <input v-model.trim="adjustmentForm.reason" class="field-input" type="text" maxlength="160" placeholder="e.g. Moved from dining to groceries" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="adjustmentSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitAdjustment">{{ saving ? 'Saving…' : 'Apply adjustment' }}</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, ChevronLeft, ChevronRight, Wallet, SlidersHorizontal, RotateCcw, Coins, CalendarRange,
  CheckCircle2, Lock, Pencil, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StatTile from 'src/components/StatTile.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat } from 'src/composables/useFinanceFormat'
import { formatTimestamp, shiftMonth, todayISO } from 'src/utils/dates'
import { toMajor } from 'src/utils/money'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { reportingCurrency } from 'src/services/AccountService'
import {
  ROLLOVER_MODES, getRolloverSummary, saveRolloverRule, deleteRolloverRule, closePeriod,
  applyRolloverAdjustment, deleteRolloverAdjustment
} from 'src/services/RolloverService'

const router = useRouter()
const ui = useUiStore()
const { money } = useFinanceFormat()
const currency = reportingCurrency()
const month = ref(todayISO().slice(0, 7))
const categoryOptions = [...EXPENSE_CATEGORIES, 'Overall']

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const closing = ref(false)
const formError = ref('')
const summary = ref(null)

const rulesByCategory = computed(() => {
  const map = {}
  for (const rule of summary.value?.rules || []) map[rule.category] = rule
  return map
})
const activeLots = computed(() => (summary.value?.lots || []).filter(lot => Number(lot.remaining_minor) > 0))

const ruleSheetOpen = ref(false)
const editingRule = ref(null)
const ruleForm = reactive({
  category: categoryOptions[0], mode: 'unused', max_carry: '', max_overspend: '', expiry_periods: '', active: true
})

const adjustmentSheetOpen = ref(false)
const adjustmentForm = reactive({ category: categoryOptions[0], amount: '', reason: '' })

function goBack() { router.push('/finance') }
function modeLabel(mode) { return ROLLOVER_MODES.find(item => item.value === mode)?.label || 'No rollover' }
function periodText(periodKey) {
  if (!periodKey) return '—'
  const [year, m] = String(periodKey).split('-').map(Number)
  if (!year || !m) return periodKey
  return new Date(year, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}
function signedMoney(minor) {
  const value = Number(minor) || 0
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${money(Math.abs(value), currency)}`
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    summary.value = await getRolloverSummary(month.value)
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Rollover load failed:', error)
    if (!silent) ui.notify(error?.message || 'Rollover data could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

function shift(amount) {
  month.value = shiftMonth(month.value, amount)
  load()
}

async function closeMonth() {
  if (!summary.value || summary.value.isClosed) return
  closing.value = true
  try {
    await closePeriod(month.value)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not close the month.', 'error')
  } finally {
    closing.value = false
  }
}

function openRuleSheet(rule = null, presetCategory = null) {
  editingRule.value = rule
  formError.value = ''
  if (rule) {
    Object.assign(ruleForm, {
      category: rule.category,
      mode: rule.mode || 'unused',
      max_carry: rule.max_carry_minor === null || rule.max_carry_minor === undefined ? '' : String(toMajor(rule.max_carry_minor, currency)),
      max_overspend: rule.max_overspend_minor === null || rule.max_overspend_minor === undefined ? '' : String(toMajor(rule.max_overspend_minor, currency)),
      expiry_periods: rule.expiry_periods === null || rule.expiry_periods === undefined ? '' : String(rule.expiry_periods),
      active: Boolean(rule.active)
    })
  } else {
    const firstFree = categoryOptions.find(category => !rulesByCategory.value[category]) || categoryOptions[0]
    Object.assign(ruleForm, {
      category: presetCategory || firstFree,
      mode: 'unused', max_carry: '', max_overspend: '', expiry_periods: '', active: true
    })
  }
  ruleSheetOpen.value = true
}

async function submitRule() {
  formError.value = ''
  saving.value = true
  try {
    await saveRolloverRule({
      category: ruleForm.category,
      mode: ruleForm.mode,
      max_carry: ruleForm.max_carry,
      max_overspend: ruleForm.max_overspend,
      expiry_periods: ruleForm.expiry_periods === '' ? null : ruleForm.expiry_periods,
      active: ruleForm.active
    })
    ruleSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the rule.'
  } finally {
    saving.value = false
  }
}

async function removeRule(rule) {
  try {
    await deleteRolloverRule(rule.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the rule.', 'error')
  }
}

function openAdjustmentSheet(preset = {}) {
  formError.value = ''
  const freeCategory = summary.value?.effectiveBudgets?.[0]?.category
  Object.assign(adjustmentForm, {
    category: preset.category || freeCategory || categoryOptions[0],
    amount: '',
    reason: ''
  })
  adjustmentSheetOpen.value = true
}

async function submitAdjustment() {
  formError.value = ''
  saving.value = true
  try {
    await applyRolloverAdjustment({
      category: adjustmentForm.category,
      period_key: month.value,
      amount: adjustmentForm.amount,
      reason: adjustmentForm.reason
    })
    adjustmentSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not apply the adjustment.'
  } finally {
    saving.value = false
  }
}

async function removeAdjustment(row) {
  try {
    await deleteRolloverAdjustment(row.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not remove the adjustment.', 'error')
  }
}

watch(() => ui.tick, () => load({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 36px 16px; }
.month-nav { display: flex; align-items: center; gap: 8px; }
.cal-period-label { font-size: 0.95rem; font-weight: 800; }
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.list-row { display: flex; align-items: center; gap: 10px; padding: 9px 2px; }
.stack-sm .list-row + .list-row { border-top: 1px solid var(--border-soft); }
.chip { display: inline-flex; align-items: center; gap: 4px; }
.badge { display: inline-flex; align-items: center; gap: 4px; }
</style>
