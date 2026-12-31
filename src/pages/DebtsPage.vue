<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Debt Manager" subtitle="Track balances, payments and a payoff plan." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add debt" @click="openDebtSheet()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering your debts…</p>
    </div>

    <div v-else class="stack">
      <div class="stat-grid">
        <StatTile label="Outstanding" :value="money(summary.totalOutstandingMinor, summary.currency)" :icon="Landmark" tone="rose" :hint="`${summary.activeCount} active`" />
        <StatTile label="Monthly minimums" :value="money(summary.monthlyObligationMinor, summary.currency)" :icon="CalendarClock" tone="butter" />
        <StatTile label="Total paid" :value="money(summary.totalPaidMinor, summary.currency)" :icon="BadgeCheck" tone="mint" />
        <StatTile label="Due soon / overdue" :value="`${summary.upcomingCount} / ${summary.overdueCount}`" :icon="AlertCircle" tone="lavender" />
      </div>

      <p v-if="summary.otherCurrencies.length" class="pill-note">
        Also outstanding: {{ summary.otherCurrencies.map(item => money(item.amountMinor, item.currency)).join(' · ') }}. Add exchange rates in Accounts to include them in totals.
      </p>

      <div class="chip-row">
        <button type="button" class="chip" @click="openSimulator('debt_payoff')">
          <Calculator :size="14" /> Debt payoff simulator
        </button>
      </div>

      <!-- Payoff planner -->
      <ClayCard v-if="activeDebts.length" padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <h2 class="section-title">Payoff planner</h2>
          <span class="tiny">Estimate only</span>
        </div>
        <div class="field-row" style="align-items: flex-end">
          <label class="field" style="margin: 0">
            <span class="field-label">Extra monthly ({{ summary.currency }})</span>
            <input v-model="extraMonthly" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
          <button type="button" class="btn btn-soft" :disabled="comparing" @click="runComparison">{{ comparing ? 'Calculating…' : 'Compare plans' }}</button>
        </div>
        <div v-if="comparison" class="compare-grid" style="margin-top: 10px">
          <div v-for="plan in comparisonRows" :key="plan.key" class="compare-card" :class="{ 'compare-card--best': plan.best }">
            <p class="eyebrow">{{ plan.label }}<template v-if="plan.best"> · Best</template></p>
            <p class="strong">{{ plan.never ? 'Never pays off' : `${plan.months} months` }}</p>
            <p class="tiny">Interest {{ money(plan.interestMinor, summary.currency) }}</p>
            <p class="tiny">Total paid {{ money(plan.paidMinor, summary.currency) }}</p>
          </div>
        </div>
        <p v-if="compareError" class="form-error" role="alert">{{ compareError }}</p>
        <p v-if="comparison" class="tiny" style="margin-top: 8px">
          Snowball targets the smallest balance first; avalanche targets the highest interest rate first. Both keep your total monthly payment the same.
        </p>
      </ClayCard>

      <!-- Debts -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Your debts</h2>
        <span class="tiny">{{ debts.length }} total</span>
      </div>

      <div v-if="debts.length" class="stack-sm">
        <ClayCard v-for="debt in debts" :key="debt.id" padding="md" :class="{ 'is-dim': debt.status === 'archived' }">
          <div class="row-between" style="gap: 8px">
            <div class="grow">
              <p class="list-title">{{ debt.name }}</p>
              <p class="tiny">
                {{ categoryLabel(debt.category) }}<template v-if="debt.lender"> · {{ debt.lender }}</template>
                · {{ debt.currency }}
              </p>
            </div>
            <span class="badge" :class="statusClass(debt.status)">{{ statusLabel(debt.status) }}</span>
          </div>
          <div class="debt-figures">
            <div>
              <p class="tiny">Outstanding</p>
              <p class="strong">{{ money(debt.current_balance_minor, debt.currency) }}</p>
            </div>
            <div>
              <p class="tiny">Interest</p>
              <p class="strong">{{ rate(debt.interest_rate_bps) }}</p>
            </div>
            <div>
              <p class="tiny">Minimum</p>
              <p class="strong">{{ money(debt.minimum_payment_minor, debt.currency) }}</p>
            </div>
          </div>
          <p class="tiny" style="margin-top: 6px">
            Original {{ money(debt.original_amount_minor, debt.currency) }} · Paid {{ money(debt.total_paid_minor, debt.currency) }}
            <template v-if="debt.due_date"> · Due {{ date(debt.due_date) }}</template>
          </p>
          <ProgressBar :value="paidPercent(debt)" :height="6" color="var(--mint)" style="margin-top: 6px" />
          <div class="chip-row" style="margin-top: 10px">
            <button v-if="debt.status === 'active'" type="button" class="chip" @click="openPaymentSheet(debt)"><CircleDollarSign :size="13" /> Record payment</button>
            <button type="button" class="chip" @click="openAdjustSheet(debt)"><SlidersHorizontal :size="13" /> Adjust</button>
            <button type="button" class="chip" @click="openHistory(debt)"><History :size="13" /> History</button>
            <button type="button" class="chip" @click="openDebtSheet(debt)"><Pencil :size="13" /> Edit</button>
            <button type="button" class="chip" @click="toggleArchive(debt)"><Archive :size="13" /> {{ debt.status === 'archived' ? 'Restore' : 'Archive' }}</button>
            <button type="button" class="chip chip--plain danger-link" @click="removeDebt(debt)"><Trash2 :size="13" /> Delete</button>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="lg">
        <EmptyState :icon="Landmark" title="No debts tracked" text="Add a loan or credit card balance to plan your payoff." action-label="Add debt" @action="openDebtSheet()" />
      </ClayCard>
    </div>

    <!-- Debt form -->
    <ClaySheet v-model="debtSheetOpen" :title="editingDebt ? 'Edit debt' : 'Add debt'" subtitle="Balances update from payments and adjustments.">
      <form class="stack-sm" novalidate @submit.prevent="submitDebt">
        <label class="field">
          <span class="field-label">Debt name</span>
          <input v-model.trim="debtForm.name" class="field-input" type="text" maxlength="80" placeholder="e.g. BPI Credit Card" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Type</span>
            <select v-model="debtForm.category" class="field-select">
              <option v-for="item in DEBT_CATEGORIES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Currency</span>
            <select v-model="debtForm.currency" class="field-select">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Lender (optional)</span>
          <input v-model.trim="debtForm.lender" class="field-input" type="text" maxlength="80" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Original amount</span>
            <input v-model="debtForm.original_amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
          <label class="field">
            <span class="field-label">{{ editingDebt ? 'Outstanding balance' : 'Opening balance' }}</span>
            <input v-model="debtForm.current_balance" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Annual interest (%)</span>
            <input v-model="debtForm.interest_rate" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" />
          </label>
          <label class="field">
            <span class="field-label">Minimum payment</span>
            <input v-model="debtForm.minimum_payment" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Payment frequency</span>
            <select v-model="debtForm.payment_frequency" class="field-select">
              <option v-for="item in DEBT_FREQUENCIES" :key="item" :value="item">{{ titleCase(item) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Start date</span>
            <input v-model="debtForm.start_date" class="field-input" type="date" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Next due date (optional)</span>
            <input v-model="debtForm.due_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Linked account (optional)</span>
            <select v-model="debtForm.linked_account_id" class="field-select">
              <option value="">None</option>
              <option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.name }} ({{ account.currency }})</option>
            </select>
          </label>
        </div>
        <p v-if="editingDebt && hasActivity" class="field-hint">Changing the outstanding balance records a balance adjustment.</p>
        <label class="field">
          <span class="field-label">Notes</span>
          <input v-model.trim="debtForm.notes" class="field-input" type="text" maxlength="160" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="debtSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitDebt">{{ saving ? 'Saving…' : 'Save debt' }}</button>
      </template>
    </ClaySheet>

    <!-- Payment sheet -->
    <ClaySheet v-model="paymentSheetOpen" :title="`Record payment · ${paymentDebt?.name || ''}`" subtitle="Payments reduce the outstanding balance and can log an account expense.">
      <form class="stack-sm" novalidate @submit.prevent="submitPayment">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Amount ({{ paymentDebt?.currency }})</span>
            <input v-model="paymentForm.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" @input="syncSplitFromAmount" />
          </label>
          <label class="field">
            <span class="field-label">Payment date</span>
            <input v-model="paymentForm.payment_date" class="field-input" type="date" />
          </label>
        </div>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Split principal, interest &amp; fees</span>
            <span class="tiny">Useful when the payment includes interest or charges.</span>
          </div>
          <input v-model="paymentForm.split" type="checkbox" @change="syncSplitFromAmount" />
        </label>
        <div v-if="paymentForm.split" class="field-row">
          <label class="field">
            <span class="field-label">Principal</span>
            <input v-model="paymentForm.principal" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
          <label class="field">
            <span class="field-label">Interest</span>
            <input v-model="paymentForm.interest" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
        </div>
        <label v-if="paymentForm.split" class="field">
          <span class="field-label">Fees</span>
          <input v-model="paymentForm.fees" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
        </label>
        <label class="field">
          <span class="field-label">Pay from account (optional)</span>
          <select v-model="paymentForm.account_id" class="field-select">
            <option value="">No account — just reduce the debt</option>
            <option v-for="account in matchingAccounts" :key="account.id" :value="account.id">{{ account.name }} · {{ money(account.current_balance_minor, account.currency) }}</option>
          </select>
          <span class="field-hint">When linked, an expense transaction is created in that account.</span>
        </label>
        <label class="field">
          <span class="field-label">Expense category</span>
          <select v-model="paymentForm.category" class="field-select">
            <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="paymentForm.note" class="field-input" type="text" maxlength="120" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="paymentSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitPayment">{{ saving ? 'Saving…' : 'Record payment' }}</button>
      </template>
    </ClaySheet>

    <!-- Adjustment sheet -->
    <ClaySheet v-model="adjustSheetOpen" :title="`Adjust balance · ${adjustDebt?.name || ''}`" subtitle="Use a positive amount to increase what you owe, or a negative amount to reduce it.">
      <form class="stack-sm" novalidate @submit.prevent="submitAdjustment">
        <label class="field">
          <span class="field-label">Adjustment ({{ adjustDebt?.currency }})</span>
          <input v-model="adjustForm.amount" class="field-input" type="number" inputmode="decimal" step="0.01" placeholder="e.g. 250 or -100" />
        </label>
        <label class="field">
          <span class="field-label">Date</span>
          <input v-model="adjustForm.adjustment_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">Reason</span>
          <input v-model.trim="adjustForm.reason" class="field-input" type="text" maxlength="80" placeholder="e.g. Interest posted, correction" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="adjustSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitAdjustment">{{ saving ? 'Saving…' : 'Apply adjustment' }}</button>
      </template>
    </ClaySheet>

    <!-- History sheet -->
    <ClaySheet v-model="historySheetOpen" :title="`History · ${historyDebt?.name || ''}`" :subtitle="historyDebt ? `Outstanding ${money(historyDebt.current_balance_minor, historyDebt.currency)}` : ''">
      <div class="stack-sm">
        <p class="eyebrow">Payments</p>
        <div v-if="paymentRows.length" class="stack-sm">
          <div v-for="row in paymentRows" :key="row.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ money(row.total_minor, row.currency) }} · {{ date(row.payment_date) }}</p>
              <p class="tiny">Principal {{ money(row.principal_minor, row.currency) }} · Interest {{ money(row.interest_minor, row.currency) }} · Fees {{ money(row.fees_minor, row.currency) }}<template v-if="row.account_name"> · {{ row.account_name }}</template></p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Reverse payment" @click="reversePayment(row)"><RotateCcw :size="15" /></button>
          </div>
        </div>
        <p v-else class="tiny">No payments recorded yet.</p>
        <p class="eyebrow" style="margin-top: 8px">Balance adjustments</p>
        <div v-if="adjustmentRows.length" class="stack-sm">
          <div v-for="row in adjustmentRows" :key="row.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ row.amount_minor > 0 ? '+' : '' }}{{ money(row.amount_minor, historyDebt?.currency) }} · {{ date(row.adjustment_date) }}</p>
              <p v-if="row.reason" class="tiny">{{ row.reason }}</p>
            </div>
          </div>
        </div>
        <p v-else class="tiny">No adjustments.</p>
      </div>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, Landmark, CalendarClock, BadgeCheck, AlertCircle, CircleDollarSign, SlidersHorizontal,
  History, Pencil, Archive, Trash2, RotateCcw, Calculator
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat, COMMON_CURRENCIES } from 'src/composables/useFinanceFormat'
import { todayISO } from 'src/utils/dates'
import { currencyFactor, parseMoney } from 'src/utils/money'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { listAccounts } from 'src/services/AccountService'
import {
  DEBT_CATEGORIES, DEBT_FREQUENCIES, listDebts, getDebtSummary, saveDebt, setDebtStatus, deleteDebtById,
  recordDebtPayment, voidDebtPayment, addDebtAdjustment, listDebtPayments, listDebtAdjustments,
  getPayoffComparison, estimatePaymentSplit
} from 'src/services/DebtService'

const router = useRouter()
const ui = useUiStore()
const { money, date, rate } = useFinanceFormat()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const formError = ref('')
const debts = ref([])
const accounts = ref([])
const summary = ref({
  activeCount: 0, totalOutstandingMinor: 0, totalPaidMinor: 0, monthlyObligationMinor: 0,
  overdueCount: 0, upcomingCount: 0, otherCurrencies: [], currency: 'PHP'
})

const activeDebts = computed(() => debts.value.filter(debt => debt.status === 'active'))

const extraMonthly = ref('')
const comparing = ref(false)
const comparison = ref(null)
const compareError = ref('')

const comparisonRows = computed(() => {
  if (!comparison.value) return []
  const { snowball, avalanche, baseline, extraMonthlyMinor } = comparison.value
  const bestKey = !snowball.neverPaysOff && (avalanche.neverPaysOff || snowball.totalInterestMinor < avalanche.totalInterestMinor)
    ? 'snowball'
    : (!avalanche.neverPaysOff ? 'avalanche' : '')
  const extra = Number(extraMonthlyMinor) > 0 ? ` + ${money(extraMonthlyMinor, summary.value.currency)} extra` : ''
  return [
    { key: 'snowball', label: `Snowball${extra}`, months: snowball.months, interestMinor: snowball.totalInterestMinor, paidMinor: snowball.totalPaidMinor, never: snowball.neverPaysOff, best: bestKey === 'snowball' },
    { key: 'avalanche', label: `Avalanche${extra}`, months: avalanche.months, interestMinor: avalanche.totalInterestMinor, paidMinor: avalanche.totalPaidMinor, never: avalanche.neverPaysOff, best: bestKey === 'avalanche' },
    { key: 'baseline', label: 'Minimums only', months: baseline.months, interestMinor: baseline.totalInterestMinor, paidMinor: baseline.totalPaidMinor, never: baseline.neverPaysOff, best: false }
  ]
})

const debtSheetOpen = ref(false)
const editingDebt = ref(null)
const debtForm = reactive({
  name: '', lender: '', category: 'personal_loan', currency: 'PHP', original_amount: '', current_balance: '',
  interest_rate: '', minimum_payment: '', payment_frequency: 'monthly', start_date: todayISO(), due_date: '',
  linked_account_id: '', notes: ''
})
const hasActivity = ref(false)

const paymentSheetOpen = ref(false)
const paymentDebt = ref(null)
const paymentForm = reactive({
  amount: '', payment_date: todayISO(), split: false, principal: '', interest: '', fees: '',
  account_id: '', category: 'Other', note: ''
})
const matchingAccounts = computed(() => accounts.value.filter(account => !paymentDebt.value || account.currency === paymentDebt.value.currency))

const adjustSheetOpen = ref(false)
const adjustDebt = ref(null)
const adjustForm = reactive({ amount: '', adjustment_date: todayISO(), reason: '' })

const historySheetOpen = ref(false)
const historyDebt = ref(null)
const paymentRows = ref([])
const adjustmentRows = ref([])

function goBack() { router.push('/finance') }
function openSimulator(type) { router.push({ path: '/finance/simulator', query: { type } }) }
function titleCase(value) { return String(value || '').charAt(0).toUpperCase() + String(value || '').slice(1) }
function categoryLabel(value) { return DEBT_CATEGORIES.find(item => item.value === value)?.label || 'Other Debt' }
function statusLabel(value) { return value === 'paid' ? 'Paid off' : value === 'archived' ? 'Archived' : 'Active' }
function statusClass(value) { return value === 'paid' ? 'badge--mint' : value === 'archived' ? 'badge--rose' : 'badge--sky' }
function paidPercent(debt) {
  const paid = Number(debt.total_paid_minor) || 0
  const original = Number(debt.original_amount_minor) || 0
  return original > 0 ? Math.min(100, Math.round((paid / original) * 100)) : 0
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const [debtRows, summaryRow, accountRows] = await Promise.all([
      listDebts({ includeArchived: true }),
      getDebtSummary(),
      listAccounts({ includeArchived: false })
    ])
    debts.value = debtRows
    summary.value = summaryRow
    accounts.value = accountRows
    loaded.value = true
    if (comparison.value && activeDebts.value.length) await runComparison(true)
  } catch (error) {
    console.error('[Dawn Planner] Debts load failed:', error)
    if (!silent) ui.notify(error?.message || 'Debts could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

async function runComparison(silent = false) {
  if (!activeDebts.value.length) {
    comparison.value = null
    return
  }
  compareError.value = ''
  comparing.value = true
  try {
    let extraMinor = 0
    if (String(extraMonthly.value || '').trim() !== '') {
      extraMinor = parseMoney(String(extraMonthly.value), summary.value.currency)
      if (!Number.isFinite(extraMinor) || extraMinor < 0) throw new Error('Enter a valid extra monthly amount.')
    }
    comparison.value = await getPayoffComparison({ extraMonthlyMinor: extraMinor })
  } catch (error) {
    comparison.value = null
    if (!silent) compareError.value = error?.message || 'Could not calculate payoff plans.'
  } finally {
    comparing.value = false
  }
}

function major(minor, currency) {
  return String(Number(minor || 0) / currencyFactor(currency))
}

function openDebtSheet(debt = null) {
  editingDebt.value = debt
  formError.value = ''
  hasActivity.value = false
  if (debt) {
    Object.assign(debtForm, {
      name: debt.name || '', lender: debt.lender || '', category: debt.category || 'other',
      currency: debt.currency || 'PHP',
      original_amount: major(debt.original_amount_minor, debt.currency),
      current_balance: major(debt.current_balance_minor, debt.currency),
      interest_rate: String(Number(debt.interest_rate_bps || 0) / 100),
      minimum_payment: major(debt.minimum_payment_minor, debt.currency),
      payment_frequency: debt.payment_frequency || 'monthly',
      start_date: debt.start_date || todayISO(), due_date: debt.due_date || '',
      linked_account_id: debt.linked_account_id ?? '', notes: debt.notes || ''
    })
    listDebtPayments(debt.id).then(rows => { if (editingDebt.value?.id === debt.id) hasActivity.value = rows.length > 0 })
  } else {
    Object.assign(debtForm, {
      name: '', lender: '', category: 'personal_loan', currency: summary.value.currency || 'PHP',
      original_amount: '', current_balance: '', interest_rate: '', minimum_payment: '',
      payment_frequency: 'monthly', start_date: todayISO(), due_date: '', linked_account_id: '', notes: ''
    })
  }
  debtSheetOpen.value = true
}

async function submitDebt() {
  formError.value = ''
  saving.value = true
  try {
    await saveDebt({
      name: debtForm.name,
      lender: debtForm.lender,
      category: debtForm.category,
      currency: debtForm.currency,
      original_amount: debtForm.original_amount === '' ? '0' : debtForm.original_amount,
      current_balance: debtForm.current_balance === '' ? debtForm.original_amount : debtForm.current_balance,
      interest_rate: debtForm.interest_rate === '' ? '0' : debtForm.interest_rate,
      minimum_payment: debtForm.minimum_payment === '' ? '0' : debtForm.minimum_payment,
      payment_frequency: debtForm.payment_frequency,
      start_date: debtForm.start_date,
      due_date: debtForm.due_date || null,
      linked_account_id: debtForm.linked_account_id || null,
      notes: debtForm.notes
    }, { id: editingDebt.value?.id ?? null })
    debtSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the debt.'
  } finally {
    saving.value = false
  }
}

async function toggleArchive(debt) {
  try {
    await setDebtStatus(debt.id, debt.status === 'archived' ? 'active' : 'archived')
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not update the debt.', 'error')
  }
}

async function removeDebt(debt) {
  try {
    await deleteDebtById(debt.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the debt.', 'error')
  }
}

function openPaymentSheet(debt) {
  formError.value = ''
  paymentDebt.value = debt
  Object.assign(paymentForm, {
    amount: '', payment_date: todayISO(), split: false, principal: '', interest: '', fees: '',
    account_id: debt.linked_account_id ?? '', category: 'Other', note: ''
  })
  paymentSheetOpen.value = true
}

function syncSplitFromAmount() {
  if (!paymentForm.split || !paymentDebt.value) return
  const currency = paymentDebt.value.currency
  const total = parseMoney(String(paymentForm.amount || ''), currency)
  if (!Number.isFinite(total) || total <= 0) return
  const estimate = estimatePaymentSplit(paymentDebt.value, total)
  paymentForm.principal = String(estimate.principal_minor / currencyFactor(currency))
  paymentForm.interest = String(estimate.interest_minor / currencyFactor(currency))
  paymentForm.fees = '0'
}

async function submitPayment() {
  formError.value = ''
  saving.value = true
  try {
    const payload = {
      amount: paymentForm.amount,
      payment_date: paymentForm.payment_date,
      account_id: paymentForm.account_id || null,
      category: paymentForm.category,
      note: paymentForm.note
    }
    if (paymentForm.split) {
      payload.principal = paymentForm.principal === '' ? '0' : paymentForm.principal
      payload.interest = paymentForm.interest === '' ? '0' : paymentForm.interest
      payload.fees = paymentForm.fees === '' ? '0' : paymentForm.fees
    }
    await recordDebtPayment(paymentDebt.value.id, payload)
    paymentSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not record the payment.'
  } finally {
    saving.value = false
  }
}

function openAdjustSheet(debt) {
  formError.value = ''
  adjustDebt.value = debt
  Object.assign(adjustForm, { amount: '', adjustment_date: todayISO(), reason: '' })
  adjustSheetOpen.value = true
}

async function submitAdjustment() {
  formError.value = ''
  saving.value = true
  try {
    await addDebtAdjustment(adjustDebt.value.id, { ...adjustForm })
    adjustSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not apply the adjustment.'
  } finally {
    saving.value = false
  }
}

async function openHistory(debt) {
  historyDebt.value = debt
  historySheetOpen.value = true
  await refreshHistory()
}

async function refreshHistory() {
  if (!historyDebt.value) return
  try {
    const [payments, adjustments] = await Promise.all([
      listDebtPayments(historyDebt.value.id),
      listDebtAdjustments(historyDebt.value.id)
    ])
    paymentRows.value = payments
    adjustmentRows.value = adjustments
    const fresh = debts.value.find(item => item.id === historyDebt.value.id)
    if (fresh) historyDebt.value = fresh
  } catch (error) {
    ui.notify(error?.message || 'Could not load history.', 'error')
  }
}

async function reversePayment(row) {
  try {
    await voidDebtPayment(row.id)
    await refreshHistory()
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not reverse the payment.', 'error')
  }
}

watch(() => ui.tick, () => load({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 36px 16px; }
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.debt-figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
.list-row { display: flex; align-items: center; gap: 10px; padding: 9px 2px; }
.list-row + .list-row { border-top: 1px solid var(--border-soft); }
.compare-grid { display: grid; gap: 8px; }
.compare-card { padding: 10px 12px; border-radius: 16px; background: var(--surface-muted); box-shadow: var(--clay-inset); }
.compare-card--best { outline: 2px solid var(--mint-strong); }
.is-dim { opacity: 0.62; }
.danger-link { color: var(--negative); }
.chip { display: inline-flex; align-items: center; gap: 4px; }
</style>
